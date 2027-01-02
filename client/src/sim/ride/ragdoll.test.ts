import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { BARRIER_OFFSET, createRoad, type Road } from "../road/road";
import type { Fall } from "./crash";
import { BODY_POINTS, Ragdoll, type BodyPoint, type Launch, type Solid, type Vector } from "./ragdoll";

const realRoad = createRoad(ROUTES.get("bukit-kopi"));
const flatRoad: Road = {
  ...realRoad, length: 100_000, at: (s) => ({ x: 0, y: 0, z: -s, heading: 0, curvature: 0, grade: 0 }), edgeAt: () => BARRIER_OFFSET,
  toWorld: (s, d) => ({ x: d, y: 0, z: -s }),
};
const FALLS: (Fall | null)[] = ["front", "rear", "highside", "flip", "barrier", null];

const HALF: [string, Vector][] = [
  ["shoulder", [0.17, 1.355, 0.225]], ["elbow", [0.3, 1.13, 0.05]], ["hand", [0.3, 1.095, -0.2]],
  ["hip", [0.09, 0.9, 0.3]], ["knee", [0.18, 0.8, -0.09]], ["foot", [0.17, 0.5, -0.09]],
];
const SEATED = Object.fromEntries([
  ["pelvis", [0, 0.87, 0.32]], ["waist", [0, 1.11, 0.278]], ["neck", [0, 1.62, 0.15]], ["crown", [0, 1.74, 0.13]],
  ...HALF.flatMap(([name, [x, y, z]]) => [[`${name}_left`, [-x, y, z]], [`${name}_right`, [x, y, z]]]),
]) as Record<BodyPoint, Vector>;

interface Thrown { fall?: Fall | null; lean?: number; speed?: number; sideways?: number; d?: number; seconds?: number; solid?: Solid }

function fallOff({ fall = "front", lean = 0.6, speed = 60 / 3.6, sideways = 0, d = 0, seconds = 7, solid }: Thrown, fps = 60) {
  const start = Object.fromEntries(BODY_POINTS.map((name) => {
    const [x, y, z] = SEATED[name];
    return [name, [d + x * Math.cos(lean) + y * Math.sin(lean), y * Math.cos(lean) - x * Math.sin(lean) + 0.05, z - 100]];
  })) as Record<BodyPoint, Vector>;
  const launch: Launch = { velocity: [sideways, 0, -speed], right: [1, 0, 0], lean, fall };
  const body = new Ragdoll(start, launch, 100);
  const frames: Record<BodyPoint, Vector>[] = [];
  for (let frame = 0; frame < seconds * fps; frame++) {
    const place = solid && { ...solid, s: solid.s + (solid.speed * frame) / fps };
    body.advance(flatRoad, 1 / fps, undefined, place && [place]);
    frames.push(Object.fromEntries(BODY_POINTS.map((name) => [name, body.point(name)])) as Record<BodyPoint, Vector>);
  }
  return frames;
}
const gap = (a: Vector, b: Vector) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const slidFrom100 = (frame: Record<BodyPoint, Vector>) => -frame.pelvis[2] - 100;

test("a thrown body slides to a stop, sooner than the bike does", () => {
  const frames = fallOff({});
  const [last, earlier] = [frames.at(-1)!, frames.at(-30)!];
  for (const name of BODY_POINTS) expect(gap(last[name], earlier[name]), name).toBeLessThan(0.03);
  expect(slidFrom100(last)).toBeGreaterThan(17);
  expect(slidFrom100(last)).toBeLessThan(30);
});

test("gravity brings every part of the body down to the road", () => {
  for (const fall of FALLS) for (const lean of [-0.6, 0.05, 0.6]) {
    const last = fallOff({ fall, lean, speed: 9, seconds: 3.5 }).at(-1)!;
    for (const name of BODY_POINTS) {
      expect(last[name][1], `${name} after ${fall}`).toBeLessThan(0.45);
      expect(last[name][1], `${name} after ${fall}`).toBeGreaterThan(0.02);
    }
    expect(last.pelvis[1]).toBeLessThan(0.25);
  }
});

test("a highside lifts the rider off the seat, and no fall lifts them more than half a metre", () => {
  const seatHeight = fallOff({ seconds: 0.02 })[0]!.pelvis[1];
  const topOf = (fall: Fall | null, speed: number) =>
    Math.max(...fallOff({ fall, speed, seconds: 3 }).map(({ pelvis }) => pelvis[1]));
  expect(topOf("highside", 14)).toBeGreaterThan(seatHeight + 0.1);
  for (const fall of FALLS) for (const speed of [8, 14, 17]) expect(topOf(fall, speed), `${fall}`).toBeLessThan(seatHeight + 0.5);
});

test("the bike under the rider moves them aside without throwing them up", () => {
  const body = new Ragdoll(SEATED, { velocity: [0, 0, 0], right: [1, 0, 0], lean: 0, fall: null }, 0);
  let highest = 0;
  for (let frame = 0; frame < 60; frame++) {
    body.advance(flatRoad, 1 / 60, { from: [0, 0.6, 0.8], to: [0, 0.6, -0.6], radius: 0.3 });
    for (const name of BODY_POINTS) highest = Math.max(highest, body.point(name)[1]);
  }
  expect(highest).toBeLessThan(SEATED.crown[1] + 0.25);
});

