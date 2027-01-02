import { MathUtils } from "three";
import type { Road } from "../sim/road/road";

/** Metres the bed lies below the surface, far enough from the shore. */
const BED_DEPTH = 3;
/** Metres above the water of the land at the shore, and its rise for each metre away from it. */
const SHORE_HEIGHT = 0.5;
const SHORE_RISE = 0.05;
/** The hills start to come back after the first distance from the shore, and are whole after the second. */
const OPEN_REACH = [90, 260] as const;
/** Metres from the water within which the land never dips below it. */
const DRY_REACH = 60;
/** Where the face of a dam leaves the road, and how far it may reach. */
const DAM_TOP = 5.8;
const DAM_REACH = 80;
/** Metres over which the face of the dam grows out of the ordinary bank. */
const DAM_BLEND = 40;

export interface WaterLand {
  /** Height of the surface in the world. */
  level: number;
  /** Metres to the shore, below 0 on the water. */
  outside(x: number, z: number): number;
  /** Bends a height of the land into the bed, the shore and an open view from the road. */
  shape(x: number, z: number, height: number, roadHeight: number): number;
  /** A point of the dam's face, with its height above the road: 0 is its top and 1 is under the water. */
  damFace(s: number, down: number): { d: number; y: number };
}

const lands = new WeakMap<Road, WaterLand | null>();

export function waterLand(road: Road): WaterLand | null {
  const known = lands.get(road);
  if (known !== undefined) return known;
  const { water, startHeight } = road.route;
  if (!water) {
    lands.set(road, null);
    return null;
  }
  const { shore, dam } = water;
  const level = startHeight + water.level;
  const edges = shore.map(([x, z], index) => {
    const [nextX, nextZ] = shore[(index + 1) % shore.length]!;
    return { x, z, nextX, nextZ, alongX: nextX - x, alongZ: nextZ - z };
  });
  const xs = shore.map(([x]) => x);
  const zs = shore.map(([, z]) => z);
  const box = { left: Math.min(...xs), right: Math.max(...xs), back: Math.min(...zs), front: Math.max(...zs) };

  const outside = (x: number, z: number) => {
    // Far from the lake the distance to its box is enough, and much cheaper.
    const toBox = Math.hypot(Math.max(box.left - x, x - box.right, 0), Math.max(box.back - z, z - box.front, 0));
    if (toBox > OPEN_REACH[1]) return toBox;
    let nearest = Infinity;
    let isInside = false;
    for (const edge of edges) {
      const share = MathUtils.clamp(
        ((x - edge.x) * edge.alongX + (z - edge.z) * edge.alongZ) / (edge.alongX ** 2 + edge.alongZ ** 2), 0, 1,
      );
      nearest = Math.min(nearest, (x - edge.x - edge.alongX * share) ** 2 + (z - edge.z - edge.alongZ * share) ** 2);
      if (edge.z > z !== edge.nextZ > z && x < (edge.alongX * (z - edge.z)) / edge.alongZ + edge.x) isInside = !isInside;
    }
    return isInside ? -Math.sqrt(nearest) : Math.sqrt(nearest);
  };

  /** Metres from the road to the water, straight across on the side of the dam. */
  const toeAt = (s: number) => {
    let d = DAM_TOP + 6;
    while (d < DAM_REACH) {
      const { x, z } = road.toWorld(s, dam!.side * d);
      if (outside(x, z) <= 0) break;
      d += 2;
    }
    return d + 3;
  };

  const land: WaterLand = {
    level,
    outside,
    shape(x, z, height, roadHeight) {
      const distance = outside(x, z);
      if (distance <= 0) return Math.min(height, level - Math.min(BED_DEPTH, 0.4 - distance * 0.2));
      const open = level + SHORE_HEIGHT + distance * SHORE_RISE;
      const lowered = Math.min(height, MathUtils.lerp(open, height, MathUtils.smoothstep(distance, ...OPEN_REACH)));
      return distance < DRY_REACH ? Math.max(lowered, Math.min(level + SHORE_HEIGHT, roadHeight - 1)) : lowered;
    },
    damFace(s, down) {
      const d = MathUtils.lerp(DAM_TOP, toeAt(s), down);
      const drop = level - 0.6 - road.at(s).y;
      const share = MathUtils.smoothstep(s, dam!.start, dam!.start + DAM_BLEND);
      return { d, y: -0.1 + down * drop * share };
    },
  };
  lands.set(road, land);
  return land;
}
