import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

/** One uniform for every extra map, so that turning them off compiles no shader during a ride. */
export const surfaceDetail = { value: 1 };

const SIZE = 256;
/** Metres one copy of the wet road's picture covers. */
export const PUDDLE_TILE = 8;
const METAL_MAP_MEAN = 0.95;
/** What the roughness maps average, which stands in for them while they are off. */
const ROUGHNESS_MAP_MEAN = 0.85;
const WET_ROUGHNESS_MAP_MEAN = 0.72;

const roughnessChunk = (mean: number) => /* glsl */ `
  float roughnessFactor = roughness;
  #ifdef USE_ROUGHNESSMAP
    if (surfaceDetail > 0.5) {
      vec4 texelRoughness = texture2D(roughnessMap, vRoughnessMapUv);
      roughnessFactor *= texelRoughness.g;
    } else roughnessFactor *= ${mean};
  #endif
`;
const METALNESS = /* glsl */ `
  float metalnessFactor = metalness;
  #ifdef USE_METALNESSMAP
    if (surfaceDetail > 0.5) metalnessFactor *= texture2D(metalnessMap, vMetalnessMapUv).b;
    else metalnessFactor *= ${METAL_MAP_MEAN};
  #endif
`;

function branch(shader: THREE.WebGLProgramParametersWithUniforms, chunk: string, code: string): void {
  shader.uniforms.surfaceDetail = surfaceDetail;
  shader.fragmentShader = shader.fragmentShader.replace(`#include <${chunk}>`, code);
}

function declare(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float surfaceDetail;");
}

/** For a material whose roughness map is extra, and whose normal map is not. */
export function switchRoughness(shader: THREE.WebGLProgramParametersWithUniforms): void {
  declare(shader);
  branch(shader, "roughnessmap_fragment", roughnessChunk(ROUGHNESS_MAP_MEAN));
}

/** For a material whose maps are all extra. */
function switchAllMaps(shader: THREE.WebGLProgramParametersWithUniforms): void {
  switchRoughness(shader);
  branch(shader, "metalnessmap_fragment", METALNESS);
  branch(shader, "normal_fragment_maps", "if (surfaceDetail > 0.5) {\n#include <normal_fragment_maps>\n}");
}

/**
 * The picture holds smooth noise in red and the grain of the stones in green. The noise is read
 * twice, turned and at sizes that do not divide each other, so no patch of water comes round again.
 */
const PUDDLES = /* glsl */ `
  float roughnessFactor = roughness;
  #ifdef USE_ROUGHNESSMAP
    if (surfaceDetail > 0.5) {
      vec2 metres = vRoughnessMapUv * ${PUDDLE_TILE}.0;
      float near = texture2D(roughnessMap, mat2(0.8, 0.6, -0.6, 0.8) * metres / 11.3).r;
      float far = texture2D(roughnessMap, mat2(0.29, -0.957, 0.957, 0.29) * metres / 37.9).r;
      // Metres across from the middle of the road, which starts 3.2 m from its edge.
      float track = (abs(abs(metres.x - 3.2) - 1.6) - 0.75) / 0.35;
      float water = smoothstep(0.53, 0.66, 0.6 * near + 0.4 * far + 0.12 * exp(-track * track));
      float damp = smoothstep(0.4, 0.65, far);
      float stones = texture2D(roughnessMap, vRoughnessMapUv).g;
      roughnessFactor *= mix(stones * (1.0 - 0.3 * damp), 0.08, water);
      diffuseColor.rgb *= (1.0 - 0.12 * damp) * (1.0 - 0.25 * water);
    } else roughnessFactor *= ${WET_ROUGHNESS_MAP_MEAN};
  #endif
`;

/** Water lies flat and dark in the low places of the tarmac, and the stones stand out of it. */
export function switchWetMaps(shader: THREE.WebGLProgramParametersWithUniforms): void {
  declare(shader);
  branch(shader, "roughnessmap_fragment", PUDDLES);
  branch(shader, "normal_fragment_maps", /* glsl */ `
    #include <normal_fragment_maps>
    if (surfaceDetail > 0.5) normal = normalize(mix(nonPerturbedNormal, normal, smoothstep(0.08, 0.25, roughnessFactor)));
  `);
}