test("a bike that slides along under the rider never throws them higher than the fall did", () => {
  for (const speed of [9, 14, 17]) for (const lean of [-0.5, 0.35]) {
    const start = Object.fromEntries(BODY_POINTS.map((name) => {
      const [x, y, z] = SEATED[name];
      return [name, [x * Math.cos(lean) + y * Math.sin(lean), y * Math.cos(lean) - x * Math.sin(lean) + 0.05, z]];
    })) as Record<BodyPoint, Vector>;
    const body = new Ragdoll(start, { velocity: [0, 0, -speed], right: [1, 0, 0], lean, fall: "highside" }, 0);
    let [bikeSpeed, bikeZ] = [speed, 0];
    for (let frame = 0; frame < 150; frame++) {
      bikeSpeed = Math.max(bikeSpeed - 4.4 / 60, 0);
      bikeZ -= bikeSpeed / 60;
      const height = Math.max(0.5 - frame * 0.02, 0.15);
      const side = -Math.sign(lean) * (0.65 - height);
      body.advance(flatRoad, 1 / 60, { from: [side, height, bikeZ + 0.75], to: [side, height, bikeZ - 0.6], radius: 0.2 });
      expect(body.point("pelvis")[1]).toBeLessThan(1.3);
    }
  }
});

test("a lost tyre makes the rider slide, not cartwheel, and lands them within a second", () => {
  for (const speed of [8, 14, 17]) for (const lean of [-0.3, 0.6]) {
    const frames = fallOff({ speed, lean, seconds: 4 });
    for (const { pelvis, neck } of frames) expect(pelvis[1] - neck[1]).toBeLessThan(0.35);
    expect(frames[59]!.neck[1]).toBeLessThan(0.35);
  }
});

test("no limb stretches or comes loose", () => {
  for (const fall of FALLS) {
    const frames = fallOff({ fall });
    for (const [a, b] of [["pelvis", "waist"], ["waist", "neck"],["shoulder_left", "elbow_left"], ["elbow_right", "hand_right"], ["hip_left", "knee_left"], ["knee_right", "foot_right"]] as const) {
      const length = gap(SEATED[a], SEATED[b]);
      for (const frame of frames) expect(Math.abs(gap(frame[a], frame[b]) - length), `${a} to ${b} after ${fall}`).toBeLessThan(length * 0.08);
    }
  }
});

test("the back bends in a fall, but not further than a back can", () => {
  const straight = gap(SEATED.pelvis, SEATED.neck);
  for (const fall of FALLS) {
    const tightest = Math.min(...fallOff({ fall }).map(({ pelvis, neck }) => gap(pelvis, neck) / straight));
    expect(tightest, `${fall}`).toBeLessThan(0.985);
    expect(tightest, `${fall}`).toBeGreaterThan(0.82);
  }
});

test("arms and legs move on their own instead of with the body as one plank", () => {
  const spans = fallOff({ fall: "highside" }).map((frame) => gap(frame.hand_left, frame.foot_right));
  expect(Math.max(...spans) - Math.min(...spans)).toBeGreaterThan(0.3);
});

test("the barrier stops the body", () => {
  for (const side of [-1, 1]) {
    for (const frame of fallOff({ fall: "barrier", d: side * 4.2, sideways: side * 6, lean: side * 0.2 })) {
      for (const name of BODY_POINTS) expect(Math.abs(frame[name][0])).toBeLessThan(BARRIER_OFFSET + 0.35);
    }
  }
});

test("the frame rate does not change the fall", () => {
  const [smooth, slow] = [fallOff({}, 60).at(-1)!, fallOff({}, 20).at(-1)!];
  expect(gap(smooth.pelvis, slow.pelvis)).toBeLessThan(0.01);
});

/** The furthest any part of the body is inside a box, counted from its middle and not its skin. */
function deepestInside(frame: Record<BodyPoint, Vector>, { s, d, length, width }: Solid): number {
  return Math.max(...BODY_POINTS.map((name) => {
    const [x, , z] = frame[name];
    return Math.min(length / 2 - Math.abs(-z - s), width / 2 - Math.abs(x - d));
  }));
}

const BIKE_NOSE = 0.95;
const SOLIDS = [
  { name: "motorbike", length: 1.95, width: 0.64 }, { name: "angkot", length: 4.1, width: 1.52 }, { name: "bus", length: 11, width: 2.4 },
].flatMap((size) => [-14, -7, 0, 5].map((speed) => ({ ...size, speed })));

test.each(SOLIDS)("no part of the body goes into a $name at $speed m/s", ({ length, width, speed }) => {
  for (const lean of [-0.5, 0.05, 0.5]) for (const d of [-0.5, 0, 0.6]) for (const fps of [60, 20]) {
    const solid: Solid = { s: 100 + BIKE_NOSE + length / 2, d: 0, length, width, speed };
    const frames = fallOff({ fall: "barrier", lean, d, speed: Math.max(speed, 0) + 6, seconds: 3, solid }, fps);
    frames.forEach((frame, index) => {
      const label = `lean ${lean}, ${d} m aside, frame ${index} at ${fps}`;
      expect(deepestInside(frame, { ...solid, s: solid.s + (speed * (index + 1)) / fps }), label).toBeLessThan(0.08);
      expect(frame.pelvis[1], label).toBeLessThan(1.6);
    });
  }
});

test("a solid out of reach changes nothing about the fall", () => {
  const far: Solid = { s: 160, d: 0, length: 6, width: 2, speed: 0 };
  expect(fallOff({ solid: far })).toEqual(fallOff({}));
});

test("a body that starts leaning into the side of a truck is eased out, not shot out", () => {
  const solid: Solid = { s: 100, d: 1.3, length: 6, width: 1.96, speed: 0 };
  const frames = fallOff({ fall: "barrier", lean: 0.5, speed: 3, seconds: 2, solid });
  expect(deepestInside(frames[0]!, solid)).toBeGreaterThan(0.2);
  for (const frame of frames.slice(10)) expect(deepestInside(frame, solid)).toBeLessThan(0.05);
  expect(Math.min(...frames.map(({ pelvis }) => pelvis[0]))).toBeGreaterThan(-2);
});
