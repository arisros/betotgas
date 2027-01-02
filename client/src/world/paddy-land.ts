import type { Road } from "../sim/road/road";
import { isAtJunction, isInTown } from "./town-stretch";

/** Metres from the centre line where the terraces begin and end. */
export const PADDY_NEAR = 6.4;
export const PADDY_FAR = 22;

const STEP = 2;
const SHORTEST = 14;
const STOP_CLEARANCE = 8;
const BUILDING_CLEARANCE = 4;

export interface Paddy {
  side: -1 | 1;
  from: number;
  to: number;
}

function isOpen(road: Road, s: number, side: -1 | 1): boolean {
  if (road.cliffShareAt(s, side) > 0.5 && road.flatShareAt(s, side) < 0.5) return false;
  if (isInTown(road, s) || isAtJunction(road, s, side, 3)) return false;
  if (road.pads.some((pad) => pad.side === side && Math.abs(pad.s - s) < STOP_CLEARANCE)) return false;
  return !road.route.buildings?.some(
    (building) => Math.sign(building.d) === side && Math.abs(building.s - s) < building.radius + BUILDING_CLEARANCE,
  );
}

const cache = new WeakMap<Road, Paddy[]>();

/** The terraces of a route, cut open where something else stands. */
export function paddiesOf(road: Road): Paddy[] {
  const known = cache.get(road);
  if (known) return known;
  const found: Paddy[] = [];
  for (const { start, end, side } of road.route.paddies ?? []) {
    let from: number | null = null;
    for (let s = start; s <= end + STEP; s += STEP) {
      const isField = s <= end && isOpen(road, s, side);
      if (isField) from ??= s;
      else if (from !== null) {
        if (s - STEP - from >= SHORTEST) found.push({ side, from, to: s - STEP });
        from = null;
      }
    }
  }
  cache.set(road, found);
  return found;
}

export const isInPaddy = (road: Road, s: number, side: number, distance: number): boolean =>
  distance > PADDY_NEAR - 0.2 &&
  distance < PADDY_FAR + 1 &&
  paddiesOf(road).some((paddy) => paddy.side === side && s > paddy.from && s < paddy.to);
