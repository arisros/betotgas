import type { Road } from "./road";
import { lonelyStops, STALL_OFFSET } from "./roadside";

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
  /** `REST_PLACES` of them, on the verge along the road and out of the way of the places. */
  parking: readonly RestPlace[];
  /** Radians to the right of the road that a camera looks to have the group before the view. */
  outlook: number;
}

/** A seat on the model of a stall: metres to its right as one looks at its front, before its middle, and above the road. */
type Seat = readonly [across: number, ahead: number, height: number];
const WARUNG = "warung";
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
const PARKING = { first: 4.2, spacing: 2.3, fromEdge: 0.5 };

const offRoad = (side: number) => (side * Math.PI) / 2;

/** -1, 1, -2, 2 and so on, so the first places are the nearest. */
const alternating = (index: number) => (index % 2 === 0 ? -1 : 1) * (Math.floor(index / 2) + 1);
/** 0, -1, 1, -2, 2. */
const fromMiddle = (index: number) => (index === 0 ? 0 : alternating(index - 1));

function parkingAt(road: Road, middle: number, side: -1 | 1): RestPlace[] {
  return Array.from({ length: REST_PLACES }, (_, index) => {
    const step = alternating(index);
    const s = middle + Math.sign(step) * (PARKING.first + (Math.abs(step) - 1) * PARKING.spacing);
    return { s, d: side * (road.edgeAt(s, side) - PARKING.fromEdge), facing: 0 };
  });
}

function warungPlaces(middle: number, side: -1 | 1, seats: readonly Seat[]): RestPlace[] {
  // The front of a stall looks at the road, so its right is ahead on the left side of the road and behind on the right.
  const seated = seats.map(([across, ahead, seat]) => (
    { s: middle - side * across, d: side * (STALL_OFFSET - ahead), facing: -offRoad(side), seat }
  ));
  const standing = Array.from({ length: REST_PLACES - seats.length }, (_, index) => {
    const step = alternating(index);
    const along = Math.sign(step) * (STANDING.first + (Math.abs(step) - 1) * STANDING.spacing);
    return { s: middle + along, d: side * (STALL_OFFSET - STANDING.ahead), facing: Math.atan2(side * STANDING.ahead, -along) };
  });
  return [...seated, ...standing];
}

/** Two rows with the view behind them, the front one between the faces of the back one. */
function viewPlaces(road: Road, middle: number, side: -1 | 1, outlook: number): RestPlace[] {
  const facing = outlook > 0 ? outlook - Math.PI : outlook + Math.PI;
  return Array.from({ length: REST_PLACES }, (_, index) => {
    const isLow = index >= ROW.size;
    const s = middle + (fromMiddle(index % ROW.size) + (isLow ? 0.5 : 0)) * ROW.spacing;
    return { s, d: side * (road.edgeAt(s, side) - BACK_ROW - (isLow ? FRONT_ROW : 0)), facing, ...(isLow && { isLow }) };
  });
}

/** Every place to rest on a route, in the order they are passed. */
export function restSpots(road: Road): RestSpot[] {
  const warungs = lonelyStops(road.route).flatMap(({ s, side, stall = WARUNG }): RestSpot[] => {
    const bench = BENCHES[stall];
    if (!bench) return [];
    const places = warungPlaces(s, side, bench.seats);
    return [{ kind: "warung", name: bench.name, s, side, places, parking: parkingAt(road, s, side), outlook: offRoad(side) }];
  });
  const views = (road.route.photoSpots ?? []).map(({ name, s, side, turn = 0 }): RestSpot => {
    const outlook = offRoad(side) - side * turn;
    return { kind: "view", name, s, side, places: viewPlaces(road, s, side, outlook), parking: parkingAt(road, s, side), outlook };
  });
  return [...warungs, ...views].sort((a, b) => a.s - b.s);
}

/** Metres along the road from which a rider can still stop at a spot, which takes in all of its parking. */
export const REST_REACH = 14;

/** The spot a bike at this place has stopped for. It has to be on the same side of the road. */
export function restSpotAt(spots: readonly RestSpot[], s: number, d: number): RestSpot | undefined {
  const near = spots.filter((spot) => Math.sign(d) === spot.side && Math.abs(spot.s - s) <= REST_REACH);
  return near.sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0];
}
