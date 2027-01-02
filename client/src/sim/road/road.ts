import { extendRoad } from "./beyond";
import { withFork } from "./fork";
import type { Tracks } from "./beyond";
import { buildingFrontage, isLevelTowards, lotAt, shopLots, stopFrontages, wantedRestLots, type Lot } from "./roadside";
import type { Bank, Patch, RouteSpec, Stretch } from "./route";

export const LANE_CENTER = -1.6;
export const TARMAC_HALF_WIDTH = 3.2;
export const BARRIER_OFFSET = 4.6;
/** As far as a bike goes where the rail is open. The nearest warung front is about half a bike beyond. */
export const FORECOURT_OFFSET = 5.5;
/** Metres between the posts of the rail, which starts and ends at one. */
export const RAIL_POST_SPACING = 4;
/** Metres over which the edge of an opening leads out from the rail end. */
/** Metres over which a lot widens from a forecourt. */
/** Metres a lot widens for every metre along the road, gentle enough to steer along its edge. */
const LOT_FLARE = { shop: 0.3834, warung: 0.37, view: 0.37 };
const OPENING_FLARE = 3;
/** A shorter piece of rail between two openings is left out. */
const SHORTEST_RAIL = 8;
/** A road that turns at least this much, in radians for each metre, is on a bend for the rail. */
export const RAIL_BEND = 1 / 150;
/** Metres of rail before and after a bend. */
export const RAIL_LEAD = 12;
export const FINISH_MARGIN = 25;

/** The parking areas, on the left. A ride starts beside the first one and comes to rest beside the second. */
const START_PLAZA = { from: -36, to: 6 };
const FINISH_PLAZA = { from: 4, to: 56 };
const PLAZA_PAD_SPACING = 6;
/** Metres of open ground beside a circuit that a bike can run off onto. */
const RUN_OFF = 5;

const CURVE_BLEND = 14;
const SLOPE_BLEND = 30;
const BANK_BLEND = 20;
const TEA_BLEND = 12;
const FOREST_BLEND = 30;
const MIST_BLEND = 300;
const SPEED_BUMP_HALF_LENGTH = 0.6;
const SPEED_BUMP_HEIGHT = 0.06;

/** Metres. The world paints the lines where these say, so a rider can see what is slippery. */
export const LINE_WIDTH = 0.11;
export const EDGE_LINE_OFFSET = TARMAC_HALF_WIDTH - 0.18;
export const CENTER_LINE = { spacing: 8, dash: 3 };

export type Surface = "dry" | "wet" | "gravel" | "verge";
export const GRIP: Record<Surface, number> = { dry: 1, wet: 0.68, gravel: 0.58, verge: 0.6 };
export const WET_PAINT_GRIP = 0.42;
/** Metres a loose stone lifts a wheel, and how many radians of the pattern pass in a metre. */
const STONE_HEIGHT = 0.005;
const STONES_ALONG = 8.3;
const STONES_ACROSS = 6;

export interface RoadPoint {
  x: number;
  y: number;
  z: number;
  /** Radians, 0 faces -Z and grows to the right. */
  heading: number;
  /** 1 / radius, positive to the right. */
  curvature: number;
  /** Rise over run. */
  grade: number;
}

export interface Pad {
  s: number;
  side: -1 | 1;
  /** Metres from the centre line that stay level. */
  depth?: number;
}

/** A paved parking area beside the road. */
export interface Plaza extends Stretch {
  side: -1 | 1;
}

