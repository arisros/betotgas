const THROTTLE_OPEN_PER_SECOND = 4;
const LEVER_PRESS_PER_SECOND = 2;
const LEVER_RELEASE_PER_SECOND = 6;

const approach = (value: number, target: number, change: number) =>
  value < target ? Math.min(value + change, target) : Math.max(value - change, target);

/** The throttle one frame later, on its way to where the thumb wants it. */
export const nextThrottle = (throttle: number, wanted: number, seconds: number) =>
  approach(throttle, wanted, (wanted > throttle ? THROTTLE_OPEN_PER_SECOND : LEVER_RELEASE_PER_SECOND) * seconds);

/** A brake lever one frame later. */
export const nextLever = (lever: number, isHeld: boolean, seconds: number) =>
  approach(lever, isHeld ? 1 : 0, (isHeld ? LEVER_PRESS_PER_SECOND : LEVER_RELEASE_PER_SECOND) * seconds);
