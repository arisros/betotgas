import * as THREE from "three";
import { expect, test } from "vitest";
import { lensPlaces } from "./halo";
import { Lights } from "./lights";

/** One small lens at each place. */
function lensesAt(...places: [number, number, number][]): THREE.Mesh {
  const corners = places.flatMap(([x, y, z]) => [x - 0.01, y, z, x + 0.01, y, z, x, y + 0.01, z]);
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: "lamp" }));
}

const FROM_AHEAD = new THREE.Vector3(0, 1, 10);
const FROM_BEHIND = new THREE.Vector3(0, 1, -10);

function bikeWithLamps() {
  const bike = new THREE.Group();
  const headlamp = lensesAt([-0.1, 0.7, 0.7], [0.1, 0.7, 0.7]);
  bike.add(headlamp);
  for (const name of ["signal_left", "signal_right", "spot_lamps"]) {
    const group = new THREE.Group();
    group.name = name;
    group.add(lensesAt([0.2, 0.9, 0.5]));
    bike.add(group);
  }
  return { lights: new Lights(bike), spotLamps: bike.getObjectByName("spot_lamps")!, headlamp };
}

const strengthOf = (mesh: THREE.Object3D) => ((mesh as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity;

test("a signal lights at once and flashes on its own side only", () => {
  const { lights } = bikeWithLamps();
  lights.signal = "left";
  lights.update(false, 0.016, FROM_AHEAD);
  expect(lights.isLit).toEqual({ left: true, right: false });
  lights.update(false, 0.4, FROM_AHEAD);
  expect(lights.isLit).toEqual({ left: false, right: false });
  lights.update(false, 0.35, FROM_AHEAD);
  expect(lights.isLit).toEqual({ left: true, right: false });
});

test("a fallen bike flashes both sides, and stops once it is up", () => {
  const { lights } = bikeWithLamps();
  lights.update(true, 0.016, FROM_AHEAD);
  expect(lights.isLit).toEqual({ left: true, right: true });
  lights.update(false, 0.016, FROM_AHEAD);
  expect(lights.isLit).toEqual({ left: false, right: false });
});

test("the headlamp is always on, and passing makes it and its beam brighter", () => {
  const { lights, headlamp } = bikeWithLamps();
  lights.update(false, 0.016, FROM_AHEAD);
  const [lens, beam] = [strengthOf(headlamp), lights.beam.intensity];
  expect(lens).toBeGreaterThan(0);
  expect(beam).toBeGreaterThan(0);
  lights.isPassing = true;
  lights.update(false, 0.016, FROM_AHEAD);
  expect(strengthOf(headlamp)).toBeGreaterThan(lens);
  expect(lights.beam.intensity).toBeGreaterThan(beam);
});

test("the headlamp glows for someone ahead of the bike, and not for the rider behind it", () => {
  const { lights, headlamp } = bikeWithLamps();
  headlamp.updateMatrixWorld(true);
  lights.update(false, 0.016, FROM_AHEAD);
  expect(headlamp.children.map(({ visible }) => visible)).toEqual([true, true]);
  lights.update(false, 0.016, FROM_BEHIND);
  expect(headlamp.children.map(({ visible }) => visible)).toEqual([false, false]);
});

test("driving lamps light only when fitted, by their switch or by passing", () => {
  const { lights, spotLamps } = bikeWithLamps();
  const lens = spotLamps.children[0]!;
  lights.isPassing = true;
  lights.update(false, 0.016, FROM_AHEAD);
  expect(spotLamps.visible).toBe(false);
  const highBeam = lights.beam.intensity;

  lights.fitSpotLamps(true);
  lights.update(false, 0.016, FROM_AHEAD);
  expect(spotLamps.visible).toBe(true);
  expect(strengthOf(lens)).toBeGreaterThan(0);
  expect(lights.beam.intensity).toBeGreaterThan(highBeam);

  lights.isPassing = false;
  lights.update(false, 0.016, FROM_AHEAD);
  expect(strengthOf(lens)).toBe(0);
  lights.fitSpotLamps(true, true);
  lights.update(false, 0.016, FROM_AHEAD);
  expect(strengthOf(lens)).toBeGreaterThan(0);
});

test("a mesh with four lenses glows in four places, each outside its glass", () => {
  const mesh = lensesAt([-0.2, 0.9, 0.5], [0.2, 0.9, 0.5], [-0.2, 0.7, -0.9], [0.2, 0.7, -0.9]);
  mesh.updateMatrixWorld(true);
  const places = lensPlaces(mesh);
  expect(places).toHaveLength(4);
  expect(Math.max(...places.map(({ z }) => z))).toBeGreaterThan(0.5);
  expect(Math.min(...places.map(({ z }) => z))).toBeLessThan(-0.9);
});

test("a bike that is off shines nowhere, and lights up again with the engine", () => {
  const { lights, headlamp } = bikeWithLamps();
  lights.fitSpotLamps(true, true);
  lights.signal = "left";
  lights.isOn = false;
  lights.update(false, 0.016, FROM_AHEAD);
  expect([strengthOf(headlamp), lights.beam.intensity, lights.isLit.left]).toEqual([0, 0, false]);
  lights.isOn = true;
  lights.update(false, 0.016, FROM_AHEAD);
  expect(strengthOf(headlamp)).toBeGreaterThan(0);
  expect(lights.beam.intensity).toBeGreaterThan(0);
});
