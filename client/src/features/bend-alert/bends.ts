import { brakePower } from "../../sim/ride/brakes";
import type { RideState } from "../../sim/ride/bike";
import type { BikeTuning } from "../../sim/ride/tuning";
import { LANE_CENTER, type Road } from "../../sim/road/road";

/** Curvature from which a stretch of road counts as a bend, a radius of about 80 m. */
const BEND = 0.0125;
/** Radians the road turns. Less than the first is not worth a sign. */
const SMALLEST_TURN = 0.5;
const SHARP_TURN = 1.05;
const HAIRPIN_TURN = 2;
const GRAVITY = 9.81;
/** Share of the highest speed the bike can hold, so the alert means it. */
const SPEED_SHARE = 0.9;
/** An alert that is on ends a little lower, or it would flicker while the rider brakes. */
const RELIEF_SHARE = 0.84;
/** Share of the grip to turn with. The rest is for the brakes and the throttle. */
const GRIP_SHARE = 0.8;
/** Share of the hardest braking that a rider dares to use. */
const BRAKE_SHARE = 0.5;
const REACTION_SECONDS = 0.6;
const NOTICE_SECONDS = 3;
const SHORTEST_NOTICE = 25;
const LOOK_STEP = 3;
/** Walking pace needs no sign. */
const SLOWEST_SPEED = 3;

export type BendShape = "slight" | "sharp" | "hairpin";

export interface Bend {
  start: number;
  /** Where it is tightest. */
  peak: number;
  end: number;
  radius: number;
  side: "left" | "right";
  /** Radians the road turns from start to end. */
  turn: number;
}

export interface BendAhead {
  shape: BendShape;
  side: Bend["side"];
  /** Only when this bike, on this road and with these brakes, has to slow down now. */
  isTooFast: boolean;
}

/** What one bike can do on one road, worked out once because the sign is drawn every frame. */
export interface BendPlan {
  road: Road;
  tuning: BikeTuning;
  bends: readonly Bend[];
  /** `limitAt` for every metre of the route. */
  limits: Float64Array;
  /** The same for every metre of the fork, empty without one. */
  forkLimits: Float64Array;
}

type Riding = Pick<RideState, "s" | "d" | "speed" | "frontHeat" | "rearHeat">;

/** The numbers a fork gives its places, from where it leaves the road to where it is back. */
function forkStretch({ route, forkPlace }: Road): { from: number; to: number } {
  const { fork } = route;
  return fork ? { from: forkPlace(fork.at), to: forkPlace(fork.rejoin) } : { from: 0, to: 0 };
}

function bendsBetween(road: Road, from: number, to: number): Bend[] {
  const bends: Bend[] = [];
  let current = null as Bend | null;
  for (let s = from; s < to; s++) {
    const { curvature } = road.at(s);
    const tightness = Math.abs(curvature);
    if (tightness < BEND) {
      current = null;
      continue;
    }
    const side = curvature > 0 ? "right" : "left";
    if (current?.side !== side) bends.push((current = { start: s, peak: s, end: s, radius: 1 / tightness, side, turn: 0 }));
    if (1 / tightness < current.radius) Object.assign(current, { peak: s, radius: 1 / tightness });
    current.end = s;
    current.turn += tightness;
  }
  return bends;
}

/** The bends of the road and, after them, those of its fork. */
export function bendsOn(road: Road): Bend[] {
  const fork = forkStretch(road);
  return [...bendsBetween(road, 0, road.length), ...bendsBetween(road, fork.from, fork.to)];
}

export const shapeOf = ({ turn }: Bend): BendShape => (turn >= HAIRPIN_TURN ? "hairpin" : turn >= SHARP_TURN ? "sharp" : "slight");

/** Metres per second this bike can hold at this place on the road. */
export function limitAt(s: number, road: Road, { tyreGrip, maxLean, bendAssist }: BikeTuning): number {
  const cornering = Math.min(Math.tan(maxLean), GRIP_SHARE * tyreGrip * road.steadyGripAt(s, LANE_CENTER));
  return Math.sqrt((cornering * GRAVITY) / (Math.max(Math.abs(road.at(s).curvature), 1e-4) * (1 - bendAssist)));
}

