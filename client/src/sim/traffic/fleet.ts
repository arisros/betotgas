import type { Road } from "../road/road";

export type VehicleKind = "angkot" | "truck" | "boxTruck" | "chickenTruck" | "pigPickup" | "tofuPickup" | "motorbike" | "scooter" | "bus" | "suv";

export interface KindSpec {
  /** Bumper to bumper. */
  length: number;
  width: number;
  /** Metres from the centre line to the middle of the vehicle. */
  laneOffset: number;
  slowestCruise: number;
  fastestCruise: number;
  /** Metres per second squared. */
  acceleration: number;
  /** Metres per second squared sideways that the driver accepts in a bend. */
  bendComfort: number;
}

export const KINDS: Record<VehicleKind, KindSpec> = {
  angkot: { length: 4.1, width: 1.52, laneOffset: 1.8, slowestCruise: 8, fastestCruise: 9.5, acceleration: 1.6, bendComfort: 1 },
  truck: { length: 6, width: 1.96, laneOffset: 1.75, slowestCruise: 6.5, fastestCruise: 7.5, acceleration: 0.9, bendComfort: 0.8 },
  boxTruck: { length: 6, width: 1.96, laneOffset: 1.75, slowestCruise: 7, fastestCruise: 8, acceleration: 0.9, bendComfort: 0.8 },
  chickenTruck: { length: 6, width: 1.96, laneOffset: 1.75, slowestCruise: 7, fastestCruise: 8, acceleration: 0.9, bendComfort: 0.8 },
  pigPickup: { length: 4.5, width: 1.72, laneOffset: 1.8, slowestCruise: 7.5, fastestCruise: 9, acceleration: 1.3, bendComfort: 0.9 },
  // One in each lane, in the place of another vehicle, see withTofuPickup. Slow, so riders catch it.
  tofuPickup: { length: 4.5, width: 1.8, laneOffset: 1.8, slowestCruise: 6.5, fastestCruise: 7.5, acceleration: 1.3, bendComfort: 0.9 },
  motorbike: { length: 1.95, width: 0.64, laneOffset: 2.3, slowestCruise: 8.5, fastestCruise: 10.5, acceleration: 2, bendComfort: 1.4 },
  // Never dealt into the fleet. Rides ahead as a small convoy, see convoy.ts.
  scooter: { length: 1.9, width: 0.64, laneOffset: 1.15, slowestCruise: 8.5, fastestCruise: 11.5, acceleration: 2.2, bendComfort: 1.5 },
  // Never dealt into the fleet. It comes and goes by itself, see bus.ts.
  bus: { length: 11, width: 2.4, laneOffset: 1.95, slowestCruise: 20, fastestCruise: 24, acceleration: 4, bendComfort: 5 },
  // Never dealt into the fleet. Two of them come once a ride, see suv.ts.
  suv: { length: 4.9, width: 1.9, laneOffset: 1.85, slowestCruise: 22, fastestCruise: 26, acceleration: 6, bendComfort: 7 },
};

const METRES_PER_VEHICLE = 130;
/** Metres of free road a rider gets at the start. */
const CLEAR_START = 75;
const SPACING_SPREAD = 0.7;
const MOTORBIKE_SHARE = 0.45;
const ANGKOT_SHARE = 0.35;
const CHICKEN_TRUCK_SHARE = 0.05;
const PIG_PICKUP_SHARE = 0.05;

/** Every five vehicles in a lane are one of these hands, in turn. Other routes draw each vehicle by its share. */
const HANDS: Partial<Record<string, readonly (readonly VehicleKind[])[]>> = {
  puncak: [
    ["truck", "boxTruck", "angkot", "motorbike", "motorbike"],
    ["truck", "boxTruck", "chickenTruck", "angkot", "motorbike"],
    ["truck", "boxTruck", "angkot", "angkot", "motorbike"],
    ["truck", "boxTruck", "pigPickup", "angkot", "motorbike"],
  ],
};
/** One of this many at the front of a hand is a truck, so a rider soon catches one. */
const TRUCK_WITHIN = 2;
const STICKER_STARTS = 1000;
/** The seller of tahu bulat takes the place of the first angkot or motorbike from here on in a lane. */
const TOFU_PICKUP_FROM = 2;

/** Trucks with a painted board on the back. */
export const isTruck = (kind: VehicleKind) => kind === "truck" || kind === "boxTruck";

