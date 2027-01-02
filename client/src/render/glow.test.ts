import * as THREE from "three";
import { expect, test } from "vitest";
import { Glow, MOST_GLOWS, type GlowSpec } from "./glow";

function setUp() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld();
  const glow = new Glow(scene, 1);
  const lamp = (spec: Partial<GlowSpec> = {}, object: THREE.Object3D = new THREE.Object3D()) => {
    object.userData.glow = { points: [0, 0, -5, 0, 0, 0], color: 0xff0000, width: 1, height: 1, ...spec } satisfies GlowSpec;
    scene.add(object);
    return object;
  };
  const shown = () => {
    scene.updateMatrixWorld();
    glow.gather(camera);
    return glow.shown;
  };
  return { scene, glow, lamp, shown };
}

test("a lamp glows only while it and everything above it is visible and in the scene", () => {
  const { scene, lamp, shown } = setUp();
  const bike = new THREE.Group();
  const light = lamp();
  bike.add(light);
  scene.add(bike);
  expect(shown()).toBe(1);
  bike.visible = false;
  expect(shown()).toBe(0);
  bike.visible = true;
  bike.removeFromParent();
  expect(shown()).toBe(0);
});

test("lamps that are switched off or far away are left out", () => {
  const { lamp, shown } = setUp();
  lamp({ isLit: () => false });
  lamp({ points: [0, 0, -500, 0, 0, 0] });
  lamp({ reach: 2 });
  expect(shown()).toBe(0);
});

test("an instanced mesh glows once for each instance that is drawn", () => {
  const { lamp, shown } = setUp();
  const vehicles = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  vehicles.count = 3;
  lamp({}, vehicles);
  expect(shown()).toBe(3);
});

test("there is a most it draws, and switching it off draws nothing", () => {
  const { glow, lamp, shown } = setUp();
  lamp({ points: Array.from({ length: MOST_GLOWS + 5 }, () => [0, 0, -5, 0, 0, 0]).flat() });
  expect(shown()).toBe(MOST_GLOWS);
  glow.setEnabled(false);
  expect(glow.mesh.visible).toBe(false);
});
