import * as THREE from "three";
import { sunInAir } from "./sky";

export const SHADE_SIZE = 128;
/** Metres along one side of the ground that the picture covers. */
export const SHADE_SPAN = 96;
/** Metres the middle may fall behind before the picture is drawn again. */
const REDRAW_AFTER = 12;
/** A turn of the sun smaller than this leaves the picture as it is. */
const REDRAW_SUN = 0.02;
/** Metres of height that one byte covers, either side of the middle. */
export const SHADE_HEIGHTS = 32;
/** More than one, so that a hazy sun still draws shade that can be seen. */
const DARKNESS = 1.4;
/** Metres from the eye down to the road, which the shade is thrown on. */
const EYE_ABOVE_ROAD = 2;

const pixels = new Uint8Array(SHADE_SIZE * SHADE_SIZE * 2);
const texture = new THREE.DataTexture(pixels, SHADE_SIZE, SHADE_SIZE, THREE.RGFormat);
texture.magFilter = texture.minFilter = THREE.LinearFilter;
// Every material gets a copy of the uniforms, and all of them have to see the same picture.
texture.clone = () => texture;

/** Plain objects, which three.js shares between materials instead of copying. */
const area = { x: 0, y: 0, z: 0, w: 0 };
const strength = { x: 0, y: 0 };

export const roadShadeUniforms = { shadeMap: { value: texture }, shadeArea: { value: area }, shadeStrength: { value: strength } };

export const ROAD_SHADE_PARAMETERS = /* glsl */ `
  uniform sampler2D shadeMap;
  uniform vec4 shadeArea;
  uniform vec2 shadeStrength;
`;

export const ROAD_SHADE = /* glsl */ `
  #if defined(LAMBERT) || defined(STANDARD)
  if (shadeStrength.x > 0.0) {
    vec3 shadePlace = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec2 uv = (shadePlace.xz - shadeArea.xy) / ${SHADE_SPAN.toFixed(1)} + 0.5;
    vec2 fromMiddle = abs(uv - 0.5) * 2.0;
    float edge = 1.0 - smoothstep(0.75, 1.0, max(fromMiddle.x, fromMiddle.y));
    // Where the shadow map already has the trees, it is left to it.
    edge *= smoothstep(shadeStrength.y * 0.7, shadeStrength.y + 0.001, length(shadePlace.xz - cameraPosition.xz));
    if (edge > 0.0) {
      vec2 shade = texture2D(shadeMap, uv).rg;
      float crown = shadeArea.z + (shade.g - 0.5) * ${(SHADE_HEIGHTS * 2).toFixed(1)};
      float sunLost = shade.r * shadeStrength.x * edge * (1.0 - smoothstep(-1.5, -0.3, shadePlace.y - crown));
      reflectedLight.directDiffuse *= 1.0 - sunLost;
      reflectedLight.directSpecular *= 1.0 - sunLost;
      // The crown hides part of the sky too.
      reflectedLight.indirectDiffuse *= 1.0 - 0.3 * sunLost;
    }
  }
  #endif
`;

/** Gaps in the leaves, one for each 0.75 m, worked out once because the picture is drawn while riding. */
const LEAVES = Float32Array.from({ length: 64 * 64 }, (_, index) => {
  const wave = Math.sin((index % 64) * 12.9898 + Math.floor(index / 64) * 78.233) * 43758.5453;
  return wave - Math.floor(wave);
});

/** The shade that trees throw on the ground, for where the shadow map does not draw them. One picture, no draw call. */
export class RoadShade {
  private casters: THREE.InstancedMesh[] = [];
  private isStale = true;
  private readonly drawnSun = new THREE.Vector3();
  private readonly instance = new THREE.Matrix4();
  private readonly foot = new THREE.Vector3();

  setCasters(casters: THREE.InstancedMesh[]): void {
    if (casters.length === this.casters.length && casters.every((caster, index) => caster === this.casters[index])) return;
    this.casters = casters;
    this.isStale = true;
  }

  /** `sunlit` goes from 0, no cast shadows, to 1. Within `nearest` metres of the eye the shadow map does the work. */
  update(eye: THREE.Vector3, sunlit: number, nearest: number): void {
    strength.x = Math.min(sunlit * DARKNESS, 1);
    strength.y = nearest;
    if (strength.x <= 0) return;
    const { x, y, z } = sunInAir.sunWay;
    const moved = Math.hypot(eye.x - area.x, eye.z - area.y) > REDRAW_AFTER || Math.abs(eye.y - area.z) > REDRAW_AFTER;
    if (!this.isStale && !moved && this.drawnSun.distanceTo(this.foot.set(x, y, z)) < REDRAW_SUN) return;
    this.isStale = false;
    this.drawnSun.set(x, y, z);
    Object.assign(area, { x: eye.x, y: eye.z, z: eye.y });
    this.draw();
  }

