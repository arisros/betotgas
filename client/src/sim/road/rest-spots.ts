import type { Road } from "./road";
import { hasBench, lonelyStops, lotAt, stallOffsetAt, WARUNG } from "./roadside";

/** Riders in a full room. Each has a place and a parking space of their own, by player id. */
export const REST_PLACES = 10;

export interface RestPlace {
  s: number;
  d: number;
  /** Radians to the right of the road that the rider faces. */
  facing: number;
  /** Metres of a seat above the ground, for a place to sit. */
  seat?: number;
  /** In the front row of a picture, so low enough to see the faces behind. */
  isLow?: boolean;
}

/** Where a group stops to drink a coffee or to take a picture. */
export interface RestSpot {
  kind: "warung" | "view";
  name: string;
  s: number;
  side: -1 | 1;
  /** `REST_PLACES` of them. The first ones are the best, so a rider alone takes the first. */
  places: readonly RestPlace[];
  /** `REST_PLACES` of them on the lot, on both sides of the places and with the nose to the road. */
  parking: readonly RestPlace[];
  /** Radians to the right of the road that a camera looks to have the group before the view. */
  outlook: number;
}

/** A seat on the model of a stall: metres to its right as one looks at its front, before its middle, and above the road. */
type Seat = readonly [across: number, ahead: number, height: number];
const WARUNG_SEATS: readonly Seat[] = [[-0.8, 1.85, 0.55], [-0.1, 1.85, 0.55], [-1.5, 1.85, 0.55], [0.6, 1.85, 0.55], [1.25, 2.18, 0.32], [1.75, 2.18, 0.32]];
/** Only the stalls with a bench in front. Nobody rests at the others. */
const BENCHES: Readonly<Record<string, { name: string; seats: readonly Seat[] }>> = {
  [WARUNG]: { name: "Warung Kopi", seats: WARUNG_SEATS },
  lapak_sate: { name: "Sate Kelinci", seats: [[1.1, 1.75, 0.55], [0.5, 1.75, 0.55], [1.7, 1.75, 0.55]] },
};

/** Metres from the middle of a warung to those who stand around it, on both sides in turn. */
const STANDING = { first: 2.5, spacing: 0.75, ahead: 2.3 };
const ROW = { size: 5, spacing: 0.8 };
/** Metres from the edge that holds a bike back to the back row, and from there to the front row. */
const BACK_ROW = 0.4;
const FRONT_ROW = 0.75;
/** Metres from the middle to the first bike on each side and between bikes, and from the edge to the middle of a bike. */
const PARKING = { first: 3.1, spacing: 1.4, fromEdge: 2, least: 1 };
/** Radians a parked bike stands off square, turned towards the middle on both sides. */
const PARKED_TURN = 0.3;

const offRoad = (side: number) => (side * Math.PI) / 2;

/** -1, 1, -2, 2 and so on, so the first places are the nearest. */
const alternating = (index: number) => (index % 2 === 0 ? -1 : 1) * (Math.floor(index / 2) + 1);
/** 0, -1, 1, -2, 2. */
const fromMiddle = (index: number) => (index === 0 ? 0 : alternating(index - 1));

/** The place this many real metres along from `middle`, as a bend squeezes or stretches what lies off the road. */
const along = (road: Road, middle: number, d: number, metres: number) => middle + metres / (1 - d * road.at(middle).curvature);

function parkingAt(road: Road, middle: number, side: -1 | 1): RestPlace[] {
  const d = side * (road.edgeAt(middle, side) - PARKING.fromEdge);
  return Array.from({ length: REST_PLACES }, (_, index) => {
    const step = alternating(index);
    const metres = PARKING.first + (Math.abs(step) - 1) * PARKING.spacing;
    const s = along(road, middle, d, Math.sign(step) * metres);
    // The lot narrows towards its ends.
    const reach = Math.min(Math.abs(d), road.edgeAt(s, side) - PARKING.least);
    return { s, d: side * reach, facing: -offRoad(side) - side * Math.sign(step) * PARKED_TURN };
  });
}

function warungPlaces(road: Road, middle: number, side: -1 | 1, stall: number, seats: readonly Seat[]): RestPlace[] {
  // The front of a stall looks at the road, so its right is ahead on the left side of the road and behind on the right.
  const seated = seats.map(([across, ahead, seat]) => {
    const d = side * (stall - ahead);
    return { s: along(road, middle, d, -side * across), d, facing: -offRoad(side), seat };
  });
  const standing = Array.from({ length: REST_PLACES - seats.length }, (_, index) => {
    const step = alternating(index);
    const metres = Math.sign(step) * (STANDING.first + (Math.abs(step) - 1) * STANDING.spacing);
    const d = side * (stall - STANDING.ahead);
    return { s: along(road, middle, d, metres), d, facing: Math.atan2(side * STANDING.ahead, -metres) };
  });
  return [...seated, ...standing];
}

/** Two rows with the view behind them, the front one between the faces of the back one. */
function viewPlaces(road: Road, middle: number, side: -1 | 1, outlook: number): RestPlace[] {
  const facing = outlook > 0 ? outlook - Math.PI : outlook + Math.PI;
  return Array.from({ length: REST_PLACES }, (_, index) => {
    const isLow = index >= ROW.size;
    const d = side * (road.edgeAt(middle, side) - BACK_ROW - (isLow ? FRONT_ROW : 0));
    const s = along(road, middle, d, (fromMiddle(index % ROW.size) + (isLow ? 0.5 : 0)) * ROW.spacing);
    return { s, d, facing, ...(isLow && { isLow }) };
  });
}

/** Every place to rest on a route, in the order they are passed. */
export function restSpots(road: Road): RestSpot[] {
  const warungs = lonelyStops(road.route).flatMap((stop): RestSpot[] => {
    const { s, side, stall = WARUNG } = stop;
    // Without a lot there is no room to pull off the road.
    if (!hasBench(stop) || lotAt(road.lots, s, side)?.kind !== "warung") return [];
    const bench = BENCHES[stall]!;
    const places = warungPlaces(road, s, side, stallOffsetAt(road.lots, stop), bench.seats);
    return [{ kind: "warung", name: bench.name, s, side, places, parking: parkingAt(road, s, side), outlook: offRoad(side) }];
  });
  const views = (road.route.photoSpots ?? []).map(({ name, s, side, turn = 0 }): RestSpot => {
    const outlook = offRoad(side) - side * turn;
    return { kind: "view", name, s, side, places: viewPlaces(road, s, side, outlook), parking: parkingAt(road, s, side), outlook };
  });
  return [...warungs, ...views].sort((a, b) => a.s - b.s);
}

/** Metres along the road from which a rider can still stop at a spot, which takes in all of its parking. */
export const REST_REACH = 18;

/** The spot a bike at this place has stopped for. It has to be on the same side of the road. */
export function restSpotAt(spots: readonly RestSpot[], s: number, d: number): RestSpot | undefined {
  const near = spots.filter((spot) => Math.sign(d) === spot.side && Math.abs(spot.s - s) <= REST_REACH);
  return near.sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0];
}
