import * as THREE from "three";
import { expect, it } from "vitest";
import { Atmosphere } from "./atmosphere";
import { QUALITY_STEPS } from "./graphics";

const scene = new THREE.Scene();
const atmosphere = new Atmosphere(scene, {}, () => new THREE.Texture());

it("mixes the fog in before tone mapping, once, in every material that has fog", () => {
  expect(THREE.ShaderChunk.fog_fragment).toBe("");
  expect(THREE.ShaderChunk.opaque_fragment.match(/vFog\.a/g)).toHaveLength(1);
  for (const name of ["basic", "lambert", "physical", "points", "sprite"] as const) {
    const { vertexShader, fragmentShader } = THREE.ShaderLib[name];
    expect(vertexShader).toContain("#include <fog_vertex>");
    expect(fragmentShader.indexOf("#include <opaque_fragment>")).toBeGreaterThan(0);
    expect(fragmentShader.indexOf("#include <opaque_fragment>")).toBeLessThan(fragmentShader.indexOf("#include <tonemapping_fragment>"));
  }
});

it("moves the thick air with the road, for every material at once", () => {
  const [first, second] = [1, 2].map(() => THREE.UniformsUtils.clone(THREE.ShaderLib.lambert.uniforms));
  atmosphere.setQuality(QUALITY_STEPS[0]!);
  atmosphere.update(new THREE.Vector3(0, 52, 0), new THREE.Vector3(0, 50, 0), 1);
  expect(first!.air!.value).toBe(second!.air!.value);
  expect(first!.air!.value.w).toBe(50);
  expect(first!.airSun!.value.x).toBe(0);
});

const fogOf = (mist: number, step = 0) => {
  atmosphere.setQuality(QUALITY_STEPS[step]!);
  atmosphere.update(new THREE.Vector3(), new THREE.Vector3(), mist);
  const { near, far } = scene.fog as THREE.Fog;
  return [near, far];
};

it("keeps a clear day clear for 100 m, and hides the end of every draw distance", () => {
  for (const [step, { drawDistance }] of QUALITY_STEPS.entries()) {
    const [near, far] = fogOf(0, step);
    expect(near).toBeGreaterThan(90);
    expect(far).toBeLessThan(drawDistance);
  }
});

it("leaves thick mist as it was, and gets there early in a stretch", () => {
  for (const mist of [0.5, 1]) {
    const [near, far] = fogOf(mist);
    expect(near).toBeCloseTo(THREE.MathUtils.lerp(14, 4, mist));
    expect(far).toBeCloseTo(THREE.MathUtils.lerp(340 * 0.62, 85, mist));
  }
});
