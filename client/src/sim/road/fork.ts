import type { Tracks } from "./beyond";
import {
  BARRIER_OFFSET, DEFAULT_BANKS, FORECOURT_OFFSET, fromMiddleOf, GRIP, isOnPaint, LANE_CENTER, tracksOf, type Road, type RoadPoint,
} from "./road";
import { stopFrontages } from "./roadside";
import type { Bank, Fork, Stretch } from "./route";

/** Places on a fork are numbered from here, so one number still says where a bike is. */
export const FORK_START = 100_000;
/** A bike this far from its lane towards the fork, as it passes the mouth, takes it. */
export const INTO_FORK = 0.8;
/** Metres over which the fork narrows from the width of the road, and widens back to it. */
const MOUTH_LENGTH = 25;
/** Metres over which the fork turns into the direction of the road it comes back to. */
const TURN_IN_LENGTH = 120;
/** Metres from the middle of the road within which the fork lies level with it, and over which it then leaves it. */
const LEVEL_WITH_ROAD = 9;
const LEAVING_ROAD = 16;
/** Metres along either way from a mouth where that can matter. */
const NEAR_MOUTH = 200;
/** Metres around the way into a fork where the rail only holds a bike, since a rider steers hard there. */
const FORGIVING_BEFORE = 40;
const FORGIVING_AFTER = 60;
/** Metres over which a bank changes. */
const BANK_BLEND = 20;

const eased = (share: number) => {
  const inside = Math.min(Math.max(share, 0), 1);
  return inside * inside * (3 - 2 * inside);
};
const angle = (radians: number) => Math.atan2(Math.sin(radians), Math.cos(radians));

/**
 * The shape of the fork bent to start and end on the road. What it is off by at the far end is shared out
 * over its whole length, and then it is measured again so that a metre along it is a metre on the ground.
 */
function fitted(road: Road, { segments, slope, at, rejoin }: Fork): Tracks {
  const from = road.at(at);
  const to = road.at(rejoin);
  const rough = tracksOf(segments, slope, from.y, from.heading);
  const last = rough.x.length - 1;
  const offHeading = angle(to.heading - rough.heading[last]!);
  const turnIn = Math.min(TURN_IN_LENGTH, last);
  const x = Float64Array.from(rough.x);
  const z = Float64Array.from(rough.z);
  x[0] = from.x;
  z[0] = from.z;
  for (let s = 1; s <= last; s++) {
    const turnAt = (index: number) => rough.heading[index]! + offHeading * eased((index - last + turnIn) / turnIn);
    const middle = (turnAt(s) + turnAt(s - 1)) / 2;
    x[s] = x[s - 1]! + Math.sin(middle);
    z[s] = z[s - 1]! - Math.cos(middle);
  }
  const off = { x: to.x - x[last]!, y: to.y - rough.y[last]!, z: to.z - z[last]! };
  const y = Float64Array.from(rough.y);
  for (let s = 0; s <= last; s++) {
    const share = eased(s / last);
    x[s] = x[s]! + off.x * share;
    y[s] = y[s]! + off.y * share;
    z[s] = z[s]! + off.z * share;
  }
  level(road, { x, y, z }, at, 0);
  level(road, { x, y, z }, rejoin, last);
  return measured({ x, y, z }, from, to);
}

/** Where the two ways lie side by side they share their tarmac, so the fork takes the height of the road there. */
function level(road: Road, { x, y, z }: Pick<Tracks, "x" | "y" | "z">, mouth: number, end: number): void {
  const beside = Array.from({ length: 2 * NEAR_MOUTH + 1 }, (_, index) => road.at(mouth - NEAR_MOUTH + index));
  const step = end === 0 ? 1 : -1;
  for (let s = end, walked = 0; walked <= NEAR_MOUTH && s >= 0 && s < x.length; s += step, walked++) {
    let nearest = beside[0]!;
    let gap = Infinity;
    for (const point of beside) {
      const distance = Math.hypot(point.x - x[s]!, point.z - z[s]!);
      if (distance < gap) [nearest, gap] = [point, distance];
    }
    y[s] = y[s]! + (nearest.y - y[s]!) * (1 - eased((gap - LEVEL_WITH_ROAD) / LEAVING_ROAD));
  }
}

