import * as THREE from "three";
import type { Road } from "../sim/road/road";
import type { Stretch } from "../sim/road/route";
import { clearOfRoad } from "./fork-view";
import { house } from "./houses";
import { facingRoad } from "./props";
import { bankAt, type Terrain } from "./terrain";
import { random, Shapes, shophouse } from "./town";
import { OSM_HOUSES, OSM_LENGTH } from "./village-houses";

/*
 * The villages along the Songgoriti way, drawn from code like the town. Houses stand where OpenStreetMap has them,
 * and more fill the parts where it shows side streets but few buildings. Between them the way stays green.
 */

/** Metres down the fork, by the id of the view that `forkView` makes. */
const VILLAGES: Readonly<Record<string, readonly Stretch[]>> = {
  "batu-fork": [{ start: 20, end: 880 }, { start: 1800, end: 2790 }],
};

/** Metres from the edge of the tarmac that no wall comes nearer. */
const CLEAR_OF_TARMAC = 3;
/** Metres between the middles of two houses. */
const APART = 7.5;

/** Houses this near are drawn with their porches and fences. */
const NEAR_THE_WAY = 16;

export interface Plot {
  s: number;
  d: number;
  width: number;
  x: number;
  z: number;
}

const found = new WeakMap<Road, readonly Plot[]>();

export function villagePlots(view: Road): readonly Plot[] {
  let plots = found.get(view);
  if (!plots) found.set(view, (plots = layOut(view)));
  return plots;
}

/** Whether a plant this wide would stand in a house. */
export function isOnVillagePlot(view: Road, x: number, z: number, reach: number): boolean {
  return villagePlots(view).some((plot) => Math.hypot(plot.x - x, plot.z - z) < plot.width / 2 + 1 + reach);
}

function layOut(view: Road): Plot[] {
  const villages = VILLAGES[view.route.id];
  if (!villages) return [];
  const next = random(47);
  const plots: Plot[] = [];
  const line = Array.from({ length: Math.floor(view.length / 2) + 1 }, (_, index) => view.toWorld(index * 2, 0));
  const add = (s: number, d: number) => {
    const width = 5.5 + next() * 2.5;
    const { x, z } = view.toWorld(s, d);
    if (view.route.stops.some((stop) => stop.side === Math.sign(d) && Math.abs(stop.s - s) < 11)) return;
    if (plots.some((plot) => Math.hypot(plot.x - x, plot.z - z) < APART)) return;
    // The way winds, so a house can stand well off one stretch of it and on another.
    const room = view.halfWidthAt(s) + CLEAR_OF_TARMAC + width / 2;
    if (line.some((point) => Math.hypot(point.x - x, point.z - z) < room)) return;
    plots.push({ s, d, width, x, z });
  };
  for (const [along, across] of OSM_HOUSES) {
    const s = (along / OSM_LENGTH) * view.length;
    if (villages.some(({ start, end }) => s >= start && s <= end)) add(s, Math.sign(across) * Math.max(Math.abs(across), 8));
  }
  for (const { start, end } of villages) {
    for (const side of [-1, 1]) {
      for (let s = start + next() * 8; s < end; s += 10 + next() * 6) add(s, side * (8 + next() * 2.5));
    }
  }
  return plots;
}

export function createVillage(view: Road, terrain: Terrain, road: Road): THREE.Object3D[] {
  const mouths = clearOfRoad(road);
  const plots = villagePlots(view).filter(({ x, z }) => !mouths.isOnOtherRoad(x, z, 5));
  if (plots.length === 0) return [];
  const shapes = new Shapes();
  const next = random(53);
  for (const { s, d, width, x, z } of plots) {
    const ground = Math.max(view.toWorld(s, d).y + bankAt(view, s, d), terrain.heightAt(x, z));
    shapes.at(x, ground, z, facingRoad(Math.sign(d)) - view.at(s).heading);
    // A footing, so no house hangs over a slope.
    shapes.box(width, 2.5, 5.5, 0, -1.6, 0, 0x8d877b);
    // Warungs and lodgings stand at the front, homes behind.
    if (Math.abs(d) < 12 && next() < 0.3) shophouse(shapes, width, next, true);
    else house(shapes, width, next, Math.abs(d) < NEAR_THE_WAY);
  }
  return shapes.meshes();
}
