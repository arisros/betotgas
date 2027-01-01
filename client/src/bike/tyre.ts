import * as THREE from "three";

const BULGE = 0.7;
const BULGE_REACH = 0.05;

const PRESS = /* glsl */ `
  vec3 fromAxle = transformed + axleOffset;
  float towardsRoad = dot(fromAxle, roadDirection);
  float bulge = smoothstep(roadDistance - ${BULGE_REACH.toFixed(3)}, roadDistance, towardsRoad) * ${BULGE.toFixed(1)} * pressed;
  transformed.x += sign(fromAxle.x) * bulge * step(0.01, abs(fromAxle.x));
  transformed -= roadDirection * max(towardsRoad - roadDistance, 0.0);
`;

/** The tyre of one wheel, which the road presses flat where they touch. */
export class Tyre {
  readonly materials: THREE.Material[] = [];
  private readonly uniforms = {
    roadDirection: { value: new THREE.Vector3(0, -1, 0) },
    roadDistance: { value: 10 },
    pressed: { value: 0 },
  };

  constructor(private readonly wheel: THREE.Object3D, private readonly radius: number) {
    wheel.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !/^(tyre|tread)_/.test(node.name)) return;
      const axleOffset = { value: node.position.clone() };
      const material = (node.material as THREE.Material).clone();
      const surface = (node.material as THREE.Material).onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        surface.call(material, shader, renderer);
        Object.assign(shader.uniforms, this.uniforms, { axleOffset });
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nuniform vec3 axleOffset, roadDirection;\nuniform float roadDistance, pressed;")
          .replace("#include <begin_vertex>", `#include <begin_vertex>\n${PRESS}`);
      };
      material.customProgramCacheKey = () => "pressed-tyre";
      node.material = material;
      this.materials.push(material);
    });
  }

  /** `tilt` is how far the bike is pitched up, since the road stays below the wheel. */
  press(pressed: number, tilt: number): void {
    const { roadDirection, roadDistance, pressed: depth } = this.uniforms;
    const turn = this.wheel.rotation.x - tilt;
    roadDirection.value.set(0, -Math.cos(turn), Math.sin(turn));
    roadDistance.value = this.radius - pressed;
    depth.value = pressed;
  }
}