function hash(x: number, y: number): number {
  const mixed = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth noise from 0 to 1 that repeats after `columns` and `rows`, for u and v from 0 to 1. */
export function tileNoise(u: number, v: number, columns: number, rows: number, seed = 0): number {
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

/** The same numbers from 0 to 1 on every phone. */
export function chances(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

export type Cloud = (u: number, v: number) => number;

/** Repeating noise without the weave that `tileNoise` shows on a large plain surface. For u and v from 0 up. */
export function cloudOf(cells: number, chance: () => number): Cloud {
  const corners = Float32Array.from({ length: cells * cells }, chance);
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const left = Math.floor(x);
    const low = Math.floor(y);
    const pastX = x - left;
    const pastY = y - low;
    const shareX = pastX * pastX * (3 - 2 * pastX);
    const shareY = pastY * pastY * (3 - 2 * pastY);
    const column = left % cells;
    const nextColumn = (left + 1) % cells;
    const row = (low % cells) * cells;
    const nextRow = ((low + 1) % cells) * cells;
    const near = corners[row + column]! * (1 - shareX) + corners[row + nextColumn]! * shareX;
    const far = corners[nextRow + column]! * (1 - shareX) + corners[nextRow + nextColumn]! * shareX;
    return near * (1 - shareY) + far * shareY;
  };
}

type Pixel = (u: number, v: number) => readonly [number, number, number, number?];

/** A repeating square of numbers, drawn from a function that gives red, green, blue and alpha from 0 to 1. */
export function drawData(pixel: Pixel, size = SIZE): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a = 1] = pixel(x / size, y / size);
      data.set([r * 255, g * 255, b * 255, a * 255], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** The slopes of a surface whose height is given in pixels of the picture. */
function drawRelief(height: (u: number, v: number) => number): THREE.DataTexture {
  const step = 1 / SIZE;
  const slope = new THREE.Vector3();
  return drawData((u, v) => {
    slope.set(height(u - step, v) - height(u + step, v), height(u, v - step) - height(u, v + step), 2).normalize();
    return [slope.x * 0.5 + 0.5, slope.y * 0.5 + 0.5, slope.z * 0.5 + 0.5];
  });
}

interface Maps {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

const pebbles = (u: number, v: number) => tileNoise(u, v, 23, 23, 3) * 0.7 + tileNoise(u, v, 49, 49, 5) * 0.3;

const drawGrain = (): Maps => ({
  normalMap: drawRelief((u, v) => pebbles(u, v) * 4),
  roughnessMap: drawData((u, v) => [1, 0.76 + 0.22 * tileNoise(u, v, 11, 11, 9), 1]),
});

const drawBrushed = (): Maps => ({
  normalMap: drawRelief((u, v) => tileNoise(u, v, 4, 128, 13) * 1.5),
  roughnessMap: drawData((u, v) => [1, 0.65 + 0.4 * tileNoise(u, v, 3, 96, 17), 0.9 + 0.1 * tileNoise(u, v, 5, 64, 19)]),
});

/** The orange peel of sprayed lacquer, and the flakes under it. */
const drawLacquer = (): Maps => ({
  normalMap: drawRelief((u, v) => tileNoise(u, v, 14, 14, 23) * 4),
  roughnessMap: drawData((u, v) => [1, 0.8 + 0.1 * tileNoise(u, v, 6, 6, 29), 0.8 + 0.2 * tileNoise(u, v, 128, 128, 31)]),
});

const drawn = new Map<() => Maps, Maps>();

function mapsOf(draw: () => Maps): Maps {
  let maps = drawn.get(draw);
  if (!maps) drawn.set(draw, (maps = draw()));
  return maps;
}

interface Finish {
  draw: () => Maps;
  /** Metres that one picture covers. */
  tile: number;
  relief: number;
  roughness: number;
  metalness: number;
  /** A bare metal reflects in its own colour, so it has to be lighter than the model's flat grey. */
  brighten?: number;
}

const BIKE_FINISHES: Record<string, Finish> = {
  paint: { draw: drawLacquer, tile: 0.16, relief: 0.07, roughness: 0.1, metalness: 0.45 },
  accent: { draw: drawLacquer, tile: 0.16, relief: 0.07, roughness: 0.25, metalness: 0.1 },
  metal: { draw: drawBrushed, tile: 0.2, relief: 0.2, roughness: 0.2, metalness: 1, brighten: 1.7 },
  silver: { draw: drawBrushed, tile: 0.2, relief: 0.2, roughness: 0.24, metalness: 1, brighten: 2 },
  gold: { draw: drawBrushed, tile: 0.2, relief: 0.2, roughness: 0.32, metalness: 1 },
  trim: { draw: drawBrushed, tile: 0.25, relief: 0.15, roughness: 0.45, metalness: 0.65 },
  dark: { draw: drawGrain, tile: 0.16, relief: 0.08, roughness: 0.62, metalness: 0 },
  rubber: { draw: drawGrain, tile: 0.11, relief: 0.35, roughness: 1, metalness: 0 },
};

const boxed = new Map<number, THREE.BufferGeometry>();

/** The models carry no picture coordinates, so each face takes them in metres from the side it looks at most. */
function boxMapped(source: THREE.BufferGeometry): THREE.BufferGeometry {
  if (source.hasAttribute("uv")) return source;
  let shape = boxed.get(source.id);
  if (shape) return shape;
  const loose = source.index ? source.toNonIndexed() : source.clone();
  const position = loose.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const face = new THREE.Triangle(...corners);
  const normal = new THREE.Vector3();
  for (let first = 0; first < position.count; first += 3) {
    corners.forEach((corner, index) => corner.fromBufferAttribute(position, first + index));
    face.getNormal(normal);
    const [x, y, z] = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
    corners.forEach((corner, index) => {
      const at = x >= y && x >= z ? [corner.z, corner.y] : y >= z ? [corner.z, corner.x] : [corner.x, corner.y];
      uv.set(at, (first + index) * 2);
    });
  }
  loose.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  shape = mergeVertices(loose);
  boxed.set(source.id, shape);
  boxed.set(shape.id, shape);
  return shape;
}

const finished = new WeakSet<THREE.Material>();

function finish(material: THREE.MeshStandardMaterial, { draw, tile, relief, roughness, metalness, brighten = 1 }: Finish): void {
  if (finished.has(material)) return;
  finished.add(material);
  const { normalMap, roughnessMap } = mapsOf(draw);
  const repeated = [normalMap, roughnessMap].map((map) => {
    const copy = map.clone();
    copy.repeat.setScalar(1 / tile);
    return copy;
  });
  material.normalMap = repeated[0]!;
  material.roughnessMap = repeated[1]!;
  material.normalScale.setScalar(relief);
  material.color.multiplyScalar(brighten);
  // The off state multiplies by the mean of the map, so both states come out as rough on the whole.
  material.roughness = roughness / ROUGHNESS_MAP_MEAN;
  material.metalness = metalness;
  material.metalnessMap = repeated[1]!;
  material.onBeforeCompile = switchAllMaps;
}

/** Paint, chrome, plastic and rubber on a part of a bike, by the name of its material. */
export function finishBikePart(mesh: THREE.Mesh): void {
  const material = mesh.material as THREE.MeshStandardMaterial;
  const chosen = BIKE_FINISHES[material.name];
  if (!chosen) return;
  finish(material, chosen);
  mesh.geometry = boxMapped(mesh.geometry);
}

/** Leather on a rider, laid out like the cloth, where one picture is about 0.12 by 0.3 metres. */
export function finishLeather(material: THREE.MeshStandardMaterial): void {
  if (finished.has(material)) return;
  finish(material, { draw: drawGrain, tile: 1, relief: 0.45, roughness: 0.55, metalness: 0 });
  material.normalMap!.repeat.set(2, 5);
  material.roughnessMap!.repeat.set(2, 5);
}

let threads: THREE.DataTexture | undefined;

/** Keeps cloth matt, with the threads a little smoother than the gaps between them. */
export function finishCloth(material: THREE.MeshStandardMaterial): void {
  if (finished.has(material)) return;
  finished.add(material);
  threads ??= drawData((u, v) => {
    const thread = (Math.floor(u * 32) + Math.floor(v * 32)) % 2;
    return [1, 0.78 + 0.06 * thread + 0.14 * tileNoise(u, v, 24, 24, 37), 1];
  }, 128);
  material.roughnessMap = threads;
  material.roughness = 1;
  material.onBeforeCompile = switchRoughness;
}
