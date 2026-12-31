import type { Road } from "../sim/road/road";

const SAMPLE_SPACING = 15;

export interface MapPoint {
  x: number;
  y: number;
}

export interface RouteMap {
  /** The road as an SVG path. */
  path: string;
  /** The fork as an SVG path, or empty without one. */
  forkPath: string;
  place(s: number): MapPoint;
}

/** Fits the whole road into a square. The road leaves the start towards the top. */
export function createRouteMap(road: Road, size: number, margin: number): RouteMap {
  const samples = Array.from({ length: Math.ceil(road.length / SAMPLE_SPACING) + 1 }, (_, index) =>
    road.at(Math.min(index * SAMPLE_SPACING, road.length)));
  const { fork } = road.route;
  const [from, to] = fork ? [road.forkPlace(fork.at), road.forkPlace(fork.rejoin)] : [0, 0];
  const branch = fork
    ? Array.from({ length: Math.ceil((to - from) / SAMPLE_SPACING) + 1 }, (_, index) => road.at(Math.min(from + index * SAMPLE_SPACING, to)))
    : [];
  const xs = [...samples, ...branch].map(({ x }) => x);
  const zs = [...samples, ...branch].map(({ z }) => z);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = (size - margin * 2) / Math.max(right - left, bottom - top);
  const onMap = ({ x, z }: { x: number; z: number }): MapPoint => ({
    x: size / 2 + (x - (left + right) / 2) * scale,
    y: size / 2 + (z - (top + bottom) / 2) * scale,
  });
  const pathOf = (points: typeof samples) =>
    points.length ? `M${points.map(onMap).map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}` : "";
  return {
    path: pathOf(samples),
    forkPath: pathOf(branch),
    place: (s) => onMap(road.at(s)),
  };
}

export interface Ahead {
  name: string;
  metres: number;
}

/** The next landmark, or the finish after the last one. */
export function whatIsAhead(road: Road, finish: number, s: number): Ahead {
  const next = road.route.landmarks?.find((landmark) => landmark.s > s);
  return next ? { name: next.name, metres: next.s - s } : { name: "Finis", metres: Math.max(finish - s, 0) };
}

/** Rounded to what a rider can read at a glance. */
export function distanceText(metres: number): string {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1).replace(".", ",")} km`;
}
