import * as THREE from "three";
import { chances, cloudOf, type Cloud } from "../content/noise";
import { drawData, surfaceDetail } from "../content/surfaces";

let stains: THREE.DataTexture | undefined;

/** Blotches in red, narrow drips in green and grit in blue. */
function stainPicture(): THREE.DataTexture {
  const chance = chances(97);
  const [wide, middle, drips, thinDrips, grit] = [5, 17, 23, 51, 101].map((cells) => cloudOf(cells, chance)) as
    [Cloud, Cloud, Cloud, Cloud, Cloud];
  return drawData((u, v) => [wide(u, v) * 0.6 + middle(u, v) * 0.4, drips(u, v) * 0.6 + thinDrips(u, v) * 0.4, grit(u, v)]);
}

const WEATHER = /* glsl */ `
  #include <color_fragment>
  if (surfaceDetail > 0.5) {
    vec3 face = normalize(cross(dFdx(weatherPlace), dFdy(weatherPlace)));
    float level = abs(face.y);
    vec2 across = normalize(vec2(-face.z, face.x) + 0.0001);
    vec2 onFace = level > 0.97 ? weatherPlace.xz : vec2(dot(weatherPlace.xz, across), weatherPlace.y);
    vec3 close = texture2D(stains, onFace * 0.45).rgb;
    vec3 wide = texture2D(stains, onFace * 0.09 + 0.37).rgb;
    float brightness = dot(diffuseColor.rgb, vec3(0.333));
    bool isClay = diffuseColor.r > diffuseColor.g * 1.5 && diffuseColor.r > 0.08;
    diffuseColor.rgb *= 0.86 + 0.2 * close.r + 0.1 * (close.b - 0.5);
    if (level < 0.3) {
      float drip = smoothstep(0.5, 0.72, texture2D(stains, vec2(onFace.x * 0.5, onFace.y * 0.05)).g) * smoothstep(0.3, 0.7, wide.r);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.58, 0.50), drip * 0.65 * smoothstep(0.04, 0.3, brightness));
    } else if (isClay && level < 0.97) {
      vec2 tile = vec2(onFace.x / 0.24, weatherPlace.y / (0.3 * sqrt(1.0 - level * level)));
      float isNear = 1.0 - smoothstep(0.15, 0.5, max(fwidth(tile.x), fwidth(tile.y)));
      vec2 inTile = fract(tile);
      float burnt = fract(sin(dot(floor(tile), vec2(12.9898, 78.233))) * 43758.5453);
      float shape = (0.62 + 0.46 * smoothstep(0.0, 0.3, inTile.y)) * (0.78 + 0.3 * sin(inTile.x * 3.14159));
      diffuseColor.rgb *= mix(1.0, shape * (0.82 + 0.36 * burnt), isNear);
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))), diffuseColor.rgb, 0.72) * 0.72;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.11, 0.06), smoothstep(0.5, 0.75, wide.r * 0.6 + close.r * 0.4) * 0.5);
    } else {
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.66, 0.58), smoothstep(0.45, 0.7, wide.r));
    }
  }
`;

function weather(material: THREE.Material): void {
  stains ??= stainPicture();
  const map = { value: stains };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.stains = map;
    shader.uniforms.surfaceDetail = surfaceDetail;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 weatherPlace;")
      .replace("#include <project_vertex>", /* glsl */ `
        #include <project_vertex>
        vec4 weatherAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          weatherAt = instanceMatrix * weatherAt;
        #endif
        weatherPlace = (modelMatrix * weatherAt).xyz;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 weatherPlace;\nuniform sampler2D stains;\nuniform float surfaceDetail;")
      .replace("#include <color_fragment>", WEATHER);
  };
}

/** Rain stains, grit and roof tiles on everything here that is painted in one flat colour. */
export function weathered<Root extends THREE.Object3D>(root: Root): Root {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of [node.material].flat() as THREE.Material[]) {
      const isPlain = (material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshStandardMaterial) && !material.map;
      if (isPlain && !material.transparent && !Object.hasOwn(material, "onBeforeCompile")) weather(material);
    }
  });
  return root;
}
