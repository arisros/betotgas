import type { RideState } from "../sim/ride/bike";

const DRAWN = ["s", "d", "heading", "lean", "wheelie", "frontHeight", "rearHeight"] as const;
/** Further than any step rides, so the bike was put somewhere else. */
const JUMP_DISTANCE = 2;

/**
 * The ride to draw when a frame falls between two physics steps, `share` of the way to the last one. A frame holds
 * three steps or five as easily as four, and without this the bike would seem to speed up and slow down.
 */
export function betweenSteps(before: RideState, last: RideState, share: number): RideState {
  if (Math.abs(last.s - before.s) > JUMP_DISTANCE) return last;
  const drawn = { ...last };
  for (const name of DRAWN) drawn[name] = before[name] + (last[name] - before[name]) * share;
  return drawn;
}
