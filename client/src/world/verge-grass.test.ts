import * as THREE from "three";
import { beforeAll, expect, test, vi } from "vitest";
import { BARRIER_OFFSET, createRoad, TARMAC_HALF_WIDTH } from "../sim/road/road";
import type { RouteSpec } from "../sim/road/route";
import { GRASS_CLUMPS, VergeGrass } from "./verge-grass";

const route: RouteSpec = {
  id: "test", name: "Test", startHeight: 0, segments: [[400, 0]], slope: { average: 0, waves: [] },
  speedBumps: [], wetZone: { start: 0, end: 0 }, stops: [], banks: [{ start: 0, left: "valley", right: "valley" }],
};
const road = createRoad(route);

/** Where each tuft stands. The road runs straight towards -z, so x is the distance from the middle. */
function tufts(grass: VergeGrass): THREE.Vector3[] {
  const matrix = new THREE.Matrix4();
  return Array.from({ length: grass.mesh.count }, (_, index) => {
    grass.mesh.getMatrixAt(index, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  });
}

beforeAll(() => {
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => name === "getImageData"
      ? (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) })
      : () => undefined,
    set: () => true,
  });
  vi.stubGlobal("Image", class {});
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
});

test("every rider sees the same grass, wherever they came from", () => {
  const [straightThere, cameBack] = [new VergeGrass(road), new VergeGrass(road)];
  straightThere.update(120, true);
  cameBack.update(300, true);
  cameBack.update(120, true);
  expect(tufts(cameBack)).toEqual(tufts(straightThere));
});

test("no grass grows on the tarmac", () => {
  const grass = new VergeGrass(road);
  grass.update(120, true);
  expect(Math.min(...tufts(grass).map(({ x }) => Math.abs(x)))).toBeGreaterThan(TARMAC_HALF_WIDTH);
});

test("the lighter version has far less grass, still on both sides", () => {
  const grass = new VergeGrass(road);
  grass.update(120, true);
  const full = grass.mesh.count;
  grass.update(120, false);
  expect(grass.mesh.count).toBeLessThan(full / 2);
  const left = tufts(grass).filter(({ x }) => x < 0).length;
  expect(left / grass.mesh.count).toBeGreaterThan(0.35);
  expect(left / grass.mesh.count).toBeLessThan(0.65);
});

test.each([true, false])("grass already stands far ahead of the rider, full graphics: %s", (isFull) => {
  const grass = new VergeGrass(road);
  grass.update(120, isFull);
  const ahead = tufts(grass).map(({ z }) => -z - 120);
  expect(Math.max(...ahead)).toBeGreaterThan(isFull ? 110 : 70);
});

/** Where each tuft stands along the road, and how far from the camera it has grown away. */
function shown(grass: VergeGrass, reach: number): Map<string, { ahead: number; gone: number }> {
  const lasts = grass.mesh.geometry.getAttribute("lasts");
  return new Map(tufts(grass).map(({ x, z }, index) => [`${x} ${z}`, { ahead: -z, gone: lasts.getX(index) * reach }]));
}

test.each([[true, 130], [false, 85]])("no tuft pops up on the way, full graphics: %s", (isFull, reach) => {
  const grass = new VergeGrass(road);
  grass.update(40, isFull);
  let before = shown(grass, reach);
  for (let s = 41; s <= 120; s++) {
    grass.update(s, isFull);
    const now = shown(grass, reach);
    for (const [place, { ahead, gone }] of now) {
      if (!before.has(place) && ahead > s) expect(ahead - s).toBeGreaterThanOrEqual(gone - 1);
    }
    before = now;
  }
});

test("clumps stay behind the rail", () => {
  const clumps = new VergeGrass(road, GRASS_CLUMPS);
  clumps.update(20, true);
  expect(clumps.mesh.count).toBeGreaterThan(0);
  expect(Math.min(...tufts(clumps).map(({ x }) => Math.abs(x)))).toBeGreaterThanOrEqual(BARRIER_OFFSET);
});

test("grass ahead is made one stretch a frame, before it is needed", () => {
  const grass = new VergeGrass(road);
  const made = () => (grass as unknown as { cells: Map<number, unknown> }).cells.size;
  grass.update(120, true);
  const atFirst = made();
  grass.update(120, true);
  expect(made()).toBe(atFirst + 1);
  for (let frame = 0; frame < 20; frame++) grass.update(120, true);
  const ready = made();
  grass.update(130, true);
  expect(made()).toBe(ready);
});
