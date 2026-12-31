import { expect, test } from "vitest";
import { BIKES, ROUTES } from "../../content/catalog";
import { createRoad } from "../road/road";
import type { Patch } from "../road/route";
import { autopilotInput } from "./autopilot";
import { startingState, step, type RideInput, type RideState } from "./bike";
import { Knocks } from "./knocks";
import { telemetryOf } from "./telemetry";

const { route } = createRoad(ROUTES.get("bukit-kopi"));
const STONES: Patch = { s: 200, d: 0, length: 12, width: 6 };
const plain = { ...route, segments: [[600, 0]] as const, slope: { average: 0, waves: [] }, speedBumps: [], potholes: [] };
const DRY = { start: 598, end: 599 };
const WET = { start: 20, end: 580 };
const dry = createRoad({ ...plain, gravel: [], wetZone: DRY });
const loose = createRoad({ ...plain, gravel: [STONES], wetZone: DRY });
const wet = createRoad({ ...plain, gravel: [], wetZone: WET });
const coast: RideInput = { throttle: 0.2, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
const { tuning } = BIKES.get("matic");

function rideFrom(from: RideState, to: number, input: Partial<RideInput>, road = dry): RideState[] {
  const states = [from];
  while (states.at(-1)!.s < to && states.length < 3000) states.push(step(states.at(-1)!, { ...coast, ...input }, road, tuning));
  return states;
}
const most = (states: RideState[], read: (state: RideState) => number) => Math.max(...states.map(read));
const at = (s: number, d: number, kmh: number, change: Partial<RideState> = {}): RideState => ({ ...startingState(s, d), speed: kmh / 3.6, ...change });

test("gravel is felt in the springs and costs some speed, and tarmac does neither", () => {
  const across = (road: typeof dry) => rideFrom(at(190, 0, 40), 210, {}, road);
  expect(most(across(dry), ({ frontPush }) => Math.abs(frontPush))).toBe(0);
  expect(most(across(loose), ({ frontPush }) => Math.abs(frontPush))).toBeGreaterThan(0.5);
  expect(across(loose).at(-1)!.speed).toBeLessThan(across(dry).at(-1)!.speed - 0.2);
  expect(most(across(loose), ({ frontJolt }) => frontJolt)).toBeLessThan(0.12);
});

test.each(BIKES.all)("gravel rattles under $id at any speed without a knock for every stone", ({ tuning }) => {
  const input = { ...coast, throttle: 0.4 };
  for (let kmh = 20; kmh <= 125; kmh += 5) {
    const knocks = new Knocks();
    let state = at(190, 0, kmh);
    let hardest = 0;
    while (state.s < 215) {
      state = step(state, input, loose, tuning);
      hardest = Math.max(hardest, state.frontJolt, state.rearJolt);
      expect(knocks.read(telemetryOf(state, input, loose, tuning)).filter(({ kind }) => kind === "bump"), `at ${kmh} km/h`).toEqual([]);
    }
    if (kmh >= 60) expect(hardest, `at ${kmh} km/h`).toBeGreaterThan(0.05);
  }
});

test("braking that holds on tarmac slides on gravel", () => {
  const braking = (road: typeof dry) => most(rideFrom(at(194, 0, 40), 205, { frontBrake: 0.7 }, road), ({ frontSlide }) => frontSlide);
  expect(braking(dry)).toBe(0);
  expect(braking(loose)).toBeGreaterThan(0.1);
});

test("gravel takes an easy lean, and slides under a bike that leans as far as it goes", () => {
  expect(most(rideFrom(at(190, 0, 50), 210, {}, loose), ({ frontSlide }) => frontSlide)).toBe(0);
  const leaned = (share: number, road: typeof dry) =>
    most(rideFrom(at(194, 0, 45, { lean: tuning.maxLean * share }), 201, { steer: share }, road), ({ frontSlide }) => frontSlide);
  expect(leaned(0.7, loose)).toBe(0);
  expect(leaned(1, dry)).toBe(0);
  expect(leaned(1, loose)).toBeGreaterThan(0.05);
  expect(leaned(1, loose)).toBeLessThan(0.7);
});

test("braking along a wet line slides where the tarmac beside it holds", () => {
  const slides = (d: number, road: typeof dry) => most(rideFrom(at(105, d, 40), 115, { frontBrake: 0.5 }, road), ({ frontSlide }) => frontSlide);
  expect(slides(3.02, dry)).toBe(0);
  expect(slides(2.6, wet)).toBeLessThan(0.05);
  expect(slides(3.02, wet)).toBeGreaterThan(slides(2.6, wet) + 0.3);
});

test("crossing a wet line while leaned over makes the front twitch without a fall", () => {
  const lean = Math.atan(tuning.tyreGrip * wet.steadyGripAt(100, 0) * 0.97);
  const crossing = rideFrom(at(105, 2.75, 45, { lean, heading: 0.1 }), 112, { steer: 1 }, wet).filter(({ d }) => d < 3.2);
  expect(most(crossing, ({ frontGripUse }) => frontGripUse)).toBeGreaterThan(1.1);
  expect(most(crossing, ({ frontSlide }) => frontSlide)).toBeGreaterThan(0.05);
  expect(most(crossing, ({ frontSlide }) => frontSlide)).toBeLessThan(0.6);
});

test("each wheel has the grip of the road under it", () => {
  const front = step(at(STONES.s - STONES.length / 2 - tuning.wheelbase / 2 + 0.1, 0, 40), { ...coast, frontBrake: 0.3, rearBrake: 0.3 }, loose, tuning);
  const onTarmac = step(at(100, 0, 40), { ...coast, frontBrake: 0.3, rearBrake: 0.3 }, loose, tuning);
  expect(front.frontGripUse).toBeGreaterThan(onTarmac.frontGripUse * 1.4);
  expect(front.rearGripUse).toBeCloseTo(onTarmac.rearGripUse);
});

const REAL_PATCHES = ROUTES.all.flatMap((spec) => BIKES.all.map((bike) => ({ spec, bike })));
test.each(REAL_PATCHES)("$bike.id rides through the middle of all gravel of $spec.id at a touring pace", ({ spec, bike }) => {
  const road = createRoad(spec);
  for (const { s, d, length } of road.route.gravel ?? []) {
    const bend = Math.abs(road.at(s).curvature);
    let state: RideState = { ...startingState(s - length / 2 - 2, d), speed: Math.min(Math.sqrt(3 / Math.max(bend, 1e-3)), 12) };
    for (let count = 0; state.s < s + length / 2 + 15 && count < 2000; count++) {
      state = step(state, autopilotInput(state, road, bike.tuning), road, bike.tuning);
    }
    expect(state.crashes, `at ${s} m`).toBe(0);
  }
});
