/*
 * Where the traffic lights of each route stand, and what they show. The time comes from the clock of the device, so
 * the same moment gives the same light to every rider and to whatever else reads it.
 */

export type Light = "green" | "yellow" | "red";

export interface Signal {
  /** Metres along the route of the middle of the junction or crossing, from OpenStreetMap. */
  s: number;
  /** Metres before and after the middle where the stop lines are. */
  stop: number;
}

export const SIGNALS: Readonly<Record<string, readonly Signal[]>> = {
  // Jalan Indragiri and Jalan Hasanuddin, Jalan Jendral Ahmad Yani, and the crossing before the Alun-Alun.
  batu: [{ s: 5519, stop: 8.8 }, { s: 7072, stop: 8.8 }, { s: 8152, stop: 2.8 }],
};

/** Seconds of each light, in the order in which they show. */
const PHASES: readonly (readonly [Light, number])[] = [["green", 12], ["yellow", 3], ["red", 15]];
export const SIGNAL_CYCLE = PHASES.reduce((sum, [, seconds]) => sum + seconds, 0);

/** What the lights along the road show `seconds` after 1 January 1970. */
export function lightAt(seconds: number): Light {
  let left = seconds % SIGNAL_CYCLE;
  for (const [light, length] of PHASES) {
    if (left < length) return light;
    left -= length;
  }
  return "red";
}
