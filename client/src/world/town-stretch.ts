import type { Road } from "../sim/road/road";
import type { Stretch } from "../sim/road/route";
import { SIGNALS } from "../sim/traffic/lights";

/** Where a route runs through a town, in metres. The square lies on the left between the metres of its sides. */
export interface Town extends Stretch {
  square?: readonly Stretch[];
  /** Metre from which shops line the road. Before it the town is only houses with their gardens. */
  dense?: number;
}

// Kept here and not in the route, so the contract of a route does not change.
const TOWNS: Readonly<Record<string, Town>> = {
  // Kota Batu. The road stays in the hills long after the gate at the city limit: houses begin at 4650, shops at 6420.
  batu: { start: 4650, dense: 6420, end: Infinity, square: [{ start: 8056, end: 8180 }, { start: 8194, end: 8272 }, { start: 8292, end: 8410 }] },
};

export const townOf = (road: Road): Town | null => TOWNS[road.route.id] ?? null;

export const isInTown = (road: Road, s: number): boolean => {
  const town = townOf(road);
  return town !== null && s >= town.start && s <= town.end;
};

export interface Junction {
  s: number;
  /** The sides a street leaves on. A side of 1 is right. */
  sides: readonly (-1 | 1)[];
  /** Metres from the middle of the side street to its edge. */
  half: number;
  /** Traffic lights, stop lines and zebra crossings. */
  signals?: boolean;
}

const lane = (s: number, ...sides: (-1 | 1)[]): Junction => ({ s, sides, half: 2.2 });
const street = (s: number, ...sides: (-1 | 1)[]): Junction => ({ s, sides, half: 3.5 });

/**
 * Where streets leave the road and where its traffic lights stand, from OpenStreetMap. The turning to Songgoriti at 99
 * is left to the fork of the route.
 */
const JUNCTIONS: Readonly<Record<string, readonly Junction[]>> = {
  batu: [
    lane(430, 1), lane(672, 1), lane(737, -1), street(815, 1), lane(3982, 1), lane(4356, 1), lane(4592, -1),
    lane(4724, -1, 1), lane(4810, 1), lane(4848, -1), lane(4936, -1), lane(5015, 1), lane(5110, -1, 1), lane(5372, -1),
    // Jalan Indragiri and Jalan Hasanuddin.
    { ...street(SIGNALS.batu![0]!.s, -1, 1), signals: true },
    lane(5732, 1), lane(5846, 1), lane(5951, -1), lane(6214, 1), lane(6282, 1), lane(6436, -1), lane(6616, 1),
    lane(6651, -1), lane(6755, -1, 1), lane(6845, 1), lane(6915, 1), lane(6970, -1),
    // Jalan Jendral Ahmad Yani.
    { ...street(SIGNALS.batu![1]!.s, 1), signals: true },
    lane(7210, -1, 1), street(7355, -1), lane(7450, -1, 1), lane(7500, -1, 1), lane(7560, 1), lane(7690, -1),
    lane(7770, 1), lane(7813, -1), lane(7880, -1, 1), lane(7966, -1),
    // The signalled crossing before the Alun-Alun.
    { s: SIGNALS.batu![2]!.s, sides: [], half: 0, signals: true },
  ],
};

export const junctionsOf = (road: Road): readonly Junction[] => JUNCTIONS[road.route.id] ?? [];

/** Whether a side street leaves the road within `margin` metres of this place. */
export const isAtJunction = (road: Road, s: number, side: number, margin = 1): boolean =>
  junctionsOf(road).some((at) => at.sides.includes(side as -1 | 1) && Math.abs(at.s - s) < at.half + margin);

/** Land that something of its own stands on, so the town builds no houses there. */
const CLEAR: Readonly<Record<string, readonly (Stretch & { side: -1 | 1 })[]>> = {
  // The city hall with its front square, the petrol station and the school.
  batu: [{ start: 5765, end: 5870, side: -1 }, { start: 6422, end: 6462, side: -1 }, { start: 6470, end: 6550, side: 1 }],
};

export const isKeptClear = (road: Road, s: number, side: number): boolean =>
  isAtJunction(road, s, side, 4) ||
  (CLEAR[road.route.id]?.some((area) => area.side === side && s >= area.start && s <= area.end) ?? false);

/** Where the land is open to the left, so that a rider looks down over a valley. */
const VALLEY_VIEWS: Readonly<Record<string, readonly Stretch[]>> = {
  // Songgoriti lies below the road between Payung and the way down into Batu.
  batu: [{ start: 1300, end: 3500 }],
};

export const isValleyView = (road: Road, s: number, side: number): boolean =>
  side < 0 && (VALLEY_VIEWS[road.route.id]?.some((view) => s >= view.start && s <= view.end) ?? false);
