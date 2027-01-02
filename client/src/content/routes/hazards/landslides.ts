import type { Patch, Stretch } from "../../../sim/road/route";

/** Where a route has a cliff close over the road and a sign warns of it. A side of 1 is right. */
export type Landslide = Stretch & { side: -1 | 1 };

// On the Kasembon to Batu roads, where the imported banks already have a cliff and nothing fronts the road.
const LANDSLIDES: Record<string, readonly Landslide[]> = {
  batu: [
    { start: 480, end: 640, side: -1 },
    { start: 940, end: 1130, side: 1 },
    { start: 2080, end: 2300, side: 1 },
    { start: 3800, end: 4000, side: 1 },
  ],
  pujon: [
    { start: 1200, end: 1320, side: -1 },
    { start: 2540, end: 2680, side: 1 },
    { start: 3480, end: 3660, side: 1 },
    { start: 4180, end: 4370, side: -1 },
  ],
  selorejo: [
    { start: 1490, end: 1630, side: -1 },
    { start: 3040, end: 3220, side: 1 },
  ],
};

export const landslidesOf = (route: string): readonly Landslide[] => LANDSLIDES[route] ?? [];

/**
 * Small patches of fallen gravel at the edge of the tarmac under a cliff, which a rider can steer around.
 * Wet tarmac is slippery enough, so none lies in `wetZone`.
 */
export const screeOf = (route: string, wetZone?: Stretch): Patch[] =>
  landslidesOf(route).flatMap(({ start, end, side }) =>
    [0.25, 0.55, 0.85].map((share) => ({ s: Math.round(start + (end - start) * share), d: side * 2.6, length: 5, width: 1.1 })))
    .filter(({ s, length }) => !wetZone || s + length / 2 < wetZone.start || s - length / 2 > wetZone.end);
