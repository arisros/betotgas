import * as THREE from "three";
import { chances, cloudOf, type Cloud } from "../content/noise";
import { drawData } from "../content/surfaces";

/** Metres of bodywork that one picture of wear covers. */
const WEAR_TILE = 0.6;
const WEAR_SIZE = 512;
const SCRATCHES = 90;

const BIKE_PARTS = new Set(["paint", "metal", "silver", "gold", "trim", "dark"]);

export const WEAR_PARAMETERS = /* glsl */ `
  uniform sampler2D wearMap;
  uniform float wearScale;
  uniform float isPaint;
  uniform float roadsidePhase;

  /** What a mirror sees instead of the sky: the road below the horizon, and the green beside it just above. */
  vec3 roadsideIn(vec3 seen, float blur) {
    float around = atan(seen.x, seen.z);
    float hedge = 0.17 + 0.07 * sin(around * 5.0 + roadsidePhase) + 0.04 * sin(around * 13.0 - roadsidePhase * 2.0);
    float soft = 0.03 + blur * 0.6;
    vec3 low = mix(vec3(0.34, 0.33, 0.32), vec3(0.36, 0.41, 0.25), smoothstep(-soft, soft, seen.y + 0.02));
    return mix(low, vec3(1.0), smoothstep(-soft, soft, seen.y - hedge));
  }
`;

/** Goes in front of the chunk that turns colour and roughness into a material. Needs `place` and `facing`. */
export const WEAR = /* glsl */ `
  #ifdef USE_ROUGHNESSMAP
  if (bodyShade > 0.5 && wearScale > 0.0) {
    vec3 worn = texture2D(wearMap, vRoughnessMapUv * wearScale).rgb;
    float crevice = smoothstep(0.10, 0.45, bikeAt(place + facing * 0.05) - 0.12);
    float low = 1.0 - smoothstep(0.1, 0.62, place.y);
    float dust = low * (0.04 + 0.34 * worn.r) + crevice * worn.r * 0.16 + max(facing.y, 0.0) * worn.r * 0.07;
    dust = clamp(dust + low * low * worn.b * 0.3, 0.0, 0.45);

    roughnessFactor = mix(roughnessFactor, 0.34, isPaint);
    roughnessFactor += worn.g * 0.3;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + 0.03, worn.g * 0.6);
    diffuseColor.rgb *= 1.0 - 0.55 * crevice * (1.0 - worn.r) * (1.0 - isPaint);

    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.215, 0.185, 0.145), dust);
    roughnessFactor = mix(min(roughnessFactor, 1.0), 0.92, dust);
    metalnessFactor *= 1.0 - dust;
    coatLeft = (1.0 - dust) * (1.0 - 0.5 * worn.g);
  }
  #endif
`;

/** Dust in red, hairline scratches in green and dried splashes in blue. */
function drawWear(): THREE.DataTexture {
  const chance = chances(41);
  const scratched = new Float32Array(WEAR_SIZE * WEAR_SIZE);
  for (let index = 0; index < SCRATCHES; index++) {
    const angle = (chance() - 0.5) * 1.3;
    const length = 15 + chance() ** 3 * 130;
    const strength = 0.25 + 0.75 * chance() ** 2;
    const [startX, startY] = [chance() * WEAR_SIZE, chance() * WEAR_SIZE];
    for (let along = 0; along < length; along++) {
      const x = Math.floor(startX + Math.cos(angle) * along) & (WEAR_SIZE - 1);
      const y = Math.floor(startY + Math.sin(angle) * along) & (WEAR_SIZE - 1);
      scratched[y * WEAR_SIZE + x] = strength * Math.sin((Math.PI * along) / length);
    }
  }
  const [wide, middle, small, grit, drops, showers] = [5, 13, 37, 170, 84, 7].map((cells) => cloudOf(cells, chance)) as
    [Cloud, Cloud, Cloud, Cloud, Cloud, Cloud];
  return drawData((u, v) => {
    const cloud = wide(u, v) * 0.4 + middle(u, v) * 0.28 + small(u, v) * 0.18 + grit(u, v) * 0.14;
    const splash = drops(u, v) * showers(u, v);
    return [
      THREE.MathUtils.smoothstep(cloud, 0.3, 0.72),
      scratched[Math.round(v * WEAR_SIZE) * WEAR_SIZE + Math.round(u * WEAR_SIZE)]!,
      THREE.MathUtils.smoothstep(splash, 0.5, 0.62),
    ];
  }, WEAR_SIZE);
}

let wearMap: THREE.DataTexture | undefined;

/** The uniforms of one material. Only parts of a bike wear, and not what the rider has on. */
export function wearOf(material: THREE.MeshStandardMaterial): Record<string, THREE.IUniform> {
  wearMap ??= drawWear();
  const metresPerRepeat = 1 / (material.roughnessMap?.repeat.x ?? 1);
  return {
    wearMap: { value: wearMap },
    wearScale: { value: BIKE_PARTS.has(material.name) ? metresPerRepeat / WEAR_TILE : 0 },
    isPaint: { value: material.name === "paint" ? 1 : 0 },
  };
}
