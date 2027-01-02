import type { RideState } from "../../sim/ride/bike";
import { KINDS, type Vehicle, type VehicleKind } from "../../sim/traffic/fleet";
import { PUTU_HALF_S, PUTU_TRIGGER_AHEAD, type PutuVendor } from "../../sim/traffic/putu";

const BIKE_HALF_LENGTH = 0.95;
/** Metres behind the rider, a little more than the reach of the horns. */
const RUSH_REACH = 90;
const RUSH_CLOSE_SECONDS = 2.5;
const RUSH_CLOSE_METRES = 20;
/** Slower than this it waits for something, such as a red light. */
const RUSH_SLOWEST = 6;
/** Left of this a bus that overtakes has room. */
const OUT_OF_ITS_WAY = -1;
/** A rider farther right than this is passed on the left. See `UNDERTAKE_FROM` in overtaker.ts. */
const PASSED_ON_THE_LEFT = 1.3;
const CONVOY_REACH = 60;
const CONVOY_CLOSE_METRES = 25;
const PUTU_CLOSE_SECONDS = 2.5;
const ONCOMING_SECONDS = 3;
const SLOW_SECONDS = 2;
const SLOW_CLOSE_SECONDS = 1.2;
/** Metres of air beside a vehicle that still feel like a near miss. */
const SIDE_ROOM = 0.4;

const NAMES: Record<VehicleKind, string> = {
  angkot: "Angkot", truck: "Truk", boxTruck: "Truk boks", chickenTruck: "Truk ayam", pigPickup: "Pikap", tofuPickup: "Tukang tahu bulat",
  motorbike: "Motor", scooter: "Motor", bus: "Bis", suv: "Mobil",
};

export type HazardKind = "bus" | "car" | "putu" | "convoy" | "oncoming" | "slow";

export interface Hazard {
  kind: HazardKind;
  title: string;
  advice: string;
  /** From bumper to bumper. */
  metres: number;
  /** Only when the rider has to act now. */
  isClose: boolean;
}

/** At most one warning for each way, so a rider can read them at speed. */
export interface Hazards {
  ahead: Hazard | null;
  behind: Hazard | null;
}

export interface Surroundings {
  ride: Pick<RideState, "s" | "d" | "speed" | "heading">;
  vehicles: readonly Vehicle[];
  /** Where each vehicle is, in metres along the road. */
  places: readonly number[];
  isConvoySignaling: boolean;
  putu: Pick<PutuVendor, "s" | "phase" | "isActive">;
}

function rushAdvice(d: number): string {
  if (d >= PASSED_ON_THE_LEFT) return "Dia lewat kirimu";
  return d > OUT_OF_ITS_WAY ? "Geser ke kiri" : "Tetap di kiri";
}

/** What is about to surprise this rider. */
export function hazardsAround({ ride, vehicles, places, isConvoySignaling, putu }: Surroundings): Hazards {
  const speed = ride.speed * Math.cos(ride.heading);
  const found: Record<keyof Hazards, { hazard: Hazard; seconds: number } | null> = { ahead: null, behind: null };
  const consider = (way: keyof Hazards, seconds: number, hazard: Hazard) => {
    if (!found[way] || seconds < found[way].seconds) found[way] = { hazard, seconds };
  };

  vehicles.forEach((vehicle, index) => {
    if (!vehicle.isOnRoad) return;
    const { kind, d } = vehicle;
    const { length, width } = KINDS[kind];
    const ahead = places[index]! - ride.s;
    const metres = Math.max(Math.abs(ahead) - length / 2 - BIKE_HALF_LENGTH, 0);

    if (ahead < 0) {
      if ((kind !== "bus" && kind !== "suv") || metres > RUSH_REACH || vehicle.speed < RUSH_SLOWEST) return;
      const closing = vehicle.speed - speed;
      const seconds = closing > 0 ? metres / closing : Infinity;
      consider("behind", metres, {
        ...(kind === "bus" ? { kind: "bus", title: "Bis ngeblong!" } : { kind: "car", title: "Mobil ngebut!" }), advice: rushAdvice(ride.d), metres,
        isClose: seconds < RUSH_CLOSE_SECONDS || metres < RUSH_CLOSE_METRES,
      });
      return;
    }

    const closing = speed - vehicle.speed * vehicle.direction;
    const seconds = closing > 0 ? metres / closing : Infinity;
    if (kind === "scooter" && isConvoySignaling) {
      if (metres > CONVOY_REACH) return;
      consider("ahead", seconds, {
        kind: "convoy", title: "Emak-emak sen kiri!", advice: "Awas malah ke kanan", metres, isClose: metres < CONVOY_CLOSE_METRES,
      });
      return;
    }
    if (Math.abs(d - ride.d) > width / 2 + SIDE_ROOM) return;
    if (vehicle.direction < 0) {
      if (seconds > ONCOMING_SECONDS) return;
      consider("ahead", seconds, { kind: "oncoming", title: `${NAMES[kind]} dari depan!`, advice: "Balik ke kiri", metres, isClose: true });
    } else if (seconds < SLOW_SECONDS) {
      consider("ahead", seconds, {
        kind: "slow", title: `${NAMES[kind]} pelan di depan`, advice: "Jaga jarak", metres, isClose: seconds < SLOW_CLOSE_SECONDS,
      });
    }
  });

  const metresToPutu = putu.s - ride.s - PUTU_HALF_S - BIKE_HALF_LENGTH;
  if (putu.isActive && putu.phase === "crossing" && metresToPutu > 0 && metresToPutu < PUTU_TRIGGER_AHEAD) {
    const seconds = metresToPutu / Math.max(speed, 0.1);
    consider("ahead", seconds, {
      kind: "putu", title: "Kue putu nyebrang!", advice: "Pelan-pelan", metres: metresToPutu, isClose: seconds < PUTU_CLOSE_SECONDS,
    });
  }
  return { ahead: found.ahead?.hazard ?? null, behind: found.behind?.hazard ?? null };
}