export interface Vehicle {
  kind: VehicleKind;
  /** 1 rides with the players, -1 comes towards them. */
  direction: 1 | -1;
  /** Metres from the centre line, positive to the right of the road. */
  d: number;
  cruise: number;
  /** From 0 to 1, for choosing a colour. */
  look: number;
  /** Counts up from truck to truck, for choosing what is painted on the back. On an SUV it chooses the body. Not used by other kinds. */
  sticker: number;
  /** Metres driven from the end of the road where it came in. */
  place: number;
  speed: number;
  isBraking: boolean;
  /** False while it waits to come back in. */
  isOnRoad: boolean;
  /** Metres per second sideways, positive to the right of the road. */
  sideSpeed: number;
  /** Metres it is still drawn away from its place after a correction. */
  drift: number;
}

/** Numbers from 0 to 1 that are the same on every phone for the same text. */
export function randomFrom(text: string): () => number {
  let state = 2166136261;
  for (const letter of text) state = Math.imul(state ^ letter.codePointAt(0)!, 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function kindFor(share: number): VehicleKind {
  if (share < MOTORBIKE_SHARE) return "motorbike";
  if (share < MOTORBIKE_SHARE + ANGKOT_SHARE) return "angkot";
  if (share >= 1 - PIG_PICKUP_SHARE) return "pigPickup";
  return share >= 1 - PIG_PICKUP_SHARE - CHICKEN_TRUCK_SHARE ? "chickenTruck" : "truck";
}

function shuffled(hand: readonly VehicleKind[], random: () => number): VehicleKind[] {
  const cards = [...hand];
  for (let last = cards.length - 1; last > 0; last--) {
    const other = Math.floor(random() * (last + 1));
    [cards[last], cards[other]] = [cards[other]!, cards[last]!];
  }
  const firstTruck = cards.findIndex(isTruck);
  if (firstTruck >= TRUCK_WITHIN) {
    const early = Math.floor(random() * TRUCK_WITHIN);
    [cards[early], cards[firstTruck]] = [cards[firstTruck]!, cards[early]!];
  }
  return cards;
}

/** Swaps one vehicle after all draws, so the others stay as they were. */
function withTofuPickup(lane: Vehicle[]): Vehicle[] {
  const swapped = lane.findIndex(({ kind }, index) => index >= TOFU_PICKUP_FROM && (kind === "angkot" || kind === "motorbike"));
  const { laneOffset, slowestCruise, fastestCruise } = KINDS.tofuPickup;
  return lane.map((vehicle, index) => index !== swapped ? vehicle : {
    ...vehicle, kind: "tofuPickup", d: -vehicle.direction * laneOffset,
    cruise: slowestCruise + vehicle.look * (fastestCruise - slowestCruise), speed: slowestCruise,
  });
}

/** The vehicles on a road. The same seed gives the same list, in the same order. */
export function createFleet(road: Road, seed: string): Vehicle[] {
  const random = randomFrom(seed);
  const randomForTrucks = randomFrom(`${seed}/trucks`);
  const hands = HANDS[road.route.id];
  let sticker = Math.floor(randomForTrucks() * STICKER_STARTS);
  const perDirection = Math.floor(road.length / METRES_PER_VEHICLE);
  const spacing = road.length / perDirection;
  return ([1, -1] as const).flatMap((direction) => {
    const dealt: VehicleKind[] = [];
    // The other lane starts halfway, so both kinds of livestock are met early.
    for (let hand = hands && direction < 0 ? hands.length / 2 : 0; hands && dealt.length < perDirection; hand++) dealt.push(...shuffled(hands[hand % hands.length]!, randomForTrucks));
    return withTofuPickup(Array.from({ length: perDirection }, (_, index): Vehicle => {
      const drawn = kindFor(random());
      const kind = dealt[index] ?? drawn;
      const { laneOffset, slowestCruise, fastestCruise } = KINDS[kind];
      const place = (index + (1 - SPACING_SPREAD) / 2 + random() * SPACING_SPREAD) * spacing;
      const beforeRoute = direction > 0 ? -road.start : road.end - road.length;
      return {
        kind, direction,
        d: -direction * laneOffset,
        cruise: slowestCruise + random() * (fastestCruise - slowestCruise),
        look: random(),
        sticker: isTruck(kind) ? sticker++ : 0,
        place: beforeRoute + (direction > 0 ? Math.max(place, CLEAR_START) : place),
        speed: slowestCruise, isBraking: false, isOnRoad: true, sideSpeed: 0, drift: 0,
      };
    }));
  });
}
