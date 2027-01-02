import type { Building, RouteSpec, Stop, Stretch } from "./route";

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
  kind: "shop" | "warung" | "view";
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

/** The stalls with a bench in front, where a rider can sit. */
export const WARUNG = "warung";
const WITH_BENCH: ReadonlySet<string> = new Set([WARUNG, "lapak_sate"]);
export const hasBench = ({ stall = WARUNG }: Stop): boolean => WITH_BENCH.has(stall);

/** Stalls this close share one lot. */
const SHARED_LOT = 20;
const WARUNG_LOT = { half: 19, edge: 9.4, back: 15, depth: 16 };
const VIEW_LOT = { half: 21, edge: 10.6, back: 11.6, depth: 12.5 };
/** Metres from the centre line to the middle of a stall that stands back behind its lot. */
const SET_BACK_STALL = 12.4;

/** Where a rest lot would fit if the land allows it: before a row of stalls with a bench, and at every view. */
export function wantedRestLots(route: Pick<RouteSpec, "stops" | "photoSpots">): Lot[] {
  const views = (route.photoSpots ?? []).map(({ s, side }): Lot => {
    const { half, ...reach } = VIEW_LOT;
    return { kind: "view", side, start: s - half, end: s + half, ...reach };
  });
  const rows = ([-1, 1] as const).flatMap((side) => {
    const found: Stop[][] = [];
    for (const stop of lonelyStops(route).filter((stop) => stop.side === side).sort((a, b) => a.s - b.s)) {
      const row = found.at(-1);
      if (row && stop.s - row.at(-1)!.s <= SHARED_LOT) row.push(stop);
      else found.push([stop]);
    }
    return found.filter((row) => row.some(hasBench)).map((row): Lot => {
      const { half, ...reach } = WARUNG_LOT;
      return { kind: "warung", side, start: row[0]!.s - half, end: row.at(-1)!.s + half, ...reach };
    });
  });
  return [...rows, ...views];
}

export const lotAt = (lots: readonly Lot[], s: number, side: number): Lot | undefined =>
  lots.find((lot) => lot.side === side && s > lot.start && s < lot.end);

/** Metres from the centre line to the middle of the stall of a stop. */
export const stallOffsetAt = (lots: readonly Lot[], { s, side }: Stop): number =>
  lotAt(lots, s, side)?.kind === "warung" ? SET_BACK_STALL : STALL_OFFSET;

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
