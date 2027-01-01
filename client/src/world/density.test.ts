import * as THREE from "three";
import { beforeAll, expect, test, vi } from "vitest";
import { createRoad, TARMAC_HALF_WIDTH } from "../sim/road/road";
import type { RouteSpec } from "../sim/road/route";
import { setDensity } from "./density";
import { plantRoadside } from "./planting";
import type { Terrain } from "./terrain";
import { VergeDetails } from "./verge-details";

const route: RouteSpec = {
  id: "test", name: "Test", startHeight: 0, segments: [[200, 0]], slope: { average: 0, waves: [] },
  speedBumps: [], wetZone: { start: 0, end: 0 }, stops: [], banks: [{ start: 0, left: "valley", right: "valley" }],
};
const road = createRoad(route);
const flat = { heightAt: () => 0, distanceToRoad: () => Infinity } as unknown as Terrain;

const meshesOf = (root: THREE.Object3D) => {
  const meshes: THREE.InstancedMesh[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) meshes.push(object);
  });
  return meshes;
};

const placesOf = (meshes: readonly THREE.InstancedMesh[]) =>
  meshes.map((mesh) => Array.from(mesh.instanceMatrix.array.slice(0, mesh.count * 16)));

beforeAll(() => {
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => name === "getImageData"
      ? (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) })
      : () => undefined,
    set: () => true,
  });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
});

test("the denser picture adds plants to the same meshes, and gives all of them back", () => {
  const planted = plantRoadside(road, flat);
  const meshes = meshesOf(planted);
  const dense = placesOf(meshes);
  setDensity(planted, false);
  const sparse = placesOf(meshes);
  const total = (places: number[][]) => places.reduce((sum, { length }) => sum + length, 0);
  expect(total(dense)).toBeGreaterThan(total(sparse) * 1.3);
  sparse.forEach((places, index) => expect(dense[index]!.slice(0, places.length)).toEqual(places));
  expect(Math.min(...meshes.map((mesh) => mesh.count))).toBeGreaterThan(0);
  setDensity(planted, true);
  expect(placesOf(meshes)).toEqual(dense);
});

test("every rider sees the same stones and flowers, wherever they came from", () => {
  const [straightThere, cameBack] = [new VergeDetails(road), new VergeDetails(road)];
  straightThere.update(100, true);
  cameBack.update(180, true);
  cameBack.update(100, true);
  expect(placesOf(cameBack.meshes)).toEqual(placesOf(straightThere.meshes));
});

test("stones and flowers keep off the tarmac, and the lighter picture has none", () => {
  const details = new VergeDetails(road);
  details.update(100, true);
  for (const places of placesOf(details.meshes)) {
    expect(places.length).toBeGreaterThan(0);
    // The road runs straight towards -z, so x is the distance from the middle.
    for (let at = 12; at < places.length; at += 16) expect(Math.abs(places[at]!)).toBeGreaterThan(TARMAC_HALF_WIDTH);
  }
  details.update(100, false);
  expect(details.meshes.map((mesh) => mesh.visible)).toEqual([false, false]);
});
