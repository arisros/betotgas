import { GRAVITY } from "./crash";

/** What the brakes of one wheel can take. Heat is 0 when cold and 1 when it cannot get hotter. */
interface WheelBrake {
  /** Joules per kilogram of bike and rider that heat it from 0 to 1. */
  heatCapacity: number;
  /** Share of the sideways grip that is gone while the wheel is locked. */
  sidewaysLoss: number;
  /** Lock per second that the engine and the road turn back at least. Nothing drives a front wheel. */
  freesPerSecond: number;
  /** Share of the grip the rider's fingers let a leaned tyre use on a wet road. Infinity leaves the lever to the rider. */
  wetUse: number;
}

export const FRONT_WHEEL: WheelBrake = { heatCapacity: 900, sidewaysLoss: 0.85, freesPerSecond: 0, wetUse: 1.3 };
export const REAR_WHEEL: WheelBrake = { heatCapacity: 430, sidewaysLoss: 0.3, freesPerSecond: 5, wetUse: Infinity };

/** Heat up to which the brakes lose nothing, and the share of their power that is gone at full heat. */
export const FADE_START = 0.5;
const DEEPEST_FADE = 0.45;
/** Share of the heat lost each second, and how much more the wind takes at speed. */
const COOLING = { still: 0.01, windy: 0.015 };
const WINDY_SPEED = 14;
/** Lock per second for each whole share of grip asked beyond the slip below, or left over to turn the wheel again. */
const LOCKS_PER_SECOND = 8;
/** Share of the grip a brake can ask too much while the tyre only slips and the wheel still turns. */
const SLIP_BEFORE_LOCK = 0.25;
/** Share of the braking force a locked tyre loses, because rubber that slides grips less. */
export const LOCKED_BRAKE_LOSS = 0.2;
/** Share of the grip a brake can use at most. The wheel is locked by then, and a harder pull changes nothing. */
export const HARDEST_BRAKE_USE = 1.2;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The same share on a dry road, below the one at which a tyre slides. */
const DRY_USE = 0.94;
/** Grip of the road alone from which it counts as dry. */
export const DRY_ROAD = 0.9;
/** Radians of lean from which a rider feels for the grip, and from which they only ask what is left of it. */
const FEELS_GRIP = { from: 0.08, fully: 0.25 };

/** What one tyre has to give while the bike leans. `roadGrip` is that of the road alone. */
interface LeanedTyre { load: number; grip: number; cornering: number; lean: number; demandCost: number; roadGrip: number; lock: number }

/** In a bend the fingers squeeze only as hard as the tyre can take besides the cornering, and let go of a wheel that locks. An upright bike gets all of it. */
export function easedInBend(force: number, { load, grip, cornering, lean, demandCost, roadGrip, lock }: LeanedTyre, { wetUse }: WheelBrake): number {
  const use = roadGrip >= DRY_ROAD ? DRY_USE : wetUse;
  if (use === Infinity) return force;
  const sideways = cornering / GRAVITY / grip;
  const held = (Math.sqrt(Math.max(use ** 2 - sideways ** 2, 0)) * load * grip * (1 - lock)) / demandCost;
  const feeling = clamp((Math.abs(lean) - FEELS_GRIP.from) / (FEELS_GRIP.fully - FEELS_GRIP.from), 0, 1);
  return held >= force ? force : force + (held - force) * feeling;
}

/** Share of its force a brake still has. Even the hottest one keeps enough to stop the bike. */
export function brakePower(heat: number): number {
  const fade = clamp((heat - FADE_START) / (1 - FADE_START), 0, 1);
  return 1 - DEEPEST_FADE * fade * fade * (3 - 2 * fade);
}

/** `force` is in metres per second squared. A locked wheel rubs on the road instead of in its brake. */
export function nextHeat(heat: number, force: number, lock: number, speed: number, wheel: WheelBrake, seconds: number, heatRoom = 1): number {
  const warming = (force * Math.max(speed, 0) * (1 - lock)) / (wheel.heatCapacity * heatRoom);
  const cooling = heat * (COOLING.still + COOLING.windy * clamp(speed / WINDY_SPEED, 0, 1));
  return clamp(heat + (warming - cooling) * seconds, 0, 1);
}

/** 0 while the wheel turns with the road and 1 when it stands still. `spare` is the share of the grip the brake leaves, below zero when it asks too much. */
export function nextLock(lock: number, spare: number, wheel: WheelBrake, seconds: number): number {
  const freeing = spare < 0
    ? Math.min(spare + SLIP_BEFORE_LOCK, 0) * LOCKS_PER_SECOND
    : Math.max(spare * LOCKS_PER_SECOND, wheel.freesPerSecond);
  return clamp(lock - freeing * seconds, 0, 1);
}
