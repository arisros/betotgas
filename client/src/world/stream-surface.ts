import * as THREE from "three";
import { chances, cloudOf, type Cloud } from "../content/noise";
import { drawData } from "../content/surfaces";
import { windTime } from "./foliage";

const SIZE = 256;
const STEEPEST = 1.2;

let picture: THREE.DataTexture | undefined;

/** Ripples: slopes in red and green, foam in blue and wide patches in alpha. */
function ripplePicture(): THREE.DataTexture {
  if (picture) return picture;
  const chance = chances(37);
  const [swell, chop, sparkle, froth, patches] = [7, 19, 47, 33, 4].map((cells) => cloudOf(cells, chance)) as
    [Cloud, Cloud, Cloud, Cloud, Cloud];
  const heightAt = (u: number, v: number) => 0.06 * swell(u, v) + 0.03 * chop(u, v) + 0.01 * sparkle(u, v);
  const step = 1 / SIZE;
  const packed = (slope: number) => THREE.MathUtils.clamp(0.5 + slope / (2 * STEEPEST), 0, 1);
  picture = drawData((u, v) => {
    const here = heightAt(u, v);
    // Foam gathers in threads between the bubbles.
    const threads = 1 - Math.abs(2 * froth(u, v) - 1);
    return [
      packed((here - heightAt(u + step, v)) / step), packed((here - heightAt(u, v + step)) / step),
      threads ** 3 * 0.7 + 0.3 * sparkle(u, v), patches(u, v),
    ];
  }, SIZE);
  return picture;
}

interface Water {
  color: THREE.ColorRepresentation;
  /** Metres that one picture of the ripples covers, and how steep they are. */
  tile: number;
  ripples: number;
  /** Metres each second. */
  speed: number;
}

/**
 * Water that mirrors the sky. With `stream`, the geometry gives metres along and across in `uv` and the share of
 * white water in `foam`. Without it the water lies still and only trembles.
 */
export function waterMaterial({ color, tile, ripples, speed }: Water, kind: "stream" | "still"): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.07, metalness: 0, envMapIntensity: kind === "still" ? 1.7 : 1.1 });
  const isStream = kind === "stream";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { windTime, rippleMap: { value: ripplePicture() } });
    const varyings = "varying vec2 vWaterPlace;\nvarying float vFoam;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${isStream ? "attribute float foam;" : ""}\n${varyings}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vWaterPlace = ${isStream ? "uv" : "position.xz"};
        vFoam = ${isStream ? "foam" : "0.0"};`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D rippleMap;\nuniform float windTime;\n${varyings}`)
      .replace("#include <map_fragment>", /* glsl */ `
        vec2 place = vWaterPlace * ${(1 / tile).toFixed(4)};
        float moved = windTime * ${(speed / tile).toFixed(4)};
        vec4 first = texture2D(rippleMap, place * vec2(1.0, 0.55) - vec2(0.0, moved * 0.55));
        vec4 second = texture2D(rippleMap, place * vec2(1.9, 1.1) + vec2(0.37, 0.11) - vec2(moved * 0.07, moved * 1.45));
        vec2 rippleSlope = (first.xy + second.xy - 1.0) * ${(STEEPEST * ripples).toFixed(3)};
        float white = vFoam <= 0.0 ? 0.0 : smoothstep(0.8, 1.15, vFoam * 0.62 + first.b * 0.4 + second.b * 0.4) * (0.35 + 0.65 * vFoam);
        diffuseColor.rgb *= mix(0.65, 1.35, first.a);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.64), white);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.9, white);")
      .replace("#include <normal_fragment_maps>", /* glsl */ `
        vec3 flowing = normalize(dFdx(-vViewPosition) * dFdy(vWaterPlace.y) - dFdy(-vViewPosition) * dFdx(vWaterPlace.y));
        vec3 sideways = cross(normal, flowing);
        normal = normalize(normal + sideways * rippleSlope.x + cross(sideways, normal) * rippleSlope.y);`);
  };
  material.customProgramCacheKey = () => `water-${kind}-${tile}-${ripples}-${speed}`;
  return material;
}