export interface Road {
  route: RouteSpec;
  /** Metres from the start of the route to its end. The road itself goes on, from `start` to `end`. */
  length: number;
  /** Where the road comes from, before the route. Always below 0. */
  start: number;
  /** Where the road goes on to, after the route. */
  end: number;
  plazas: { start: Plaza; finish: Plaza };
  /** Flat land beside the road, for the stops and the plazas. */
  pads: readonly Pad[];
  /** Where a bike can park off the road: before shops and warungs, and at the views. */
  lots: readonly Lot[];
  /** Where the rail is left out, in front of plazas and buildings. A side of 1 is right. */
  openings(side: number): readonly Stretch[];
  /** Where the rail stands: on bends above a drop, and along a bridge or a dam, which have walls of their own. */
  rails(side: number): readonly Stretch[];
  /** Whether there is something to hit at the edge: a rail or a front. Without it the edge only holds a bike. */
  isWalled(s: number, side: number): boolean;
  /** Metres from the centre line to the edge of the tarmac. */
  halfWidthAt(s: number): number;
  /** The place `metres` further on. Where the road forks, `d` says which way a bike takes. */
  advance(s: number, metres: number, d: number): number;
  /** Metres along the route. On a fork it is the matching place on the stretch it cuts off, so riders compare. */
  progress(s: number): number;
  isOnFork(s: number): boolean;
  /** Whether the rail on that side is next to the way into the fork, where touching it does not throw a rider. */
  isForkMouth(s: number, side: number): boolean;
  /** The place on the fork that `progress` gave as `along`. Without a fork it is `along` itself. */
  forkPlace(along: number): number;
  /** How far from the centre line a bike can go on that side. */
  edgeAt(s: number, side: number): number;
  at(s: number): RoadPoint;
  toWorld(s: number, d: number): { x: number; y: number; z: number };
  /** How far a speed bump rises above the smooth road here, or how far a pothole drops below it. */
  bumpHeight(s: number, d: number): number;
  /** 1 where nothing falls away on that side, 0 where a valley does. A side of 1 is right. */
  cliffShareAt(s: number, side: number): number;
  /** 1 where the land on that side is level with the road. */
  flatShareAt(s: number, side: number): number;
  /** From 0 to 1. */
  forestShareAt(s: number): number;
  /** From 0 to 1. */
  teaShareAt(s: number): number;
  /** From 0 in clear air to 1. */
  mistAt(s: number): number;
  surfaceAt(s: number, d: number): Surface;
  gripAt(s: number, d: number): number;
  /** The grip a rider counts on here, which paint and gravel do not have. */
  steadyGripAt(s: number, d: number): number;
}

function smooth(raw: Float64Array, reach: number): Float64Array {
  const smoothed = new Float64Array(raw.length);
  for (let index = 0; index < raw.length; index++) {
    let sum = 0;
    let weightSum = 0;
    for (let shift = -reach; shift <= reach; shift++) {
      const weight = 1 + Math.cos((Math.PI * shift) / (reach + 1));
      sum += weight * raw[Math.min(Math.max(index + shift, 0), raw.length - 1)]!;
      weightSum += weight;
    }
    smoothed[index] = sum / weightSum;
  }
  return smoothed;
}

function gradesOf(slope: RouteSpec["slope"], length: number): Float64Array {
  if ("waves" in slope) {
    return Float64Array.from({ length: length + 1 }, (_, s) =>
      slope.waves.reduce((sum, wave) => sum + wave.height * Math.sin(s / wave.length), slope.average));
  }
  const { spacing, heights } = slope;
  const steps = Float64Array.from({ length: length + 1 }, (_, s) => {
    const index = Math.min(Math.floor(s / spacing), heights.length - 2);
    return (heights[index + 1]! - heights[index]!) / spacing;
  });
  return smooth(steps, SLOPE_BLEND);
}

/** Rises from 0 at the ends of a stretch to 1 once `blend` metres inside it. */
function shareInside(stretches: readonly Stretch[], s: number, blend: number): number {
  let share = 0;
  for (const { start, end } of stretches) {
    const inside = Math.min(Math.max(Math.min(s - start, end - s) / blend, 0), 1);
    share = Math.max(share, inside * inside * (3 - 2 * inside));
  }
  return share;
}

/** The sharpest bend, as one over its radius in metres, that leaves room for a lot on its inside. */
const TIGHTEST_LOT = 1 / 48;
/** Metres between a lot and a home, and from the middle of a lot to another part of the road. */
const HOME_GAP = 1;
const OTHER_PART_GAP = 24;

const isByHome = ({ buildings = [] }: RouteSpec, { start, end, side, back }: Lot) => buildings.some((building) =>
  Math.sign(building.d) === side && building.s + building.radius > start && building.s - building.radius < end &&
  Math.abs(building.d) - building.radius < back - HOME_GAP);

/** Whether the road comes past behind the lot, as in a hairpin. */
function isByOtherPart(at: (s: number) => RoadPoint, lot: Lot, from: number, to: number): boolean {
  const middle = (lot.start + lot.end) / 2;
  const { x, z, heading } = at(middle);
  const [lotX, lotZ] = [x + Math.cos(heading) * lot.side * lot.back, z + Math.sin(heading) * lot.side * lot.back];
  for (let s = from; s < to; s += 3) {
    if (s > lot.start - OTHER_PART_GAP && s < lot.end + OTHER_PART_GAP) continue;
    const other = at(s);
    if (Math.hypot(other.x - lotX, other.z - lotZ) < OTHER_PART_GAP) return true;
  }
  return false;
}

