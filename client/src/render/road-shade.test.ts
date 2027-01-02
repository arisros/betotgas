import * as THREE from "three";
import { expect, test } from "vitest";
import { RoadShade, roadShadeUniforms, SHADE_SIZE, SHADE_SPAN } from "./road-shade";
import { sunInAir } from "./sky";

/** A tree 6 m high and 4 m across at the middle of the world. */
function tree(): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(4, 6, 4).translate(0, 3, 0), undefined, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4());
  mesh.updateMatrixWorld(true);
  return mesh;
}

const shadeAt = (x: number, z: number) => {
  const pixels = roadShadeUniforms.shadeMap.value.image.data as Uint8Array;
  const place = (metres: number) => Math.floor((metres / SHADE_SPAN + 0.5) * SHADE_SIZE);
  let most = 0;
  for (let row = -2; row <= 2; row++) {
    for (let column = -2; column <= 2; column++) most = Math.max(most, pixels[((place(z) + row) * SHADE_SIZE + place(x) + column) * 2]!);
  }
  return most;
};

test("a tree throws its shade away from the sun", () => {
  Object.assign(sunInAir.sunWay, { x: Math.SQRT1_2, y: Math.SQRT1_2, z: 0 });
  const shade = new RoadShade();
  shade.setCasters([tree()]);
  shade.update(new THREE.Vector3(), 1, 0);
  expect(shadeAt(-4, 0)).toBeGreaterThan(0);
  expect(shadeAt(6, 0)).toBe(0);
});

test("without cast shadows nothing is shaded", () => {
  const shade = new RoadShade();
  shade.setCasters([tree()]);
  shade.update(new THREE.Vector3(), 0, 0);
  expect(roadShadeUniforms.shadeStrength.value.x).toBe(0);
});
