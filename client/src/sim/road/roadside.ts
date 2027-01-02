import type { Building, PhotoSpot, RouteSpec, Sight, Stop, Stretch } from "./route";

/** Stops closer than this along the road clear one long piece of land. */
const RUN_SPACING = 12;
const STOPS_IN_PLACE = 3;

/** A stop on its own has a warung. Three or more in a run make a place. */
type Stops = Pick<RouteSpec, "stops">;

function stopRuns({ stops }: Stops): Stop[][] {
  const runs: Stop[][] = [];
  for (const stop of [...stops].sort((a, b) => a.s - b.s || a.side - b.side)) {
    const run = runs.at(-1);
    if (run && stop.s - run.at(-1)!.s <= RUN_SPACING) run.push(stop);
    else runs.push([stop]);
  }
  return runs;
}

const PLACE_KINDS = ["rice", "tea", "village"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** The places of a route, which are rice, tea and a village in turn. */
export function places(route: Stops): { run: Stop[]; kind: PlaceKind }[] {
  return stopRuns(route)
    .filter((run) => run.length >= STOPS_IN_PLACE)
    .map((run, index) => ({ run, kind: PLACE_KINDS[index % PLACE_KINDS.length]! }));
}

export const lonelyStops = (route: Stops): Stop[] => stopRuns(route).filter((run) => run.length < STOPS_IN_PLACE).flat();

/** Metres of open roadside before and after a warung or a house. */
const FRONT_HALF_LENGTH = 6;

/** Where a warung, a stall or a village fronts the road. Rice and tea are fields, so the rail stays along them. */
export function stopFrontages(route: Stops, side: -1 | 1): Stretch[] {
  const runs = [
    ...lonelyStops(route).map((stop) => [stop]),
    ...places(route).filter(({ kind }) => kind === "village").map(({ run }) => run),
  ];
  return runs.flatMap((run) => {
    const along = run.filter((stop) => stop.side === side).map(({ s }) => s);
    if (along.length === 0) return [];
    return [{ start: Math.min(...along) - FRONT_HALF_LENGTH, end: Math.max(...along) + FRONT_HALF_LENGTH }];
  });
}

/** Metres from the centre line to the middle of a warung or stall. */
export const STALL_OFFSET = 8.4;
/** Metres from the centre line to the far edge of the paved lot before a shop, where a rider can park. */
export const LOT_EDGE = 7.8;
/** Metres from the centre line to the front of a shop. */
export const SHOP_FRONT = 8.5;
/** Metres from the centre line that a stop or a lot keeps level, unless it says more. */
export const LEVEL_DEPTH = 13;
/** Metres of lot past each end of a shop's plot. */
const LOT_MARGIN = 2;

/** Level land off the road where a bike can park. Every distance is in metres from the centre line. */
export interface Lot extends Stretch {
  kind: "shop" | "view";
  side: -1 | 1;
  /** How far a bike can go. */
  edge: number;
  /** How far the paving reaches. */
  back: number;
  /** How far the land is level. */
  depth: number;
}

/** The paved lots before the shops, which are the buildings with a plot of their own. A side of 1 is right. */
export function shopLots({ buildings = [] }: Pick<RouteSpec, "buildings">): Lot[] {
  return buildings.filter(({ plot }) => plot).map(({ s, d, radius }) => ({
    kind: "shop",
    start: s - radius - LOT_MARGIN,
    end: s + radius + LOT_MARGIN,
    side: d < 0 ? -1 : 1,
    edge: LOT_EDGE,
    back: 2 * Math.abs(d) - SHOP_FRONT + LOT_MARGIN / 2,
    depth: LEVEL_DEPTH,
  }));
}

/** Stalls that serve a coffee. */
const WITH_COFFEE: ReadonlySet<string> = new Set(["warung", "lapak_sate"]);
/** Metres of lot before and after the middle of a view. */
export const VIEW_HALF_LENGTH = 21;
const VIEW_LOT = { edge: 10.6, back: 13.6, depth: 14.6 };
/** Metres from the centre line to the middle of a stall that stands back on a lot. */
const SET_BACK_STALL = 12.4;

/** Metres off the road and above it of what a view looks at, unless it says more. */
const USUAL_SIGHT = { d: 60, height: -8 };
export const sightOf = ({ s, side, sight }: PhotoSpot): Sight => sight ?? { s, d: side * USUAL_SIGHT.d, height: USUAL_SIGHT.height };

/** The lot at every view, where a group gets off the bikes. */
export const viewLots = ({ photoSpots = [] }: Pick<RouteSpec, "photoSpots">): Lot[] =>
  photoSpots.map(({ s, side }) => ({ kind: "view", side, start: s - VIEW_HALF_LENGTH, end: s + VIEW_HALF_LENGTH, ...VIEW_LOT }));

/** The stall on a lot, if there is one. */
export const stallOn = ({ stops }: Stops, { start, end, side }: Lot): Stop | undefined =>
  stops.find((stop) => stop.side === side && stop.s > start && stop.s < end);

export const servesCoffee = ({ stall = "warung" }: Stop): boolean => WITH_COFFEE.has(stall);

export const lotAt = (lots: readonly Lot[], s: number, side: number): Lot | undefined =>
  lots.find((lot) => lot.side === side && s > lot.start && s < lot.end);

/** Metres from the centre line to the middle of the stall of a stop. */
export const stallOffsetAt = (lots: readonly Lot[], { s, side }: Stop): number =>
  lotAt(lots, s, side)?.kind === "view" ? SET_BACK_STALL : STALL_OFFSET;

/** True where something `reach` metres wide would stand on the paving of a lot. */
export function isOnLot(lots: readonly Lot[], s: number, side: number, distance: number, reach: number): boolean {
  return lots.some((lot) => lot.side === side && s > lot.start - reach && s < lot.end + reach && distance - reach < lot.back);
}

export const buildingFrontage = ({ s, radius }: Building): Stretch => ({ start: s - radius, end: s + radius });

/** How much of the hill side a road needs before the lawn of a building lies level beside it. */
const LAWN_CLIFF_SHARE = 0.9;
/** Metres from the centre line that have to stay level, and how far level land reaches past its radius. */
const LEVEL_FROM = 8;
const LEVEL_SPILL = 5;

/** Whether the land from the road towards a building stays level at `s`, so no drop needs a rail. */
export function isLevelTowards({ s: middle, d, height, radius }: Building, s: number, cliffShare: number): boolean {
  if (cliffShare >= LAWN_CLIFF_SHARE) return true;
  return Math.abs(height) < 0.5 && Math.hypot(s - middle, Math.abs(d) - LEVEL_FROM) <= radius + LEVEL_SPILL;
}
