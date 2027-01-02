import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import type { RouteSpec } from "./route";
import { createRoad, EDGE_LINE_OFFSET, TARMAC_HALF_WIDTH } from "./road";

const road = createRoad(ROUTES.get("bukit-kopi"));

test("one metre of road is one metre in the world", () => {
  for (let s = 0; s < road.length - 1; s += 7) {
    const here = road.at(s);
    const next = road.at(s + 1);
    expect(Math.hypot(next.x - here.x, next.z - here.z)).toBeCloseTo(1, 2);
  }
});

test("positive d is on the rider's right", () => {
  const start = road.at(0);
  expect(start.heading).toBe(0);
  expect(road.toWorld(0, 2).x).toBeCloseTo(start.x + 2);
});

test.each(ROUTES.all)("$id never runs close to an earlier part of itself", (route) => {
  const { at, length } = createRoad(route);
  const points = Array.from({ length: Math.ceil(length / 10) }, (_, index) => at(index * 10));
  let closest = Infinity;
  points.forEach((a, index) => {
    for (const b of points.slice(index + 10)) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  });
  expect(closest).toBeGreaterThan(40);
});

test.each(ROUTES.all)("$id can be ridden from start to finish", (route) => {
  const { at, length } = createRoad(route);
  for (let s = 0; s <= length; s++) {
    expect(Math.abs(at(s).grade)).toBeLessThan(0.2);
    expect(Math.abs(at(s).curvature)).toBeLessThan(1 / 20);
  }
});

test("measured heights shape the road", () => {
  const { at } = createRoad({ ...road.route, slope: { spacing: 100, heights: [0, 5, 10, 10, 0] } });
  expect(at(100).y).toBeCloseTo(road.route.startHeight + 5);
  expect(at(150).grade).toBeCloseTo(0.05);
  expect(at(250).grade).toBeCloseTo(0);
  expect(at(350).grade).toBeCloseTo(-0.1);
});

test("the cliff and the valley can change sides", () => {
  expect([road.cliffShareAt(500, -1), road.cliffShareAt(500, 1)]).toEqual([0, 1]);
  const { cliffShareAt } = createRoad({
    ...road.route, banks: [{ start: 0, left: "cliff", right: "valley" }, { start: 300, left: "valley", right: "valley" }],
  });
  expect([cliffShareAt(100, -1), cliffShareAt(100, 1)]).toEqual([1, 0]);
  expect(cliffShareAt(300, -1)).toBeCloseTo(0.5);
  expect([cliffShareAt(400, -1), cliffShareAt(400, 1)]).toEqual([0, 0]);
});

test("flat land is level with the road and nothing falls away from it", () => {
  const { cliffShareAt, flatShareAt, forestShareAt } = createRoad({
    ...road.route, banks: [{ start: 0, left: "flat", right: "valley" }], forest: [{ start: 100, end: 300 }],
  });
  expect([flatShareAt(100, -1), flatShareAt(100, 1)]).toEqual([1, 0]);
  expect([cliffShareAt(100, -1), cliffShareAt(100, 1)]).toEqual([1, 0]);
  expect([forestShareAt(100), forestShareAt(200), forestShareAt(300)]).toEqual([0, 1, 0]);
});

test("a pothole drops away only where it is, so a rider can steer around it", () => {
  const { bumpHeight } = createRoad({ ...road.route, potholes: [{ s: 100, d: -1.6, length: 1, width: 0.6, depth: 0.06 }] });
  expect(bumpHeight(100, -1.6)).toBeCloseTo(-0.06);
  expect(bumpHeight(100.45, -1.6)).toBeLessThan(0);
  expect(bumpHeight(100.55, -1.6)).toBe(0);
  expect(bumpHeight(100, -1.2)).toBe(0);
});

test.each(ROUTES.all)("$id has a way past every pothole, and none on a speed bump", ({ potholes = [], speedBumps }) => {
  for (const hole of potholes) {
    expect(Math.abs(hole.d) + hole.width / 2).toBeLessThan(TARMAC_HALF_WIDTH);
    for (const bump of speedBumps) expect(Math.abs(bump - hole.s)).toBeGreaterThan(5);
    const beside = potholes.filter(({ s }) => Math.abs(s - hole.s) < 1.5);
    const isFree = (d: number) => beside.every((other) => Math.abs(d - other.d) > other.width / 2 + 0.2);
    expect([-2.8, -2, -1.4, -0.8, -0.3].some(isFree)).toBe(true);
  }
});

