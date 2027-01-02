const REACH = 300;

/** Where a friend stands on the convoy line, from 0 far behind to 1 far ahead. The rider is in the middle. */
export function convoyPlace(ownS: number, friendS: number): number {
  const gap = (friendS - ownS) / REACH;
  return (Math.min(Math.max(gap, -1), 1) + 1) / 2;
}
