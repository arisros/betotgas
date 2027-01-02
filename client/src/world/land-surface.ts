import * as THREE from "three";
import { STEEPEST_LAND } from "./land-pictures";
import { landTextures } from "./land-textures";

/** 1 while the ground and the cliffs have relief. A uniform, so turning it off compiles no shader during a ride. */
export const landRelief = { value: 1 };

/** Goes in place of the chunk that reads the picture of the ground. Colours are linear. */
const COLOUR = /* glsl */ `
  vec4 landAt = vec4(0.5);
  if (landRelief > 0.5) {
    vec4 cliffAt = texture2D(normalMap, vNormalMapUv);
    vec4 soilAt = texture2D(soilLand, vNormalMapUv);
    vec4 wide = texture2D(normalMap, vNormalMapUv.yx * 0.137 + 0.31);

    vec3 stone = mix(vec3(0.118, 0.088, 0.060), vec3(0.190, 0.160, 0.122), smoothstep(0.3, 0.75, wide.b));
    vec3 cliff = mix(stone, vec3(0.160, 0.086, 0.043), cliffAt.a * 0.9);
    cliff *= 0.3 + 1.0 * smoothstep(0.15, 0.85, cliffAt.b);
    cliff = mix(cliff, vec3(0.062, 0.078, 0.024), 0.75 * smoothstep(0.5, 0.85, wide.a * 0.65 + cliffAt.b * 0.45));

    vec3 soil = mix(vec3(0.088, 0.060, 0.034), vec3(0.082, 0.092, 0.029), smoothstep(0.12, 0.5, soilAt.a));
    soil = mix(soil, vec3(0.125, 0.108, 0.085), smoothstep(0.75, 0.95, soilAt.a));
    // Away from the road the grass closes, and meets the meadow of the hills.
    soil = mix(soil, vec3(0.092, 0.122, 0.031), 0.85 * smoothstep(6.0, 15.0, vRoadGap + (wide.a - 0.5) * 6.0));
    float sandy = (1.0 - smoothstep(0.0, 0.9, vRoadGap + (wide.a - 0.5) * 0.9 - soilAt.b * 0.25));
    soil = mix(soil, vec3(0.165, 0.138, 0.102) + 0.06 * smoothstep(0.7, 0.95, soilAt.a), sandy * 0.8);
    soil *= 0.45 + 0.95 * smoothstep(0.0, 0.7, soilAt.b);

    float rocky = smoothstep(0.3, 0.62, vRockShare + (cliffAt.b - 0.5) * 0.7);
    landAt = mix(soilAt, cliffAt, rocky);
    diffuseColor.rgb *= mix(soil, cliff, rocky);
  } else {
    diffuseColor.rgb *= mix(texture2D(map, vMapUv).rgb, texture2D(cliffMap, vMapUv).rgb, vRockShare);
  }
`;

const RELIEF = /* glsl */ `
  if (landRelief > 0.5) normal = normalize(tbn * vec3((landAt.xy * 2.0 - 1.0) * ${STEEPEST_LAND.toFixed(1)}, 1.0));
`;

/**
 * Earth on gentle ground and broken rock on steep ground, in one draw call. The geometry says in `rockShare` how
 * steep it is and in `roadGap` how many metres away the tarmac ends. `flat` is what shows without relief.
 */
export function landMaterial(flat: { ground: THREE.Texture; cliff: THREE.Texture }): THREE.MeshLambertMaterial {
  const { cliff, soil } = landTextures;
  const material = new THREE.MeshLambertMaterial({ map: flat.ground, normalMap: cliff, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { landRelief, cliffMap: { value: flat.cliff }, soilLand: { value: soil } });
    const varyings = "varying float vRockShare;\nvarying float vRoadGap;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float rockShare;\nattribute float roadGap;\n${varyings}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRockShare = rockShare;\nvRoadGap = roadGap;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float landRelief;\nuniform sampler2D cliffMap;\nuniform sampler2D soilLand;\n${varyings}`)
      .replace("#include <map_fragment>", COLOUR)
      .replace("#include <normal_fragment_maps>", RELIEF);
  };
  return material;
}
