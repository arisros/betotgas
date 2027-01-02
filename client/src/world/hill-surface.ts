import * as THREE from "three";
import { CANOPY_TILE, STEEPEST_CANOPY } from "./land-pictures";
import { landRelief } from "./land-surface";
import { landTextures } from "./land-textures";

/** Metres of height between two rows of tea, which follow the hill like the lines on a map. */
const TEA_ROW_RISE = 0.95;

const COLOUR = /* glsl */ `
  vec2 hillSlope = vec2(0.0);
  float hillTint = 1.0;
  float teaBend = 0.0;
  if (landRelief > 0.5) {
    vec4 canopy = texture2D(canopyMap, vHillPlace.xz * ${(1 / CANOPY_TILE).toFixed(6)});
    vec4 wide = texture2D(canopyMap, vHillPlace.zx * 0.0037 + 0.4);
    vec4 fine = texture2D(soilLand, vHillPlace.xz * 0.071 + 0.2);
    vec4 leafy = texture2D(soilLand, vHillPlace.zx * 0.29);

    float grown = smoothstep(canopy.a - 0.16, canopy.a + 0.1, vWild + (canopy.b - 0.4) * 0.5);
    vec3 meadow = diffuseColor.rgb * mix(0.5, 1.3, leafy.b) * mix(0.7, 1.35, fine.a) * mix(0.85, 1.2, wide.a);
    vec3 crown = mix(vec3(0.032, 0.056, 0.019), vec3(0.066, 0.086, 0.025), canopy.a) * mix(0.45, 1.75, canopy.b);
    crown *= mix(0.45, 1.5, leafy.b) * mix(0.8, 1.2, fine.a);
    hillSlope = mix(leafy.xy - 0.5, (canopy.xy - 0.5) * 1.5 + (leafy.xy - 0.5) * 0.7, grown) * ${STEEPEST_CANOPY.toFixed(1)};
    diffuseColor.rgb = mix(meadow, crown, grown);

    hillTint = mix(0.72, 1.2, fine.b) * mix(0.8, 1.2, wide.b);
    teaBend = wide.b * 1.5;
  }
  if (vTeaShare > 0.0) {
    float climbed = vHillPlace.y * ${(1 / TEA_ROW_RISE).toFixed(3)} + vHillPlace.x * 0.11 + vHillPlace.z * 0.06 + teaBend;
    float blur = fwidth(climbed);
    float sharp = 1.0 - smoothstep(0.3, 0.9, blur);
    float across = abs(fract(climbed) - 0.5) * 2.0;
    // Too far to tell the rows apart, they look like their average.
    float gap = mix(0.3, smoothstep(0.55 - blur, 0.9 + blur, across), sharp);
    vec3 tea = mix(vec3(0.108, 0.160, 0.034) * hillTint, vec3(0.018, 0.031, 0.010), gap * 0.95);
    diffuseColor.rgb = mix(diffuseColor.rgb, tea, vTeaShare);
    hillSlope *= 1.0 - 0.8 * vTeaShare;
  }
`;

const RELIEF = /* glsl */ `
  #include <normal_fragment_maps>
  normal = normalize(normal + mat3(viewMatrix) * vec3(hillSlope.x, 0.0, hillSlope.y) * 0.8);
`;

/**
 * The hills beyond the verge: meadow, forest and rows of tea. The geometry says in `wild` how much forest grows
 * and in `teaShare` how much tea.
 */
export function hillMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { landRelief, canopyMap: { value: landTextures.canopy }, soilLand: { value: landTextures.soil } });
    const varyings = "varying float vTeaShare;\nvarying float vWild;\nvarying vec3 vHillPlace;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float teaShare;\nattribute float wild;\n${varyings}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTeaShare = teaShare;\nvWild = wild;\nvHillPlace = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float landRelief;\nuniform sampler2D canopyMap;\nuniform sampler2D soilLand;\n${varyings}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${COLOUR}`)
      .replace("#include <normal_fragment_maps>", RELIEF);
  };
  return material;
}
