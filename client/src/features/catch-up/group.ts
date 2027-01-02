/** A rider of the room, in metres along the route and metres per second. */
export interface Fellow {
  along: number;
  speed: number;
}

/** Riders with no wider gap between them than this ride together. */
const TOGETHER = 150;
/** Metres behind the group from which a rider is offered a lift, and under which the offer goes away. */
const LEFT_BEHIND = { from: 300, until: 200 };
/** Metres to the last rider of the group, and the seconds they are ahead. */
const GAP = { metres: 12, seconds: 1.2 };
/** Slower than this a bike would stand in the way of the traffic. */
const SLOWEST = 5;

/** The last rider of the largest group, and of the one furthest ahead when two are as large. Null when `rider` is in it. */
export function rearOf(fellows: readonly Fellow[], rider: Fellow): Fellow | null {
  const order = [...fellows, rider].sort((a, b) => b.along - a.along);
  const groups: Fellow[][] = [];
  for (const fellow of order) {
    const group = groups.at(-1);
    if (group && group.at(-1)!.along - fellow.along <= TOGETHER) group.push(fellow);
    else groups.push([fellow]);
  }
  const largest = groups.reduce((most, group) => (group.length > most.length ? group : most));
  return largest.includes(rider) ? null : largest.at(-1)!;
}

export const isLeftBehind = (along: number, rear: Fellow | null, wasLeftBehind: boolean): boolean =>
  rear !== null && rear.along - along > (wasLeftBehind ? LEFT_BEHIND.until : LEFT_BEHIND.from);

/** Where and how fast a rider joins behind the group, no faster than their own bike goes. Those who join in the same moment get a different `turn`. */
export function joinBehind({ along, speed }: Fellow, turn: number, fastest: number): Fellow {
  const pace = Math.min(Math.max(speed, SLOWEST), fastest);
  return { along: along - GAP.metres * (1 + turn) - GAP.seconds * pace, speed: pace };
}
