import { LOW_POSES, PICTURE_POSES, STRETCH_SECONDS, type Rest } from "../../rider/stances";
import { BENCH, ROW_SPACING, type RestPlace, type RestSpot } from "../../sim/road/rest-spots";
import type { Guest } from "./party";

const WALK_SPEED = 1.15;
/** Metres from the middle of a bike to where its rider stretches, on the side of the road. */
const BESIDE_BIKE = 1.8;
/** The way through between the bikes on both sides, as a share of the way from the middle to the nearest bike. */
const WAY_THROUGH = 0.68;
/** So nobody in a group moves together. */
const OUT_OF_STEP = 1.37;

const STANDING_POSES = PICTURE_POSES.filter((pose) => !LOW_POSES.includes(pose));

export interface Moment extends RestPlace {
  rest: Rest;
  isSettled: boolean;
}

type Point = Pick<RestPlace, "s" | "d">;

const metresBetween = (a: Point, b: Point) => Math.hypot(b.s - a.s, b.d - a.d);

/** How far along the road a rider walks past the end of the bench. A bend squeezes or stretches what lies off the road. */
const benchEnd = ({ s, places }: RestSpot) => (Math.abs(places[1]!.s - s) / ROW_SPACING) * (BENCH.length / 2 + 0.4);

/** From beside the bike between the two rows of bikes to the place, and never through a bike or the bench. */
export function wayTo(spot: RestSpot, index: number): Point[] {
  const [place, bike] = [spot.places[index]!, spot.parking[index]!];
  const from = { s: bike.s, d: bike.d - spot.side * BESIDE_BIKE };
  const through = Math.abs(spot.parking[0]!.s - spot.s) * WAY_THROUGH;
  const way = [from, { s: spot.s + Math.sign(bike.s - spot.s) * through, d: from.d }];
  if (place.seat) return [...way, place.picture, place];
  const s = spot.s + Math.sign(place.s - spot.s) * benchEnd(spot);
  return [...way, { s, d: spot.places[0]!.picture.d }, { s, d: place.d }, place];
}

const lengthOf = (way: readonly Point[]) => way.slice(1).reduce((sum, point, index) => sum + metresBetween(way[index]!, point), 0);

export const settledAt = (spot: RestSpot, index: number) => STRETCH_SECONDS + lengthOf(wayTo(spot, index)) / WALK_SPEED;

/** The pose 0 takes in the view, and every other one is for the picture. */
export const isPosing = ({ pose }: Guest) => pose > 0;

/** What a rider does this long after they got off the bike, the same on every phone. */
export function momentOf(spot: RestSpot, guest: Guest, isCrowded = false): Moment {
  const { place: index, seconds, pose } = guest;
  const place = spot.places[index]!;
  const way = wayTo(spot, index);
  if (seconds < STRETCH_SECONDS) {
    return { ...way[0]!, facing: (-spot.side * Math.PI) / 2, rest: { act: "stretch", seconds }, isSettled: false };
  }
  const metres = (seconds - STRETCH_SECONDS) * WALK_SPEED;
  let left = metres;
  for (let leg = 1; leg < way.length; leg++) {
    const [from, to] = [way[leg - 1]!, way[leg]!];
    const length = metresBetween(from, to);
    if (left < length) {
      const share = left / length;
      return {
        s: from.s + (to.s - from.s) * share, d: from.d + (to.d - from.d) * share,
        facing: Math.atan2(to.d - from.d, to.s - from.s), rest: { act: "walk", metres }, isSettled: false,
      };
    }
    left -= length;
  }
  const own = seconds + index * OUT_OF_STEP;
  if (isPosing(guest)) {
    // The front row is low only when somebody stands behind it.
    const poses = isCrowded && place.seat ? LOW_POSES : STANDING_POSES;
    return { ...place.picture, rest: { act: "picture", seconds: own, pose: poses[(index + pose - 1) % poses.length]! }, isSettled: true };
  }
  const { s, d, facing, seat } = place;
  const rest: Rest = seat ? { act: spot.hasCoffee ? "drink" : "sit", seconds: own, seat } : { act: "stand", seconds: own };
  return { s, d, facing, rest, isSettled: true };
}