export function planBends(road: Road, tuning: BikeTuning, bends: readonly Bend[] = bendsOn(road)): BendPlan {
  const { from, to } = forkStretch(road);
  const limitsFrom = (first: number, metres: number) =>
    Float64Array.from({ length: Math.ceil(metres) }, (_, index) => limitAt(first + index, road, tuning));
  return { road, tuning, bends, limits: limitsFrom(0, road.length), forkLimits: limitsFrom(from, to - from) };
}

function limitOn(place: number, { road, limits, forkLimits }: BendPlan): number {
  const limit = road.isOnFork(place) ? forkLimits[Math.round(place - forkStretch(road).from)] : limits[Math.round(road.progress(place))];
  return limit ?? Infinity;
}

function braking({ s, frontHeat, rearHeat }: Riding, { road, tuning }: BendPlan): number {
  const brakes = tuning.frontBrake * brakePower(frontHeat) + tuning.rearBrake * 0.5 * brakePower(rearHeat);
  const grip = tuning.tyreGrip * road.steadyGripAt(s, LANE_CENTER) * GRAVITY;
  return Math.max(BRAKE_SHARE * Math.min(brakes, grip) + road.at(s).grade * GRAVITY, 1);
}

/** The first place ahead that the rider reaches too fast, even if they brake now. */
function placeToBrakeFor(plan: BendPlan, ride: Riding, reach: number, share: number): number | null {
  const { s, d, speed } = ride;
  const slowing = braking(ride, plan);
  for (let ahead = 0; ahead <= reach; ahead += LOOK_STEP) {
    const place = plan.road.advance(s, ahead, d);
    const limit = limitOn(place, plan);
    const brakingMetres = Math.max(ahead - speed * REACTION_SECONDS, 0);
    if (speed ** 2 > (share * limit) ** 2 + 2 * slowing * brakingMetres) return place;
  }
  return null;
}

/** A curve can be too fast for this bike and still too gentle to be on the list of bends. */
function curveAt(place: number, { road, bends }: BendPlan): Pick<BendAhead, "shape" | "side"> {
  const bend = bends.find(({ start, end }) => start <= place + LOOK_STEP && end >= place - LOOK_STEP);
  if (bend) return { shape: shapeOf(bend), side: bend.side };
  return { shape: "slight", side: road.at(place).curvature > 0 ? "right" : "left" };
}

/** The next bend worth a sign within reach, on the way this rider is going, also past a mouth of the fork. */
function nextBend({ road, bends }: BendPlan, { s, d }: Riding, reach: number): Bend | undefined {
  const isWorth = ({ turn }: Bend) => turn >= SMALLEST_TURN;
  const there = road.advance(s, reach, d);
  const { fork } = road.route;
  if (!fork || road.isOnFork(there) === road.isOnFork(s)) {
    return bends.find((bend) => isWorth(bend) && bend.peak >= s && bend.start - s <= reach);
  }
  const isLeaving = road.isOnFork(there);
  const mouth = isLeaving ? fork.at : road.forkPlace(fork.rejoin);
  const other = isLeaving ? road.forkPlace(fork.at) : fork.rejoin;
  return (
    bends.find((bend) => isWorth(bend) && bend.peak >= s && bend.peak < mouth) ??
    bends.find((bend) => isWorth(bend) && bend.peak >= other && bend.start <= there)
  );
}

/** The bend to show. One that needs braking now goes before one that is only next. */
export function bendAhead(plan: BendPlan, ride: Riding, isAlertOn = false): BendAhead | null {
  const { speed } = ride;
  if (speed < SLOWEST_SPEED) return null;
  const reach = Math.max(speed * NOTICE_SECONDS, SHORTEST_NOTICE);
  const place = placeToBrakeFor(plan, ride, reach, isAlertOn ? RELIEF_SHARE : SPEED_SHARE);
  if (place !== null) return { ...curveAt(place, plan), isTooFast: true };
  const next = nextBend(plan, ride, reach);
  return next ? { shape: shapeOf(next), side: next.side, isTooFast: false } : null;
}