/** A point for each metre along the line, with its heading, curvature and grade. */
function measured(line: Pick<Tracks, "x" | "y" | "z">, from: RoadPoint, to: RoadPoint): Tracks {
  const walked = [0];
  for (let index = 1; index < line.x.length; index++) {
    walked.push(walked.at(-1)! + Math.hypot(line.x[index]! - line.x[index - 1]!, line.z[index]! - line.z[index - 1]!));
  }
  const length = Math.round(walked.at(-1)!);
  const make = () => new Float64Array(length + 1);
  const tracks: Tracks = { x: make(), y: make(), z: make(), heading: make(), curvature: make(), grade: make() };
  let next = 1;
  for (let s = 0; s <= length; s++) {
    const distance = (s / length) * walked.at(-1)!;
    while (next < walked.length - 1 && walked[next]! < distance) next++;
    const share = (distance - walked[next - 1]!) / (walked[next]! - walked[next - 1]! || 1);
    for (const axis of ["x", "y", "z"] as const) {
      tracks[axis][s] = line[axis][next - 1]! + (line[axis][next]! - line[axis][next - 1]!) * share;
    }
  }
  const { x, y, z, heading, curvature, grade } = tracks;
  heading[0] = from.heading;
  for (let s = 1; s <= length; s++) {
    const after = Math.min(s + 1, length);
    const direction = s === length ? to.heading : Math.atan2(x[after]! - x[s - 1]!, z[s - 1]! - z[after]!);
    heading[s] = heading[s - 1]! + angle(direction - heading[s - 1]!);
  }
  for (let s = 0; s <= length; s++) {
    const [before, after] = [Math.max(s - 1, 0), Math.min(s + 1, length)];
    curvature[s] = (heading[after]! - heading[before]!) / (after - before);
    grade[s] = (y[after]! - y[before]!) / (after - before);
  }
  return tracks;
}

