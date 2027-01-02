const THROTTLE_OPEN_PER_SECOND = 8;
/** A lever bites at once, then builds more slowly, so that a tap still brakes less than a hold. */
const LEVER_BITE = { upTo: 0.4, perSecond: 8 };
const LEVER_PRESS_PER_SECOND = 3;
const LEVER_RELEASE_PER_SECOND = 6;

const approach = (value: number, target: number, change: number) =>
  value < target ? Math.min(value + change, target) : Math.max(value - change, target);

/** The throttle one frame later, on its way to where the thumb wants it. */
export const nextThrottle = (throttle: number, wanted: number, seconds: number) =>
  approach(throttle, wanted, (wanted > throttle ? THROTTLE_OPEN_PER_SECOND : LEVER_RELEASE_PER_SECOND) * seconds);

/** A brake lever one frame later. */
export function nextLever(lever: number, isHeld: boolean, seconds: number): number {
  if (!isHeld) return approach(lever, 0, LEVER_RELEASE_PER_SECOND * seconds);
  if (lever >= LEVER_BITE.upTo) return approach(lever, 1, LEVER_PRESS_PER_SECOND * seconds);
  return approach(lever, LEVER_BITE.upTo, LEVER_BITE.perSecond * seconds);
}
