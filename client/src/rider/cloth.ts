import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const SIZE = 256;
const TILES_AROUND = 2;
const TILE_HEIGHT = 0.3;
const SEAM_WIDTH = 3;

/** Lays the cloth around a limb or the torso, with the seams on both sides. The axis runs along the part. */
export function wrapInCloth(part: THREE.BufferGeometry, origin: THREE.Vector3, axis: THREE.Vector3): THREE.BufferGeometry {
  const sideways = new THREE.Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
  const across = new THREE.Vector3().crossVectors(axis, sideways);
  const loose = part.index ? part.toNonIndexed() : part;
  const position = loose.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  const point = new THREE.Vector3();
  for (let corner = 0; corner < position.count; corner++) {
    point.fromBufferAttribute(position, corner).sub(origin);
    let around = Math.atan2(point.dot(across), point.dot(sideways)) / (2 * Math.PI);
    const first = uv[(corner - (corner % 3)) * 2]! / TILES_AROUND;
    if (corner % 3 > 0) around += Math.round(first - around);
    uv[corner * 2] = around * TILES_AROUND;
    uv[corner * 2 + 1] = point.dot(axis) / TILE_HEIGHT;
  }
  loose.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return mergeVertices(loose);
}

function hash(x: number, y: number): number {
  const mixed = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth noise that repeats after `columns` and `rows`. */
function noise(u: number, v: number, columns: number, rows: number, seed: number): number {
  const [x, y] = [u * columns, v * rows];
  const [left, low] = [Math.floor(x), Math.floor(y)];
  const [shareX, shareY] = [THREE.MathUtils.smoothstep(x - left, 0, 1), THREE.MathUtils.smoothstep(y - low, 0, 1)];
  const corner = (column: number, row: number) =>
    hash(THREE.MathUtils.euclideanModulo(column, columns) + seed, THREE.MathUtils.euclideanModulo(row, rows));
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(corner(left, low), corner(left + 1, low), shareX),
    THREE.MathUtils.lerp(corner(left, low + 1), corner(left + 1, low + 1), shareX),
    shareY,
  );
}

const ridge = (value: number) => (1 - Math.abs(2 * value - 1)) ** 2;

/** A soft swell with a few long folds that climb around a limb and fade out. */
function foldsAt(u: number, v: number): number {
  const drift = 0.2 * noise(u, v, 2, 2, 11);
  const fold = ridge(noise(u, v + u + drift, 1, 4, 23)) * THREE.MathUtils.smoothstep(noise(u, v, 3, 3, 61), 0.35, 0.8);
  return 0.45 * noise(u, v + drift, 2, 3, 47) + 0.55 * fold;
}

function textureOf(data: Uint8Array<ArrayBuffer>): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function weave(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const height = new Float32Array(SIZE * SIZE);
  const shade = new Uint8Array(SIZE * SIZE * 4);
  const slope = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const folds = foldsAt(x / SIZE, y / SIZE);
      const fromSeam = Math.min(x, SIZE - x);
      const isSeam = fromSeam < SEAM_WIDTH;
      const thread = ((x >> 1) + (y >> 1)) % 2;
      height[y * SIZE + x] = folds * 11 + thread * 0.22 - (isSeam ? 1.6 : 0);
      const light = 255 * (0.88 + 0.12 * Math.min(folds * 1.6, 1)) * (isSeam ? 0.72 : 1) * (thread ? 1 : 0.95);
      shade.set([light, light, light, 255], (y * SIZE + x) * 4);
    }
  }
  const at = (x: number, y: number) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  const normal = new THREE.Vector3();
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      normal.set(at(x - 1, y) - at(x + 1, y), at(x, y - 1) - at(x, y + 1), 2).normalize();
      slope.set([normal.x, normal.y, normal.z].map((value) => (value * 0.5 + 0.5) * 255).concat(255), (y * SIZE + x) * 4);
    }
  }
  const map = textureOf(shade);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: textureOf(slope) };
}

let shared: ReturnType<typeof weave> | undefined;
let sharedSarong: ReturnType<typeof weave> | undefined;

function bandColor(phase: number): [number, number, number] {
  if (phase < 0.30) return [58, 33, 18];
  if (phase > 0.44 && phase < 0.48) return [32, 17, 9];
  if (phase > 0.56 && phase < 0.68) return [184, 138, 92];
  if (phase > 0.78 && phase < 0.82) return [218, 195, 158];
  return [136, 91, 56];
}

function sarongWeave(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const base = (shared ??= weave());
  const shade = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    const weft = bandColor(((y * 2) % SIZE) / SIZE);
    for (let x = 0; x < SIZE; x++) {
      const warp = bandColor(((x * 2) % SIZE) / SIZE);
      const isWarp = ((x >> 1) + (y >> 1)) % 2 === 0;
      const folds = foldsAt(x / SIZE, y / SIZE);
      const light = 0.76 + 0.24 * Math.min(folds * 1.6, 1);
      const [r, g, b] = [0, 1, 2].map((channel) => {
        const thread = isWarp ? warp[channel]! * 0.72 + weft[channel]! * 0.28 : weft[channel]! * 0.72 + warp[channel]! * 0.28;
        return Math.min(255, Math.round(thread * light));
      });
      shade.set([r!, g!, b!, 255], (y * SIZE + x) * 4);
    }
  }
  const map = textureOf(shade);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: base.normalMap };
}

/** Folds, threads and seams for a material that is cloth. Every rider shares the two textures. */
export function makeCloth(material: THREE.MeshStandardMaterial): void {
  shared ??= weave();
  material.map = shared.map;
  material.normalMap = shared.normalMap;
}

/** Woven brown checkered sarung cloth with folds and thread texture. */
export function makeSarong(material: THREE.MeshStandardMaterial): void {
  sharedSarong ??= sarongWeave();
  material.map = sharedSarong.map;
  material.normalMap = sharedSarong.normalMap;
}
