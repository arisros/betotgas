import { DoubleSide, Raycaster, Vector3, type MeshLambertMaterial } from "three";
import { describe, expect, it, test, vi } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { clearOfFork } from "./fork-view";
import { bankAt, bankHeight, createTerrain } from "./terrain";
import { waterLand } from "./water-land";

// A route with tea paints its texture on a canvas, which only a browser has. No test reads the pixels.
vi.stubGlobal("document", {
  createElement: () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        canvas,
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData() {},
      }),
    };
    return canvas;
  },
});

describe.each(ROUTES.all)("groundAt on $id", (route) => {
  const road = createRoad(route);
  const terrain = createTerrain(road);

  it("is never below the road or its banks", () => {
    const clearance = clearOfFork(road);
    for (let s = 3; s < road.length - 3; s += 11) {
      for (const d of [-19, -9, 0, 7, 13, 24]) {
        const { x, y, z } = road.toWorld(s, d);
        // Beside the mouths of a fork the banks give way to it.
        const drawn = d === 0 ? y : Math.min(y + bankAt(road, s, d), clearance.ceiling(x, z));
        expect(terrain.groundAt(x, z), `s ${s}, d ${d}`).toBeGreaterThan(drawn - 1);
      }
      const { x, y, z } = road.toWorld(s, 0);
      expect(terrain.groundAt(x, z)).toBeCloseTo(y, 1);
    }
  });

  it("knows a cliff that rises on the left", () => {
    const turned = createRoad({ ...road.route, buildings: undefined, banks: [{ start: 0, left: "cliff", right: "valley" }] });
    const { groundAt } = createTerrain(turned);
    const isBare = (s: number) => turned.pads.every((pad) => pad.side > 0 || Math.abs(pad.s - s) > 20);
    const bare = Array.from({ length: turned.length - 100 }, (_, s) => s + 50).find(isBare)!;
    const { x, y, z } = turned.toWorld(bare, -14);
    expect(groundAt(x, z)).toBeGreaterThan(y + 4);
  });

  it("follows the drawn hills far from the road", () => {
    (terrain.mesh.material as MeshLambertMaterial).side = DoubleSide;
    terrain.mesh.updateMatrixWorld();
    const ray = new Raycaster();
    for (let s = 20; s < road.length; s += 130) {
      for (const d of [-110, -60, 45, 90]) {
        const { x, z } = road.toWorld(s, d);
        ray.set(new Vector3(x, 5000, z), new Vector3(0, -1, 0));
        const [hit] = ray.intersectObject(terrain.mesh);
        expect(terrain.groundAt(x, z), `s ${s}, d ${d}`).toBeGreaterThan(hit!.point.y - 1.05);
      }
    }
  }, 30_000);
});

test.each(ROUTES.all.filter(({ water }) => water?.dam))("groundAt follows the whole face of the dam on $id", (route) => {
  const road = createRoad(route);
  const terrain = createTerrain(road);
  const { start, end, side } = route.water!.dam!;
  for (let s = start + 2; s < end; s += 7) {
    for (let down = 0.05; down < 1; down += 0.1) {
      const { d, y } = waterLand(road)!.damFace(s, down);
      const face = road.toWorld(s, side * d);
      expect(terrain.groundAt(face.x, face.z), `s ${s}, d ${d}`).toBeGreaterThan(face.y + y - 0.5);
    }
  }
});

describe("bankHeight", () => {
  it("leaves the ground at the barrier smooth", () => {
    for (let s = 0; s < 1190; s += 7) {
      expect(bankHeight([], s, 5.8)).toBeCloseTo(-0.1);
      expect(bankHeight([], s, -5.8)).toBeCloseTo(-0.1);
    }
  });

  it("makes the cliff uneven along the road", () => {
    const heights = Array.from({ length: 100 }, (_, index) => bankHeight([], index * 5, 12));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.4);
  });

  it("can put the cliff on the left and the valley on the right", () => {
    expect(bankHeight([], 50, -12, 1)).toBeGreaterThan(3);
    expect(bankHeight([], 50, 12, 0)).toBeCloseTo(-4);
  });

  it("keeps the ground flat where a building stands", () => {
    for (let d = 6; d <= 13; d++) expect(bankHeight([{ s: 100, side: 1 }], 100, d)).toBeCloseTo(-0.12);
  });
});
