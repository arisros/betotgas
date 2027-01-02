import { lightAt, SIGNALS } from "./lights";
import type { Road } from "../road/road";

/** Metres ahead at which a driver sees a light. The bus needs the most to stop. */
const SEEN_FROM = 200;
/** A vehicle this slow is always held, so one that is braking for the line is not let go at the last metre. */
const CRAWL = 6;
/** Metres past the line at which a standing vehicle is still held. */
const OVER_LINE = 0.5;

/**
 * Metres from the front of a vehicle to the line it must stop at, or null where it may drive on.
 * `clock` is seconds since 1 January 1970, which is also what the lamps are drawn from. A driver who would have to
 * brake harder than `hardestBraking` drives on, and must be able to clear the line before the yellow ends.
 */
export function lineToStopAt(
  road: Road, clock: number, direction: 1 | -1, frontS: number, speed: number, hardestBraking: number,
): number | null {
  const light = lightAt(clock);
  if (light === "green") return null;
  for (const { s, stop } of SIGNALS[road.route.id] ?? []) {
    const gap = (s - direction * stop - frontS) * direction;
    if (gap < -OVER_LINE || gap > SEEN_FROM) continue;
    // Too close to stop.
    if (speed > CRAWL && speed * speed > 2 * Math.max(gap, 0) * hardestBraking) continue;
    return Math.max(gap, 0);
  }
  return null;
}
