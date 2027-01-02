import { MathUtils } from "three";
import rivers from "../content/routes/shapes/selorejo_rivers";
import type { Road } from "../sim/road/road";

/** Metres of the water below the road on the bridge, and its fall for each metre downstream above and below the bridge. */
const DROP = 6;
const FALL_ABOVE = 0.03;
const FALL_BELOW = 0.004;
/** Metres the bed is wider than the water, so the coarse hills cannot close it. */
const BED_MARGIN = 3;
/** Rise of the rocky bank for each metre from the bed, and how far the land beside it is kept above the water. */
const BANK_SLOPE = 0.9;
const DRY_REACH = 8;
const BED_DEPTH = 1.2;
/** The valley opens around the bridge, so the water shows from the approach: its slope, and where the banks steepen again. */
const OPEN_SLOPE = 0.15;
const OPEN_REACH = [45, 120] as const;

export type RiverData = typeof rivers;
const RIVERS: Readonly<Record<string, RiverData>> = { selorejo: rivers };

export interface RiverPoint {
  x: number;
  z: number;
  /** Height of the water. */
  y: number;
}

export interface RiverLand {
  data: RiverData;
  river: readonly RiverPoint[];
  /** Metres to the edge of the water, below 0 on it. */
  outside(x: number, z: number): number;
  /** Height of the water nearest to a place. */
  levelAt(x: number, z: number): number;
  /** Cuts the bed and its banks into a height of the land. */
  shape(x: number, z: number, height: number): number;
  /** True where a field, a house or water leaves no room for a wild plant. */
  isTaken(s: number, d: number, reach: number): boolean;
}

const lands = new WeakMap<Road, RiverLand | null>();

function nearestOn(points: readonly (readonly [number, number])[], x: number, z: number) {
  let distance = Infinity;
  let index = 0;
  let share = 0;
  for (let at = 0; at + 1 < points.length; at++) {
    const [fromX, fromZ] = points[at]!;
    const [toX, toZ] = points[at + 1]!;
    const [alongX, alongZ] = [toX - fromX, toZ - fromZ];
    const t = MathUtils.clamp(((x - fromX) * alongX + (z - fromZ) * alongZ) / (alongX ** 2 + alongZ ** 2), 0, 1);
    const squared = (x - fromX - alongX * t) ** 2 + (z - fromZ - alongZ * t) ** 2;
    if (squared < distance) [distance, index, share] = [squared, at, t];
  }
  return { distance: Math.sqrt(distance), index, share };
}

export function riverLand(road: Road): RiverLand | null {
  const known = lands.get(road);
  if (known !== undefined) return known;
  const data = RIVERS[road.route.id];
  if (!data || data.river.bridge.end > road.length) {
    lands.set(road, null);
    return null;
  }
  const { points, halfWidth, bridge } = data.river;
  const middle = (bridge.start + bridge.end) / 2;
  const under = road.toWorld(middle, 0);
  const crossing = nearestOn(points, under.x, under.z);
  const walked = points.map(() => 0);
  for (let at = 1; at < points.length; at++) {
    walked[at] = walked[at - 1]! + Math.hypot(points[at]![0] - points[at - 1]![0], points[at]![1] - points[at - 1]![1]);
  }
  const atCrossing = MathUtils.lerp(walked[crossing.index]!, walked[crossing.index + 1]!, crossing.share);
  const river = points.map(([x, z], at) => {
    const past = walked[at]! - atCrossing;
    return { x, z, y: under.y - DROP - past * (past < 0 ? FALL_ABOVE : FALL_BELOW) };
  });
  const xs = river.map(({ x }) => x);
  const zs = river.map(({ z }) => z);
  const margin = 80;
  const box = {
    left: Math.min(...xs) - margin, right: Math.max(...xs) + margin,
    back: Math.min(...zs) - margin, front: Math.max(...zs) + margin,
  };
  const isNear = (x: number, z: number) => x > box.left && x < box.right && z > box.back && z < box.front;
  const nearest = (x: number, z: number) => {
    const { distance, index, share } = nearestOn(points, x, z);
    return { distance, y: MathUtils.lerp(river[index]!.y, river[index + 1]!.y, share) };
  };

  const land: RiverLand = {
    data,
    river,
    outside: (x, z) => (isNear(x, z) ? nearestOn(points, x, z).distance - halfWidth : margin),
    levelAt: (x, z) => nearest(x, z).y,
    shape(x, z, height) {
      if (!isNear(x, z)) return height;
      const { distance, y } = nearest(x, z);
      const out = distance - halfWidth - BED_MARGIN;
      if (out <= 0) return Math.min(height, y - Math.min(BED_DEPTH, 0.3 - out * 0.3));
      const share = MathUtils.smoothstep(Math.hypot(x - under.x, z - under.z), ...OPEN_REACH);
      const cut = Math.min(height, y + 0.3 + out * MathUtils.lerp(OPEN_SLOPE, BANK_SLOPE, share));
      return out < DRY_REACH ? Math.max(cut, y + 0.3) : cut;
    },
    isTaken(s, d, reach) {
      if (data.fields.some((field) => s > field.from - reach && s < field.to + reach && d > field.near - reach && d < field.far + reach)) return true;
      if ([data.hut, ...data.houses].some((site) => Math.hypot(site.s - s, site.d - d) < 5 + reach)) return true;
      const { x, z } = road.toWorld(s, d);
      if (nearestOn(data.channel.points, x, z).distance < data.channel.halfWidth + 0.5 + reach / 2) return true;
      return land.outside(x, z) < 1 + reach / 2;
    },
  };
  lands.set(road, land);
  return land;
}
