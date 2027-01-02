import type { Road } from "./road";
import type { Sight } from "./route";
import { servesCoffee, sightOf, stallOn, type Lot } from "./roadside";

/** Riders in a full room. Each has a place and a parking space of their own, by player id. */
export const REST_PLACES = 10;

export interface RestPlace {
  s: number;
  d: number;
  /** Radians to the right of the road that the rider faces. */
  facing: number;
}

/** Where one rider takes in the view, and where they turn round for the picture. */
export interface ViewPlace extends RestPlace {
  /** Metres of the bench above the ground. Without it the rider stands at the fence. */
  seat?: number;
  picture: RestPlace;
}

/** Where a group stops to look at something and to take a picture of everyone before it. */
export interface RestSpot {
  name: string;
  s: number;
  side: -1 | 1;
  /** Whether a warung on the lot serves coffee. */
  hasCoffee: boolean;
  /** `REST_PLACES` of them. The first ones are on the bench. */
  places: readonly ViewPlace[];
  /** `REST_PLACES` of them on the lot, on both sides of the places and with the nose to the road. */
  parking: readonly RestPlace[];
  sight: Sight;
  /** Radians to the right of the road from the group to the sight. */
  outlook: number;
}

/** The long bench at every view, in metres. It stands past the edge that holds a bike back. */
export const BENCH = { behindEdge: 1, seat: 0.45, length: 4.3, depth: 0.36, places: 5 };
/** Metres between riders side by side. */
const ROW_SPACING = 0.8;
/** Metres from the edge for bikes to those at the fence, and before the bench to the front row of a picture. */
const ROW = { behindEdge: 2.3, beforeBench: 0.8 };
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

/** Five on the bench and five at the fence between them. For a picture the five on the bench come forward. */
function viewPlaces(road: Road, middle: number, side: -1 | 1, outlook: number): ViewPlace[] {
  const edge = road.edgeAt(middle, side);
  const back = outlook > 0 ? outlook - Math.PI : outlook + Math.PI;
  return Array.from({ length: REST_PLACES }, (_, index) => {
    const isOnBench = index < BENCH.places;
    const metres = (fromMiddle(index % BENCH.places) + (isOnBench ? 0 : 0.5)) * ROW_SPACING;
    const at = (distance: number) => ({ s: along(road, middle, side * distance, metres), d: side * distance });
    const looking = at(edge + (isOnBench ? BENCH.behindEdge : ROW.behindEdge));
    const posing = isOnBench ? at(edge + BENCH.behindEdge - ROW.beforeBench) : looking;
    return {
      ...looking, facing: isOnBench ? offRoad(side) : outlook, picture: { ...posing, facing: back }, ...(isOnBench && { seat: BENCH.seat }),
    };
  });
}

/** Radians to the right of the road from a place beside it to the sight. */
function outlookTo(road: Road, s: number, d: number, sight: Sight): number {
  const [from, to] = [road.toWorld(s, d), road.toWorld(sight.s, sight.d)];
  const turn = Math.atan2(to.x - from.x, from.z - to.z) - road.at(s).heading;
  return Math.atan2(Math.sin(turn), Math.cos(turn));
}

/** Metres between the bikes of riders who set off together. */
const RIDE_OFF_SPACING = 2.2;

/** Where the bike of a rider waits at the edge of the road when they set off again. */
export function rideOffAt(road: Road, { s: middle, side }: Pick<RestSpot, "s" | "side">, place: number): Pick<RestPlace, "s" | "d"> {
  const s = middle + 1 + fromMiddle(place) * RIDE_OFF_SPACING;
  return { s, d: side * (road.halfWidthAt(s) + 1.6) };
}

/** Every place to rest on a route, in the order they are passed. */
export function restSpots(road: Road): RestSpot[] {
  return (road.route.photoSpots ?? []).map((spot): RestSpot => {
    const { name, s, side } = spot;
    const sight = sightOf(spot);
    const outlook = outlookTo(road, s, side * road.edgeAt(s, side), sight);
    const stall = stallOn(road.route, road.lots.find((lot): lot is Lot => lot.kind === "view" && lot.side === side && s > lot.start && s < lot.end)!);
    return {
      name, s, side, sight, outlook, hasCoffee: stall !== undefined && servesCoffee(stall),
      places: viewPlaces(road, s, side, outlook), parking: parkingAt(road, s, side),
    };
  }).sort((a, b) => a.s - b.s);
}

/** Metres along the road from which a rider can still stop at a spot, which takes in all of its parking. */
export const REST_REACH = 18;

/** The spot a bike at this place has stopped for. It has to be on the same side of the road. */
export function restSpotAt(spots: readonly RestSpot[], s: number, d: number): RestSpot | undefined {
  const near = spots.filter((spot) => Math.sign(d) === spot.side && Math.abs(spot.s - s) <= REST_REACH);
  return near.sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0];
}
