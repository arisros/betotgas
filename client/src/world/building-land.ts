import { MathUtils } from "three";
import type { Road } from "../sim/road/road";

/** Metres between the level land and the ground around it. */
const EDGE_WIDTH = 10;
/** The same around a plot, so that it stays off the lanes of a road that climbs past it. */
const PLOT_EDGE_WIDTH = 3;
/** The garden of a building with this radius starts to end after the first distance, and is gone after the second. */
const GARDEN_REACH = [30, 68] as const;
const GARDEN_REACH_RADIUS = 28;
const SMALLEST_GARDEN = 0.5;
const CELL = 64;
/** Cells a side that fit in a whole number, far more than any road needs. */
const CELLS_ACROSS = 65536;

export interface BuildingLand {
  /** From 0 outside to 1 on the level land. */
  shareAt(x: number, z: number): number;
  /** From 0 to 1 in the open garden, where no hill may hide the building from the road. */
  gardenAt(x: number, z: number): number;
  /** Bends a height towards the level land. */
  level(x: number, z: number, height: number): number;
}

const lands = new WeakMap<Road, BuildingLand>();

/** The level land under the large buildings of a route. */
export function buildingLand(road: Road): BuildingLand {
  const known = lands.get(road);
  if (known) return known;
  const sites = (road.route.buildings ?? []).map(({ s, d, height, radius, plot }) => {
    const { x, y, z } = road.toWorld(s, d);
    const size = MathUtils.clamp(radius / GARDEN_REACH_RADIUS, SMALLEST_GARDEN, 1);
    const garden = GARDEN_REACH.map((distance) => (plot ? 0 : distance * size)) as [number, number];
    return { x, z, y: y + height, radius, garden, edge: plot ? PLOT_EDGE_WIDTH : EDGE_WIDTH };
  });
  const outside = (site: (typeof sites)[number], x: number, z: number) => Math.hypot(x - site.x, z - site.z) - site.radius;
  const shareOf = (site: (typeof sites)[number], x: number, z: number) =>
    1 - MathUtils.smoothstep(outside(site, x, z), 0, site.edge);
  type Site = (typeof sites)[number];
  const cells = new Map<number, Site[]>();
  const none: Site[] = [];
  const cellOf = (column: number, row: number) => (column + CELLS_ACROSS / 2) * CELLS_ACROSS + row + CELLS_ACROSS / 2;
  for (const site of sites) {
    const reach = site.radius + Math.max(site.edge, site.garden[1]);
    for (let column = Math.floor((site.x - reach) / CELL); column <= Math.floor((site.x + reach) / CELL); column++) {
      for (let row = Math.floor((site.z - reach) / CELL); row <= Math.floor((site.z + reach) / CELL); row++) {
        const cell = cellOf(column, row);
        cells.set(cell, [...(cells.get(cell) ?? []), site]);
      }
    }
  }
  /** The sites that can change the land here. */
  const near = (x: number, z: number) => cells.get(cellOf(Math.floor(x / CELL), Math.floor(z / CELL))) ?? none;
  const land: BuildingLand = {
    gardenAt: (x, z) => near(x, z).reduce(
      (share, site) => (site.garden[1] ? Math.max(share, 1 - MathUtils.smoothstep(outside(site, x, z), ...site.garden)) : share), 0,
    ),
    shareAt: (x, z) => near(x, z).reduce((share, site) => Math.max(share, shareOf(site, x, z)), 0),
    level: (x, z, height) => near(x, z).reduce((y, site) => MathUtils.lerp(y, site.y, shareOf(site, x, z)), height),
  };
  lands.set(road, land);
  return land;
}