/** Where the fork has no rail on a side: in front of its stops, and where houses stand on level ground. */
export function forkOpenings({ stops = [], banks = DEFAULT_BANKS }: Fork, length: number, side: -1 | 1): Stretch[] {
  const level = banks.flatMap((bank, index) => {
    const isLevel = (side > 0 ? bank.right : bank.left) === "flat";
    return isLevel ? [{ start: bank.start, end: banks[index + 1]?.start ?? length }] : [];
  });
  const joined: Stretch[] = [];
  for (const next of [...stopFrontages({ stops }, side), ...level].sort((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    if (last && next.start <= last.end) joined[joined.length - 1] = { start: last.start, end: Math.max(last.end, next.end) };
    else joined.push(next);
  }
  return joined;
}

/** The road with its fork. Before the fork and after it, places on the fork are places on the road. */
export function withFork(road: Road, fork: Fork): Road {
  const { at, rejoin, side: mouthSide, halfWidth, banks = DEFAULT_BANKS, potholes = [], gravel = [] } = fork;
  const tracks = fitted(road, fork);
  const length = tracks.x.length - 1;
  const share = (rejoin - at) / length;
  const frontages = { left: forkOpenings(fork, length, -1), right: forkOpenings(fork, length, 1) };

  const isNumberedOnFork = (s: number) => s >= FORK_START / 2;
  /** Metres along the fork, or null with the matching place on the road. */
  const locate = (s: number): { t: number; s: null } | { t: null; s: number } => {
    if (!isNumberedOnFork(s)) return { t: null, s };
    const t = s - FORK_START;
    if (t < 0) return { t: null, s: at + t };
    if (t > length) return { t: null, s: rejoin + t - length };
    return { t, s: null };
  };

  const interpolate = (values: Float64Array, t: number): number => {
    const index = Math.min(Math.floor(t), length - 1);
    return values[index]! + (values[index + 1]! - values[index]!) * (t - index);
  };
  const pointAt = (s: number): RoadPoint => {
    const place = locate(s);
    if (place.t === null) return road.at(place.s);
    const { t } = place;
    return {
      x: interpolate(tracks.x, t),
      y: interpolate(tracks.y, t),
      z: interpolate(tracks.z, t),
      heading: interpolate(tracks.heading, t),
      curvature: interpolate(tracks.curvature, t),
      grade: interpolate(tracks.grade, t),
    };
  };

  /** 0 at both ends of the fork and 1 clear of its mouths. */
  const clearOfMouths = (t: number) => eased(Math.min(t, length - t) / MOUTH_LENGTH);
  const halfWidthAt = (s: number) => {
    const place = locate(s);
    if (place.t === null) return road.halfWidthAt(place.s);
    const wide = road.halfWidthAt(at);
    return wide + (halfWidth - wide) * clearOfMouths(place.t);
  };
  const edgeAt = (s: number, side: number) => {
    const place = locate(s);
    if (place.t === null) return road.edgeAt(place.s, side);
    const { t } = place;
    const isOpen = (side > 0 ? frontages.right : frontages.left).some(({ start, end }) => t > start && t < end);
    const narrow = halfWidthAt(s) + BARRIER_OFFSET - road.halfWidthAt(at) + (isOpen ? FORECOURT_OFFSET - BARRIER_OFFSET : 0);
    const mouth = road.edgeAt(t < length / 2 ? at : rejoin, side);
    return mouth + (narrow - mouth) * clearOfMouths(t);
  };

  const bankShareAt = (wanted: Bank, t: number, side: number) => {
    const shareOf = (index: number) => {
      const bank = side > 0 ? banks[index]!.right : banks[index]!.left;
      return bank === wanted || bank === "flat" ? 1 : 0;
    };
    let found = shareOf(0);
    for (let index = 1; index < banks.length; index++) {
      found += (shareOf(index) - found) * eased((t - banks[index]!.start) / BANK_BLEND + 0.5);
    }
    return found;
  };

  const gravelAt = (t: number, d: number) => gravel.find((patch) => fromMiddleOf(patch, t, d) < 1);
  const surfaceAt: Road["surfaceAt"] = (s, d) => {
    const place = locate(s);
    if (place.t === null) return road.surfaceAt(place.s, d);
    if (Math.abs(d) > halfWidthAt(s)) return "verge";
    return gravelAt(place.t, d) ? "gravel" : "dry";
  };

  const onRoad = <T>(s: number, ofRoad: (s: number) => T, ofFork: (t: number) => T): T => {
    const place = locate(s);
    return place.t === null ? ofRoad(place.s) : ofFork(place.t);
  };

  return {
    ...road,
    at: pointAt,
    toWorld(s, d) {
      const point = pointAt(s);
      return { x: point.x + Math.cos(point.heading) * d, y: point.y, z: point.z + Math.sin(point.heading) * d };
    },
    halfWidthAt,
    edgeAt,
    // The shortcut keeps its rail wherever nothing fronts it.
    isWalled: (s, side) => onRoad(s, (place) => road.isWalled(place, side), () => edgeAt(s, side) === BARRIER_OFFSET),
    surfaceAt,
    gripAt(s, d) {
      return onRoad(s, (place) => road.gripAt(place, d), () => {
        const surface = surfaceAt(s, d);
        return surface === "wet" && isOnPaint(s, d) ? GRIP.wet : GRIP[surface];
      });
    },
    steadyGripAt: (s, d) =>
      onRoad(s, (place) => road.steadyGripAt(place, d), () => (Math.abs(d) > halfWidthAt(s) ? GRIP.verge : GRIP.dry)),
    bumpHeight: (s, d) =>
      onRoad(s, (place) => road.bumpHeight(place, d), (t) => {
        const hole = potholes.find((patch) => fromMiddleOf(patch, t, d) < 1);
        return hole ? -hole.depth * (1 - fromMiddleOf(hole, t, d) ** 2) : 0;
      }),
    cliffShareAt: (s, side) => onRoad(s, (place) => road.cliffShareAt(place, side), (t) => bankShareAt("cliff", t, side)),
    flatShareAt: (s, side) => onRoad(s, (place) => road.flatShareAt(place, side), (t) => bankShareAt("flat", t, side)),
    forestShareAt: (s) => onRoad(s, road.forestShareAt, () => 0),
    teaShareAt: (s) => onRoad(s, road.teaShareAt, () => 0),
    mistAt: (s) => onRoad(s, road.mistAt, () => 0),
    isOnFork: (s) => locate(s).t !== null,
    isForkMouth(s, side) {
      const place = locate(s);
      if (place.t !== null) return place.t <= FORGIVING_AFTER;
      return side === mouthSide && place.s >= at - FORGIVING_BEFORE && place.s <= at + FORGIVING_BEFORE;
    },
    progress: (s) => onRoad(s, (place) => place, (t) => at + t * share),
    forkPlace: (along) => FORK_START + Math.min(Math.max((along - at) / share, 0), length),
    advance(s, metres, d) {
      if (!isNumberedOnFork(s)) {
        const next = road.advance(s, metres, d);
        const isTaken = s < at && next >= at && (d - LANE_CENTER) * mouthSide > INTO_FORK;
        return isTaken ? FORK_START + next - at : next;
      }
      const t = s - FORK_START + metres;
      if (t < 0) return at + t;
      return t > length ? road.advance(rejoin, t - length, d) : FORK_START + t;
    },
  };
}
