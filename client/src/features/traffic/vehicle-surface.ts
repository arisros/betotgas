import * as THREE from "three";

const ROAD_DUST = new THREE.Color(0x6b6150);

/** Gives each corner the roughness and metalness of the material it came from, so one draw call keeps them all. */
export function keepSurface(part: THREE.BufferGeometry, { roughness, metalness }: Pick<THREE.MeshStandardMaterial, "roughness" | "metalness">): void {
  const surface = new Float32Array(part.getAttribute("position").count * 2);
  for (let index = 0; index < surface.length; index += 2) surface.set([roughness, metalness], index);
  part.setAttribute("surface", new THREE.BufferAttribute(surface, 2));
}

/** Paint, glass and metal that mirror the sky, under the dust that wheels throw up. */
export function vehicleMaterial(parameters: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial(parameters);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roadDust = { value: ROAD_DUST };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 surface;\nvarying vec2 vSurface;\nvarying vec3 vOnVehicle;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = surface;\nvOnVehicle = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 roadDust;\nvarying vec2 vSurface;\nvarying vec3 vOnVehicle;")
      .replace("#include <roughnessmap_fragment>", /* glsl */ `
        float dustEdge = 0.12 * sin(vOnVehicle.z * 3.1 + sin(vOnVehicle.z * 7.3)) + 0.05 * sin(vOnVehicle.z * 23.0 + vOnVehicle.x * 9.0);
        float dust = 0.5 * (1.0 - smoothstep(0.25, 1.0, vOnVehicle.y + dustEdge));
        diffuseColor.rgb = mix(diffuseColor.rgb, roadDust, dust);
        float roughnessFactor = mix(vSurface.x, 0.95, dust);`)
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y * (1.0 - dust);");
  };
  return material;
}