function padsOf({ start, end, side, depth }: Stretch & { side: -1 | 1; depth?: number }): Pad[] {
  const count = Math.ceil((end - start) / PLAZA_PAD_SPACING);
  return Array.from({ length: count + 1 }, (_, index) => ({ s: start + ((end - start) * index) / count, side, depth }));
}

export const DEFAULT_BANKS: NonNullable<RouteSpec["banks"]> = [{ start: 0, left: "valley", right: "cliff" }];
const CLIFF_SHARE: Record<Bank, number> = { valley: 0, cliff: 1, flat: 1 };
const FLAT_SHARE: Record<Bank, number> = { valley: 0, cliff: 0, flat: 1 };

/** 0 in the middle of a patch and 1 at its edge. */
export const fromMiddleOf = (patch: Patch, s: number, d: number) =>
  ((s - patch.s) / (patch.length / 2)) ** 2 + ((d - patch.d) / (patch.width / 2)) ** 2;

/** A circuit has no line down its middle. */
export function isOnPaint(s: number, d: number, edgeLine = EDGE_LINE_OFFSET, hasCentreLine = true): boolean {
  if (Math.abs(Math.abs(d) - edgeLine) < LINE_WIDTH / 2) return true;
  if (!hasCentreLine) return false;
  const { spacing, dash } = CENTER_LINE;
  return Math.abs(d) < LINE_WIDTH / 2 && ((s % spacing) + spacing) % spacing < dash;
}

/** One point for each metre of these segments, from 0, 0 heading `heading`. */
export function tracksOf(segments: RouteSpec["segments"], slope: RouteSpec["slope"], startHeight: number, startHeading = 0): Tracks {
  const length = segments.reduce((sum, [segmentLength]) => sum + segmentLength, 0);
  const rawCurvature = new Float64Array(length + 1);
  let segmentStart = 0;
  for (const [segmentLength, radius] of segments) {
    rawCurvature.fill(radius ? 1 / radius : 0, segmentStart, segmentStart + segmentLength);
    segmentStart += segmentLength;
  }

  const curvature = smooth(rawCurvature, CURVE_BLEND);
  const grade = gradesOf(slope, length);
  const heading = new Float64Array(length + 1);
  const x = new Float64Array(length + 1);
  const y = new Float64Array(length + 1);
  const z = new Float64Array(length + 1);
  y[0] = startHeight;
  heading[0] = startHeading;
  for (let s = 1; s <= length; s++) {
    heading[s] = heading[s - 1]! + (curvature[s]! + curvature[s - 1]!) / 2;
    const middle = (heading[s]! + heading[s - 1]!) / 2;
    x[s] = x[s - 1]! + Math.sin(middle);
    z[s] = z[s - 1]! - Math.cos(middle);
    y[s] = y[s - 1]! + (grade[s]! + grade[s - 1]!) / 2;
  }

  return { x, y, z, heading, curvature, grade };
}

