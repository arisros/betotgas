import type { Pad, Road } from "../sim/road/road";
import { isAtJunction, isInTown } from "./town-stretch";

/** Metres from the centre line where the terraces begin and end. */
export const PADDY_NEAR = 6.4;
export const PADDY_FAR = 22;

const STEP = 2;
const SHORTEST = 14;
const STOP_CLEARANCE = 8;
const BUILDING_CLEARANCE = 4;
const BEHIND_LOT = 0.6;

const isPadOfView = (road: Road, { s, side }: Pad) =>
  road.lots.some((lot) => lot.kind === "view" && lot.side === side && s >= lot.start && s <= lot.end);

export interface Paddy {
  /** Metres from the centre line to its first level, which is farther out behind a lot. */
  near: number;
  side: -1 | 1;
  from: number;
  to: number;
}

/** Where the terraces begin here, or null where there is no room for them. */
function nearAt(road: Road, s: number, side: -1 | 1): number | null {
  if (road.cliffShareAt(s, side) > 0.5 && road.flatShareAt(s, side) < 0.5) return null;
  if (isInTown(road, s) || isAtJunction(road, s, side, 3)) return null;
  // At a view the rice is what riders came to see, so it goes on behind the lot.
  const view = road.lots.find((lot) => lot.kind === "view" && lot.side === side && s > lot.start - STEP && s < lot.end + STEP);
  if (view) return view.back + BEHIND_LOT;
  if (road.pads.some((pad) => pad.side === side && Math.abs(pad.s - s) < STOP_CLEARANCE && !isPadOfView(road, pad))) return null;
  const isBuilt = road.route.buildings?.some(
    (building) => Math.sign(building.d) === side && Math.abs(building.s - s) < building.radius + BUILDING_CLEARANCE,
  );
  return isBuilt ? null : PADDY_NEAR;
}

const cache = new WeakMap<Road, Paddy[]>();

/** The terraces of a route, cut open where something else stands. */
export function paddiesOf(road: Road): Paddy[] {
  const known = cache.get(road);
  if (known) return known;
  const found: Paddy[] = [];
  for (const { start, end, side } of road.route.paddies ?? []) {
    let from = start;
    let near: number | null = null;
    for (let s = start; s <= end + STEP; s += STEP) {
      const next = s <= end ? nearAt(road, s, side) : null;
      if (next === near) continue;
      if (near !== null && s - STEP - from >= SHORTEST) found.push({ side, near, from, to: s - STEP });
      [from, near] = [s, next];
    }
  }
  cache.set(road, found);
  return found;
}

export const isInPaddy = (road: Road, s: number, side: number, distance: number): boolean =>
  distance > PADDY_NEAR - 0.2 &&
  distance < PADDY_FAR + 1 &&
  paddiesOf(road).some((paddy) => paddy.side === side && distance > paddy.near - 0.2 && s > paddy.from && s < paddy.to);