test("tea and mist grow from the ends of their stretch", () => {
  expect([road.teaShareAt(500), road.mistAt(500)]).toEqual([0, 0]);
  const { teaShareAt, mistAt } = createRoad({ ...road.route, tea: [{ start: 100, end: 400 }], mist: [{ start: 100, end: 900 }] });
  expect([teaShareAt(99), teaShareAt(250), teaShareAt(401)]).toEqual([0, 1, 0]);
  expect([mistAt(99), mistAt(500), mistAt(901)]).toEqual([0, 1, 0]);
  expect(mistAt(250)).toBeCloseTo(0.5);
});

test("painted lines are slippery in the rain and like any tarmac when dry", () => {
  const { start } = road.route.wetZone;
  const dash = Math.ceil(start / 8) * 8 + 1;
  for (const [s, d] of [[dash, 0], [dash, EDGE_LINE_OFFSET], [dash, -EDGE_LINE_OFFSET]] as const) {
    expect(road.gripAt(s, d)).toBeLessThan(road.gripAt(s, 1.6) * 0.75);
    expect(road.gripAt(s - 400, d)).toBe(1);
  }
  expect(road.gripAt(dash + 4, 0)).toBe(road.gripAt(dash, 1.6));
});

test("gravel lies only in its patch and has less grip than a wet road", () => {
  const { surfaceAt, gripAt } = createRoad({ ...road.route, gravel: [{ s: 100, d: -1.6, length: 6, width: 1.4 }] });
  expect([surfaceAt(100, -1.6), surfaceAt(102.5, -1.6)]).toEqual(["gravel", "gravel"]);
  expect([surfaceAt(103.5, -1.6), surfaceAt(100, -0.8), surfaceAt(102.5, -2.2)]).toEqual(["dry", "dry", "dry"]);
  expect(gripAt(100, -1.6)).toBeLessThan(gripAt(road.route.wetZone.start + 10, 1.6));
});

test("bumps, rain and the verge change the surface", () => {
  expect(road.bumpHeight(road.route.speedBumps[0]!, 0)).toBeCloseTo(0.06);
  expect(road.bumpHeight(100, 0)).toBe(0);
  expect(road.gripAt(100, 0)).toBe(1);
  expect(road.gripAt(road.route.wetZone.start + 10, 0)).toBeLessThan(1);
  expect(road.gripAt(100, 4)).toBeLessThan(1);
});

test.each(ROUTES.all)("$id comes from somewhere and goes on after the finish, away from the rest of the road", (route) => {
  const { at, start, end, length } = createRoad(route);
  for (let s = start; s < end - 1; s++) {
    expect(Math.hypot(at(s + 1).x - at(s).x, at(s + 1).z - at(s).z)).toBeCloseTo(1, 1);
    expect(Math.abs(at(s + 1).y - at(s).y)).toBeLessThan(0.2);
  }
  const closest = (outside: number[], inside: number[]) => Math.min(...outside.flatMap((a) => inside.map((b) =>
    Math.hypot(at(a).x - at(b).x, at(a).z - at(b).z))));
  const every = (from: number, to: number) => Array.from({ length: Math.floor((to - from) / 5) }, (_, index) => from + index * 5);
  expect(closest(every(start, -5), every(120, length))).toBeGreaterThan(40);
  expect(closest(every(length + 5, end), every(0, length - 120))).toBeGreaterThan(40);
});

/** A circuit has no ends. Its own test checks that they meet. */
const withEnds = ROUTES.all.filter(({ circuit }: RouteSpec) => !circuit);

test.each(withEnds)("neither end of $id can be seen along the road", (route) => {
  const { at, start, end, length } = createRoad(route);
  const turnBetween = (from: number, to: number) => Math.abs(at(to).heading - at(from).heading);
  expect(turnBetween(start, 0)).toBeGreaterThan(1.3);
  expect(turnBetween(length, end)).toBeGreaterThan(1.3);
});
