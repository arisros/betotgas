import type { Vehicle } from "./fleet";

/** Sideways metres per metre forward that a driver steers at most. */
const SLANT = 0.25;
/** One that stands still may creep aside, or it could block an overtaker for good. */
const CREEP = 0.5;
/** Metres per second squared at which a sideways move starts and ends. */
export const EASE = 2.5;

/** Where a vehicle is after one step towards `line`, easing in and out. It does not move the vehicle. */
export function glide(
  { d, speed, sideSpeed }: Vehicle, line: number, seconds: number, fastest: number, ease = EASE,
): { d: number; sideSpeed: number } {
  const left = line - d;
  const most = Math.min(fastest, Math.max(speed * SLANT, CREEP), Math.sqrt(ease * Math.abs(left)));
  const change = Math.sign(left) * most - sideSpeed;
  const next = sideSpeed + Math.sign(change) * Math.min(Math.abs(change), ease * seconds);
  const step = next * seconds;
  const arrives = Math.abs(left) < 0.001 || (Math.sign(step) === Math.sign(left) && Math.abs(step) >= Math.abs(left));
  return arrives ? { d: line, sideSpeed: 0 } : { d: d + step, sideSpeed: next };
}