  private draw(): void {
    for (let at = 0; at < pixels.length; at += 2) {
      pixels[at] = 0;
      pixels[at + 1] = 128;
    }
    const sun = this.drawnSun;
    const flat = Math.hypot(sun.x, sun.z) || 1;
    const alongX = -sun.x / flat;
    const alongZ = -sun.z / flat;
    // Metres of shadow for each metre of height, held back so a low sun does not smear it.
    const lean = Math.min(flat / Math.max(sun.y, 0.05), 2.2);
    for (const caster of this.casters) {
      const { geometry } = caster;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      for (let index = 0; index < caster.count; index++) {
        caster.getMatrixAt(index, this.instance);
        this.instance.premultiply(caster.matrixWorld);
        const e = this.instance.elements;
        const scale = Math.hypot(e[0]!, e[1]!, e[2]!);
        const height = box.max.y * scale;
        const crown = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.42 * scale;
        this.foot.setFromMatrixPosition(this.instance);
        const middle = this.foot.y + height * 0.7;
        // A tree down in the valley may not reach over the road at all.
        const road = area.z - EYE_ABOVE_ROAD;
        const top = this.foot.y + height - road;
        if (top <= 0) continue;
        // Leaves hang from a third of the way up, so the shade runs from there to the tip.
        const near = Math.max(this.foot.y + height * 0.3 - road, 0) * lean;
        const far = top * lean;
        const cast = (near + far) / 2;
        this.stamp(
          this.foot.x + alongX * cast, this.foot.z + alongZ * cast, middle,
          (far - near) / 2 + crown * 0.5, crown, alongX, alongZ,
        );
      }
    }
    texture.needsUpdate = true;
  }

  /** A broken oval of shade, longer towards the side that the sun throws it. */
  private stamp(x: number, z: number, middle: number, long: number, wide: number, alongX: number, alongZ: number): void {
    const texel = SHADE_SPAN / SHADE_SIZE;
    const left = area.x - SHADE_SPAN / 2;
    const top = area.y - SHADE_SPAN / 2;
    const reachX = Math.hypot(long * alongX, wide * alongZ);
    const reachZ = Math.hypot(long * alongZ, wide * alongX);
    const fromColumn = Math.max(Math.floor((x - reachX - left) / texel), 0);
    const toColumn = Math.min(Math.ceil((x + reachX - left) / texel), SHADE_SIZE - 1);
    const fromRow = Math.max(Math.floor((z - reachZ - top) / texel), 0);
    const toRow = Math.min(Math.ceil((z + reachZ - top) / texel), SHADE_SIZE - 1);
    if (fromColumn > toColumn || fromRow > toRow) return;
    const height = Math.round(THREE.MathUtils.clamp(0.5 + (middle - area.z) / (SHADE_HEIGHTS * 2), 0, 1) * 255);
    for (let row = fromRow; row <= toRow; row++) {
      for (let column = fromColumn; column <= toColumn; column++) {
        const worldX = left + (column + 0.5) * texel;
        const worldZ = top + (row + 0.5) * texel;
        const along = (worldX - x) * alongX + (worldZ - z) * alongZ;
        const across = (worldX - x) * alongZ - (worldZ - z) * alongX;
        const inside = (along / long) ** 2 + (across / wide) ** 2;
        if (inside >= 1) continue;
        const at = (row * SHADE_SIZE + column) * 2;
        // Already as dark as this oval can make it.
        if (pixels[at] === 255) continue;
        const out = Math.sqrt(inside);
        // Light comes through the leaves, more of it at the rim.
        const leaf = LEAVES[(Math.floor(worldZ / 0.75) & 63) * 64 + (Math.floor(worldX / 0.75) & 63)]!;
        const shade = Math.round(255 * Math.min((1 - out) * 2.2, 1) * (leaf < 0.18 + 0.3 * out ? 0.25 : 1));
        if (shade <= pixels[at]!) continue;
        pixels[at] = shade;
        pixels[at + 1] = height;
      }
    }
  }
}
