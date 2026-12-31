import type { Building, RouteSpec, Stop, Stretch } from "./route";

/** Stops closer than this along the road clear one long piece of land. */
const RUN_SPACING = 12;
const STOPS_IN_PLACE = 3;

/** A stop on its own has a warung. Three or more in a run make a place. */
function stopRuns({ stops }: RouteSpec): Stop[][] {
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
export function places(route: RouteSpec): { run: Stop[]; kind: PlaceKind }[] {
  return stopRuns(route)
    .filter((run) => run.length >= STOPS_IN_PLACE)
    .map((run, index) => ({ run, kind: PLACE_KINDS[index % PLACE_KINDS.length]! }));
}

export const lonelyStops = (route: RouteSpec): Stop[] => stopRuns(route).filter((run) => run.length < STOPS_IN_PLACE).flat();

/** Metres of open roadside before and after a warung or a house. */
const FRONT_HALF_LENGTH = 6;

/** Where a warung, a stall or a village fronts the road. Rice and tea are fields, so the rail stays along them. */
export function stopFrontages(route: RouteSpec, side: -1 | 1): Stretch[] {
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
