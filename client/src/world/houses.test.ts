import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house } from "./houses";
import { random, Shapes, shophouse } from "./town";

const WIDTH = 7;
const SEEDS = Array.from({ length: 60 }, (_, index) => index + 1);

function counted(seed: number) {
  const next = random(seed);
  const counter = { taken: 0, next: () => (counter.taken++, next()) };
  return counter;
}

function built(seed: number, isNear: boolean) {
  const shapes = new Shapes();
  house(shapes, WIDTH, random(seed), isNear);
  const group = new THREE.Group().add(...shapes.meshes());
  let triangles = 0;
  const colors = new Set<string>();
  group.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const { position, color } = part.geometry.attributes as Record<string, THREE.BufferAttribute>;
    triangles += position!.count / 3;
    for (let at = 0; at < color!.count; at++) colors.add([color!.getX(at), color!.getY(at), color!.getZ(at)].map((part) => part.toFixed(3)).join());
  });
  return { triangles, box: new THREE.Box3().setFromObject(group), look: `${triangles} ${[...colors].sort().join(" ")}` };
}

describe("house", () => {
  it("takes as many numbers whatever it looks like, so the rest of the town stays in place", () => {
    for (const isNear of [true, false]) {
      const takes = SEEDS.map((seed) => {
        const counter = counted(seed);
        house(new Shapes(), WIDTH, counter.next, isNear);
        return counter.taken;
      });
      expect(new Set(takes)).toEqual(new Set([5]));
    }
  });

  it("stays on its plot, apart from the eaves", () => {
    for (const seed of SEEDS) {
      const plot = 6 + random(seed)() * 2;
      const { box } = built(seed, true);
      expect(box.max.z).toBeLessThan(plot / 2 + 0.5);
      expect(box.min.z).toBeGreaterThan(-plot / 2 - 0.8);
      expect(Math.max(box.max.x, -box.min.x)).toBeLessThan(WIDTH / 2 + 0.8);
    }
  });

  it("is cheap far from the road and affordable beside it", () => {
    expect(Math.max(...SEEDS.map((seed) => built(seed, false).triangles))).toBeLessThan(250);
    expect(Math.max(...SEEDS.map((seed) => built(seed, true).triangles))).toBeLessThan(1000);
  });

  it("hardly ever looks like another one", () => {
    expect(new Set(SEEDS.map((seed) => built(seed, true).look)).size).toBeGreaterThan(SEEDS.length * 0.9);
  });
});

describe("shophouse", () => {
  it("takes as many numbers whatever it looks like", () => {
    const takes = SEEDS.flatMap((seed) => [true, false].map((isNear) => {
      const counter = counted(seed);
      shophouse(new Shapes(), WIDTH, counter.next, isNear);
      return counter.taken;
    }));
    expect(new Set(takes)).toEqual(new Set([4]));
  });
});