export function createRoad(route: RouteSpec): Road {
  const { segments, slope, speedBumps, potholes = [], gravel = [], wetZone, banks = DEFAULT_BANKS, tea = [], mist = [], forest = [] } = route;
  const track = tracksOf(segments, slope, route.startHeight);
  const length = track.x.length - 1;
  const { tracks, beyond } = extendRoad(track, route.circuit !== undefined);
  const halfWidth = route.circuit?.halfWidth ?? TARMAC_HALF_WIDTH;
  const extraWidth = halfWidth - TARMAC_HALF_WIDTH;
  const runOff = route.circuit ? RUN_OFF : 0;
  const start = -beyond;
  const end = length + beyond;
  const plazas: Road["plazas"] = {
    start: { start: START_PLAZA.from, end: START_PLAZA.to, side: -1 },
    finish: { start: length + FINISH_PLAZA.from, end: length + FINISH_PLAZA.to, side: -1 },
  };

  const interpolate = (values: Float64Array, s: number): number => {
    const clamped = Math.min(Math.max(s, start), end - 1e-6) + beyond;
    const index = Math.floor(clamped);
    return values[index]! + (values[index + 1]! - values[index]!) * (clamped - index);
  };

  const at = (s: number): RoadPoint => ({
    x: interpolate(tracks.x, s),
    y: interpolate(tracks.y, s),
    z: interpolate(tracks.z, s),
    heading: interpolate(tracks.heading, s),
    curvature: interpolate(tracks.curvature, s),
    grade: interpolate(tracks.grade, s),
  });

  const shops = shopLots(route);
  const hasRoomFor = (lot: Lot) => {
    const isOverShop = shops.some((shop) => shop.side === lot.side && lot.start < shop.end && lot.end > shop.start);
    return lot.kind === "view" || (!isOverShop && !isInsideBend(lot) && !isByHome(route, lot) && !isByOtherPart(at, lot, start, end));
  };
  const isInsideBend = (lot: Lot) => {
    for (let s = lot.start; s <= lot.end; s++) if (lot.side * at(s).curvature > TIGHTEST_LOT) return true;
    return false;
  };
  const lots = [...shops, ...wantedRestLots(route).filter(hasRoomFor)];
  const isOnPaving = (s: number, d: number) => Math.abs(d) <= (lotAt(lots, s, Math.sign(d))?.edge ?? 0);
  /** Metres from the centre line a lot lets a rider go, easing in from its ends. */
  const lotEdge = (s: number, side: number) => lots.reduce((edge, lot) => {
    if (lot.side !== side) return edge;
    const wider = Math.min(Math.max(Math.min(s - lot.start, lot.end - s) - (lot.kind === "shop" ? 0 : OPENING_FLARE), 0) * LOT_FLARE[lot.kind], lot.edge - FORECOURT_OFFSET);
    return Math.max(edge, FORECOURT_OFFSET + wider);
  }, FORECOURT_OFFSET);

  const steadySurfaceAt = (s: number, d: number) => {
    if (Math.abs(d) > halfWidth && !isOnPaving(s, d)) return "verge";
    return s > wetZone.start && s < wetZone.end ? "wet" : "dry";
  };
  const gravelAt = (s: number, d: number) =>
    Math.abs(d) > halfWidth ? undefined : gravel.find((patch) => fromMiddleOf(patch, s, d) < 1);
  const surfaceAt = (s: number, d: number): Surface => (gravelAt(s, d) ? "gravel" : steadySurfaceAt(s, d));

  const bankShareAt = (shares: Record<Bank, number>, s: number, side: number) => {
    const shareOf = (index: number) => shares[side > 0 ? banks[index]!.right : banks[index]!.left];
    let share = shareOf(0);
    for (let index = 1; index < banks.length; index++) {
      const passed = Math.min(Math.max((s - banks[index]!.start) / BANK_BLEND + 0.5, 0), 1);
      share += (shareOf(index) - share) * passed * passed * (3 - 2 * passed);
    }
    return share;
  };

  const cliffShareAt = (s: number, side: number) => bankShareAt(CLIFF_SHARE, s, side);

  const openingsOn = (side: -1 | 1): Stretch[] => {
    const post = (s: number, round: (value: number) => number) => round(s / RAIL_POST_SPACING) * RAIL_POST_SPACING;
    const widen = ({ start, end }: Stretch) => ({ start: post(start, Math.floor), end: post(end, Math.ceil) });
    const found = [
      ...Object.values(plazas)
        .filter((plaza) => plaza.side === side)
        .map(({ start, end }) => ({ start: post(start, Math.round), end: post(end, Math.round) })),
      ...stopFrontages(route, side).map(widen),
      ...lots.filter((lot) => lot.side === side).map(widen),
    ];
    for (const building of route.buildings ?? []) {
      if (building.plot || Math.sign(building.d) !== side) continue;
      const { start, end } = widen(buildingFrontage(building));
      for (let s = start; s < end; s += RAIL_POST_SPACING) {
        const isLevel = [s, s + RAIL_POST_SPACING].every((at) => isLevelTowards(building, at, cliffShareAt(at, side)));
        if (isLevel) found.push({ start: s, end: s + RAIL_POST_SPACING });
      }
    }
    const joined: Stretch[] = [];
    for (const next of found.sort((a, b) => a.start - b.start)) {
      const last = joined.at(-1);
      if (last && next.start - last.end < SHORTEST_RAIL) last.end = Math.max(last.end, next.end);
      else joined.push({ ...next });
    }
    return joined;
  };
  const openings = { left: openingsOn(-1), right: openingsOn(1) };
  const openingsAt = (side: number) => (side > 0 ? openings.right : openings.left);

  const isBend = (s: number) => Math.abs(interpolate(tracks.curvature, s)) >= RAIL_BEND;
  const walls = [...(route.bridges ?? []), ...(route.water?.dam ? [route.water.dam] : [])];
  const railsOn = (side: -1 | 1): Stretch[] => {
    const isWanted = (post: number) => {
      const [s, next] = [post * RAIL_POST_SPACING, (post + 1) * RAIL_POST_SPACING];
      if (openingsAt(side).some((open) => next > open.start && s < open.end)) return false;
      if (walls.some((wall) => next > wall.start && s < wall.end)) return true;
      if (![s, next].every((at) => cliffShareAt(at, side) < 0.5 && bankShareAt(FLAT_SHARE, at, side) < 0.5)) return false;
      for (let at = s - RAIL_LEAD; at <= next + RAIL_LEAD; at += 2) if (isBend(at)) return true;
      return false;
    };
    const found: Stretch[] = [];
    let from: number | null = null;
    const last = Math.floor(end / RAIL_POST_SPACING);
    for (let post = Math.ceil(start / RAIL_POST_SPACING); post <= last; post++) {
      if (post < last && isWanted(post)) from ??= post * RAIL_POST_SPACING;
      else if (from !== null) {
        if (post * RAIL_POST_SPACING - from >= SHORTEST_RAIL) found.push({ start: from, end: post * RAIL_POST_SPACING });
        from = null;
      }
    }
    return found;
  };
  const rails = { left: railsOn(-1), right: railsOn(1) };
  const railsAt = (side: number) => (side > 0 ? rails.right : rails.left);

  const road: Road = {
    route,
    length,
    start,
    end,
    plazas,
    lots,
    pads: [...route.stops, ...[...Object.values(plazas), ...lots].flatMap(padsOf)],
    openings: openingsAt,
    rails: railsAt,
    isWalled: (s, side) => [...railsAt(side), ...openingsAt(side)].some(({ start, end }) => s >= start && s <= end),
    halfWidthAt: () => halfWidth,
    advance: (s, metres) => Math.min(Math.max(s + metres, start + 1), end - 1),
    progress: (s) => s,
    isOnFork: () => false,
    isForkMouth: () => false,
    forkPlace: (along) => along,
    edgeAt(s, side) {
      // The edge leads back in before a rail starts, so nobody meets its end.
      const clear = railsAt(side).reduce((least, rail) => Math.min(least, Math.max(rail.start - s, s - rail.end, 0)), Infinity);
      return BARRIER_OFFSET + extraWidth + (lotEdge(s, side) + runOff - BARRIER_OFFSET) * Math.min(clear / OPENING_FLARE, 1);
    },
    at,
    toWorld(s, d) {
      const point = at(s);
      return {
        x: point.x + Math.cos(point.heading) * d,
        y: point.y,
        z: point.z + Math.sin(point.heading) * d,
      };
    },
    bumpHeight(s, d) {
      for (const center of speedBumps) {
        const distance = Math.abs(s - center);
        if (distance < SPEED_BUMP_HALF_LENGTH) {
          return (SPEED_BUMP_HEIGHT * (1 + Math.cos((Math.PI * distance) / SPEED_BUMP_HALF_LENGTH))) / 2;
        }
      }
      for (const hole of potholes) {
        const fromMiddle = fromMiddleOf(hole, s, d);
        if (fromMiddle < 1) return -hole.depth * (1 - fromMiddle ** 2);
      }
      const stones = gravelAt(s, d);
      return stones ? STONE_HEIGHT * (1 - fromMiddleOf(stones, s, d)) * Math.sin(s * STONES_ALONG + Math.sin(d * STONES_ACROSS)) : 0;
    },
    cliffShareAt,
    flatShareAt: (s, side) => bankShareAt(FLAT_SHARE, s, side),
    forestShareAt: (s) => shareInside(forest, s, FOREST_BLEND),
    teaShareAt: (s) => shareInside(tea, s, TEA_BLEND),
    mistAt: (s) => shareInside(mist, s, MIST_BLEND),
    surfaceAt,
    gripAt(s, d) {
      const surface = surfaceAt(s, d);
      return surface === "wet" && isOnPaint(s, d, EDGE_LINE_OFFSET + extraWidth, !route.circuit) ? WET_PAINT_GRIP : GRIP[surface];
    },
    steadyGripAt: (s, d) => GRIP[steadySurfaceAt(s, d)],
  };
  return route.fork ? withFork(road, route.fork) : road;
}
