import { BARRIER_OFFSET, type Road, type Surface } from "../road/road";
import type { RideState } from "./bike";

export const GRAVITY = 9.81;

/** What put the bike on the ground. */
export type Fall = "front" | "rear" | "highside" | "flip" | "barrier";

/** Share of its weight that holds a bike on its side back. Dry, wet and dirt are from Peck et al. 2014, "Sliding Motorcycle Friction". */
const SLIDE_FRICTION: Record<Surface, number> = { dry: 0.45, wet: 0.41, gravel: 0.55, verge: 0.72 };
/** Long enough to slide to rest from 60 km/h. */
const LONGEST_CRASH_SECONDS = 4.5;
const LYING_STILL_SECONDS = 0.8;

const BARRIER_BOUNCE = 0.2;
const BARRIER_FRICTION = 0.5;
const BARRIER_SPIN = 0.35;

const LYING_LEAN = 1.35;
/** Metres from the wheels to the bars, less the gap between the wheels and the rail. */
const LYING_REACH = 0.75;
/** Gravity over the height of the centre of mass, which is how fast an unheld bike topples. */
const TOPPLE = 16;
const SMALLEST_TOPPLE_LEAN = 0.15;
const HIGHSIDE_LEAN_RATE = 9;

/** Radians per second towards the side the bike leans to. Losing the rear swings the tail out. */
const SPIN_RATE: Record<Fall, number> = { front: -0.8, rear: 2.6, highside: -1.6, flip: 0.4, barrier: 0 };
const SPIN_FADE = 1.1;

const approach = (value: number, target: number, change: number) =>
  value < target ? Math.min(value + change, target) : Math.max(value - change, target);

export function fallDown(state: RideState, fall: Fall): RideState {
  const side = state.lean < 0 ? -1 : 1;
  return {
    ...state,
    acceleration: 0, engineSpeed: 0, gear: 0, shift: 0, clutch: 0, frontSlide: 0, rearSlide: 0,
    unsteadiness: 0, swayPhase: 0, frontGripUse: 0, rearGripUse: 0,
    leanRate: fall === "highside" ? -side * HIGHSIDE_LEAN_RATE : state.leanRate,
    fall, spin: 0, spinRate: side * SPIN_RATE[fall], scraping: false,
    crashSecondsLeft: LONGEST_CRASH_SECONDS, crashes: state.crashes + 1,
  };
}

/** Speed and heading after the barrier on that side. The harder the hit is pressed in, the more speed the rail rubs off. */
export function rebound(speed: number, heading: number, side: number): { speed: number; heading: number; into: number } {
  const into = speed * Math.sin(heading) * side;
  if (into <= 0) return { speed, heading, into: 0 };
  const along = approach(speed * Math.cos(heading), 0, BARRIER_FRICTION * (1 + BARRIER_BOUNCE) * into);
  const away = BARRIER_BOUNCE * into;
  return { speed: Math.hypot(along, away), heading: Math.atan2(-side * away, along), into };
}

export function bounceOffBarrier(state: RideState, offset = BARRIER_OFFSET): RideState {
  const side = Math.sign(state.d);
  const { speed, heading, into } = rebound(state.speed, state.heading, side);
  return { ...state, d: side * offset, speed, heading, spinRate: state.spinRate + side * into * BARRIER_SPIN };
}

/** A bike that lies towards the rail takes up road that an upright one does not. */
const lyingBarrierOffset = ({ lean, s, d }: RideState, road: Road) =>
  road.edgeAt(s, Math.sign(d)) - Math.max(Math.sin(lean) * Math.sign(d), 0) * LYING_REACH;

function topple(state: RideState, seconds: number): { lean: number; leanRate: number } {
  const side = state.lean < 0 ? -1 : 1;
  const pull = Math.max(Math.sin(Math.abs(state.lean)), SMALLEST_TOPPLE_LEAN);
  const leanRate = state.leanRate + side * TOPPLE * pull * seconds;
  const lean = state.lean + leanRate * seconds;
  return Math.abs(lean) < LYING_LEAN ? { lean, leanRate } : { lean: Math.sign(lean) * LYING_LEAN, leanRate: 0 };
}

/** One step of a bike on the ground. Its heading is the way it slides, and `spin` is how far it has turned from that. */
export function slideDown(state: RideState, road: Road, seconds: number): RideState {
  const { grade, curvature } = road.at(state.s);
  const friction = SLIDE_FRICTION[road.surfaceAt(state.s, state.d)];
  const slowing = GRAVITY * (friction + grade * Math.cos(state.heading));
  const speed = Math.max(0, state.speed - slowing * seconds);
  const progress = (speed * Math.cos(state.heading)) / Math.max(1 - state.d * curvature, 0.2);
  const isStill = speed === 0;
  const next: RideState = {
    ...state,
    ...topple(state, seconds),
    speed,
    s: Math.max(road.advance(state.s, progress * seconds, state.d), 0),
    d: state.d + speed * Math.sin(state.heading) * seconds,
    heading: state.heading - curvature * progress * seconds,
    spin: isStill ? state.spin : state.spin + state.spinRate * seconds,
    spinRate: isStill ? 0 : approach(state.spinRate, 0, SPIN_FADE * seconds),
    wheelie: Math.max(0, state.wheelie - 3 * seconds),
    crashSecondsLeft: Math.min(state.crashSecondsLeft, isStill ? LYING_STILL_SECONDS : Infinity) - seconds,
  };
  const offset = lyingBarrierOffset(next, road);
  return Math.abs(next.d) > offset ? bounceOffBarrier(next, offset) : next;
}
