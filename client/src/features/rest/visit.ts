import { LOW_POSES, PICTURE_POSES, STRETCH_SECONDS, type Rest } from "../../rider/stances";
import type { RestPlace, RestSpot } from "../../sim/road/rest-spots";
import type { Guest } from "./party";

/** The picture goes dark here, and the riders are at their places when it comes back. */
export const SETTLED_SECONDS = STRETCH_SECONDS;
/** Metres from the middle of a bike to where its rider stretches, on the side of the road. */
const BESIDE_BIKE = 1.8;
/** So nobody in a group moves together. */
const OUT_OF_STEP = 1.37;

const STANDING_POSES = PICTURE_POSES.filter((pose) => !LOW_POSES.includes(pose));

export interface Moment extends RestPlace {
  rest: Rest;
  isSettled: boolean;
}

/** Seconds over which the picture or a rider goes away, and comes back. */
export const FADE_SECONDS = 0.6;

/** From 0 for gone to 1, while a rider gets off and again while they change from the bike to their place. */
export const presenceAt = (seconds: number): number => Math.min(seconds / FADE_SECONDS, Math.abs(seconds - SETTLED_SECONDS) / FADE_SECONDS, 1);

/** The pose 0 takes in the view, and every other one is for the picture. */
export const isPosing = ({ pose }: Guest) => pose > 0;

/** What a rider does this long after they got off the bike, the same on every phone. */
export function momentOf(spot: RestSpot, guest: Guest, isCrowded = false): Moment {
  const { place: index, seconds, pose } = guest;
  const place = spot.places[index]!;
  if (seconds < SETTLED_SECONDS) {
    const { s, d } = spot.parking[index]!;
    return { s, d: d - spot.side * BESIDE_BIKE, facing: (-spot.side * Math.PI) / 2, rest: { act: "stretch", seconds }, isSettled: false };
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
