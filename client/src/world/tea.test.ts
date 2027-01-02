import * as THREE from "three";
import { beforeAll, expect, test, vi } from "vitest";
import { createRoad } from "../sim/road/road";
import { plantTea } from "./tea";
import type { Terrain } from "./terrain";

const road = createRoad({
  id: "test", name: "Test", startHeight: 0, segments: [[200, 0]], slope: { average: 0, waves: [] }, speedBumps: [],
  wetZone: { start: 0, end: 0 }, stops: [], banks: [{ start: 0, left: "valley", right: "valley" }], tea: [{ start: 0, end: 200 }],
});
const flat = { heightAt: () => 0, distanceToRoad: () => Infinity } as unknown as Terrain;

beforeAll(() => {
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => name === "getImageData"
      ? (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) })
      : () => undefined,
    set: () => true,
  });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
});

test("warm-up gets every near shape of the tea, however far away the field is", () => {
  const { tea, shoots } = plantTea(road, flat);
  for (const group of [tea, shoots]) {
    const stretches = group.children.filter((child) => child instanceof THREE.LOD);
    const alone = group.children.filter((child) => child instanceof THREE.InstancedMesh);
    expect(stretches.length).toBeGreaterThan(0);
    for (const stretch of stretches) {
      const near = stretch.levels[0]!.object as THREE.InstancedMesh;
      expect(alone.some((mesh) => mesh.geometry === near.geometry && mesh.material === near.material)).toBe(true);
    }
  }
});
