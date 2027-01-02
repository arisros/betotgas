import type { Road } from "../road/road";
import { Bus, BUS_ROUTES } from "./bus";
import { Convoy } from "./convoy";
import { createFleet, KINDS, type Vehicle, type VehicleKind } from "./fleet";
import { isSwitchedOff, type SwitchedOff } from "./items";
import { moveOver, type Obstacle, type Overtaker } from "./overtaker";
import { PUTU_HALF_D, PUTU_HALF_S, PutuVendor } from "./putu";
import { lineToStopAt } from "./signals";
import { SuvPair } from "./suv";

const STEP_SECONDS = 1 / 60;
const HARDEST_BRAKING = 8;
const COMFORTABLE_BRAKING = 2;
/** The hardest a driver brakes for a light that changes. */
const LIGHT_BRAKING = 4;
/** Braking a driver plans for a bend that is still ahead. */
const BEND_BRAKING = 1.2;
const SPEED_RESPONSE_SECONDS = 0.5;
const STANDING_GAP = 2;
const HEADWAY_SECONDS = 1.2;
const SIGHT = 120;
const RIDER_HALF_LENGTH = 0.95;
/** Room a driver wants beside a rider before going past. */
const SIDE_ROOM = 0.7;
const SIDE_ROOM_WHEN_DOWN = 1.3;
const BRAKE_LIGHT_ON = -0.8;
const BRAKE_LIGHT_OFF = -0.2;

/** Fog hides a vehicle from this far, so nobody sees it appear. */
const OUT_OF_SIGHT = 220;
const ENTRY_HEADWAY = 90;
const ENTRY_SEARCH_STEP = 10;

const JUMP_DISTANCE = 5;
const DRIFT_FADE_SECONDS = 0.25;

const AUTOPILOT_GAP = 4;
/** Room an SUV wants beside the putu cart. */
const BESIDE_PUTU = 0.35;
const AUTOPILOT_CLOSING_PER_METRE = 0.5;

/** A player's bike, as the drivers see it. */
export interface RoadUser {
  s: number;
  d: number;
  /** Along the road, in metres per second. */
  speed: number;
  isDown: boolean;
}

const DIRECTIONS = [1, -1] as const;

/** Vehicles come from beyond one end of the route and leave beyond the other, where the road bends out of sight. */
export const drivenLength = ({ start, end }: Road) => end - start;

/** Turns metres driven into metres along the road, and back. */
export const alongRoad = ({ start, end }: Road, direction: 1 | -1, place: number) =>
  direction > 0 ? start + place : end - place;
const placeOf = ({ start, end }: Road, direction: 1 | -1, s: number) => (direction > 0 ? s - start : end - s);

/** The highest speed for every metre driven, with the braking before each bend. */
function speedLimits(road: Road, comfort: number, direction: 1 | -1): Float64Array {
  const limits = Float64Array.from({ length: drivenLength(road) + 1 }, (_, place) => {
    const bend = Math.abs(road.at(alongRoad(road, direction, place)).curvature);
    return Math.sqrt(comfort / Math.max(bend, 1e-4));
  });
  for (let place = limits.length - 2; place >= 0; place--) {
    limits[place] = Math.min(limits[place]!, Math.sqrt(limits[place + 1]! ** 2 + 2 * BEND_BRAKING));
  }
  return limits;
}

/** Vehicles that keep their lane. Time only comes in through `update`, so every phone can run the same traffic. */
export class Traffic {
  readonly vehicles: Vehicle[];
  /** Null on the routes it does not drive. It is not one of `vehicles`. */
  readonly bus: Bus | null;
  /** On every route. Not part of `vehicles`. */
  readonly suvs: SuvPair;
  /** Group of 3-4 scooters riding ahead of the players. Not part of `vehicles`. */
  readonly convoy: Convoy;
  /** Crossing kue putu vendor along the route. */
  readonly putu: PutuVendor;
  /** The bus and the SUVs. */
  private readonly overtakers: readonly Overtaker[];
  private readonly limits: Record<VehicleKind, Record<1 | -1, Float64Array>>;
  private leftoverSeconds = 0;

  /**
   * `clock` gives the seconds since 1 January 1970, for the traffic lights. Without one they stay green.
   * `off` can change during a ride, and then vehicles come and go where nobody sees it.
   */
  constructor(
    private readonly road: Road, seed: string, private readonly clock: () => number = () => 0, public off: SwitchedOff = new Set(),
  ) {
    const limitsOf = (kind: VehicleKind) => ({
      1: speedLimits(road, KINDS[kind].bendComfort, 1),
      [-1]: speedLimits(road, KINDS[kind].bendComfort, -1),
    }) as Record<1 | -1, Float64Array>;
    const truckLimits = limitsOf("truck");
    this.limits = {
      angkot: limitsOf("angkot"), truck: truckLimits, boxTruck: truckLimits, chickenTruck: truckLimits,
      pigPickup: limitsOf("pigPickup"), tofuPickup: limitsOf("tofuPickup"), motorbike: limitsOf("motorbike"), scooter: limitsOf("scooter"), bus: limitsOf("bus"), suv: limitsOf("suv"),
    };
    this.vehicles = createFleet(road, seed);
    this.bus = BUS_ROUTES.includes(road.route.id) ? new Bus(road, seed) : null;
    this.suvs = new SuvPair(road, seed);
    this.overtakers = this.bus ? [this.bus, ...this.suvs.all] : this.suvs.all;
    this.convoy = new Convoy(road, seed);
    this.putu = new PutuVendor(road, seed);
    for (const vehicle of this.vehicles) vehicle.speed = this.freeSpeed(vehicle);
    this.followSwitches([]);
  }

  /** Every vehicle that can be seen and hit: the fleet, the bus, the SUVs, then the convoy. */
  get everyVehicle(): readonly Vehicle[] {
    return [...this.vehicles, ...this.overtakers.map((one) => one.vehicle), ...this.convoy.vehicles];
  }

  /** Where a vehicle is drawn and can be hit, in metres along the road. */
  shownAt({ direction, place, speed, drift }: Vehicle): number {
    const shown = Math.min(Math.max(place + speed * this.leftoverSeconds + drift, 0), drivenLength(this.road));
    return alongRoad(this.road, direction, shown);
  }

  /** Vehicles that reached the end come back in only when `letsIn` is true. */
  update(seconds: number, riders: readonly RoadUser[], letsIn: boolean): void {
    this.leftoverSeconds += seconds;
    const clock = this.clock();
    const lets = (kind: VehicleKind) => letsIn && !isSwitchedOff(this.off, kind);
    while (this.leftoverSeconds >= STEP_SECONDS) {
      // The clock at this step, so a long frame does not see one light throughout.
      const at = clock - this.leftoverSeconds + STEP_SECONDS;
      for (const direction of DIRECTIONS) this.drive(direction, riders, at);
      // One list for all of them, as this runs every step. Each leaves itself out.
      const around = [...this.vehicles, ...this.convoy.vehicles, ...this.overtakers.map((one) => one.vehicle)];
      this.bus?.step(STEP_SECONDS, riders, around, lets("bus"), at);
      this.suvs.step(STEP_SECONDS, riders, around, lets("suv"), at, this.putuBlockers());
      this.convoy.step(STEP_SECONDS, riders, [...this.vehicles, ...this.overtakers.map((one) => one.vehicle)], lets("scooter"), at);
      this.putu.step(STEP_SECONDS, riders, letsIn);
      for (const vehicle of this.vehicles) moveOver(this.road, STEP_SECONDS, vehicle, riders, this.overtakers);
      this.leftoverSeconds -= STEP_SECONDS;
    }
    const driftLeft = Math.exp(-seconds / DRIFT_FADE_SECONDS);
    for (const vehicle of this.everyVehicle) vehicle.drift *= driftLeft;
    this.followSwitches(riders);
    for (const vehicle of this.vehicles) if (!vehicle.isOnRoad && lets(vehicle.kind)) this.enter(vehicle, riders);
  }

  /** Takes over what another phone says. A place of null means the vehicle is off the road. */
  correct(index: number, place: number | null, speed: number): void {
    const vehicle = this.vehicles[index]!;
    if (place === null || (!vehicle.isOnRoad && isSwitchedOff(this.off, vehicle.kind))) {
      vehicle.isOnRoad = false;
      return;
    }
    const drift = vehicle.place + vehicle.drift - place;
    vehicle.drift = vehicle.isOnRoad && Math.abs(drift) < JUMP_DISTANCE ? drift : 0;
    vehicle.isOnRoad = true;
    vehicle.place = Math.min(place, drivenLength(this.road));
    vehicle.speed = speed;
  }

  /** The most a bike without a rider's hand on it may do behind the vehicle in front. */
  followingSpeed({ s, d }: RoadUser): number {
    let fastest = Infinity;
    for (const vehicle of this.everyVehicle) {
      if (!vehicle.isOnRoad || vehicle.direction < 0) continue;
      const { length, width } = KINDS[vehicle.kind];
      const ahead = this.shownAt(vehicle) - s;
      if (ahead < 0 || ahead > SIGHT || Math.abs(vehicle.d - d) > width / 2 + SIDE_ROOM) continue;
      const gap = ahead - length / 2 - RIDER_HALF_LENGTH - AUTOPILOT_GAP;
      fastest = Math.min(fastest, Math.max(vehicle.speed + gap * AUTOPILOT_CLOSING_PER_METRE, 0));
    }
    if (this.putu.isOnTarmac && this.putu.phase !== "fallen") {
      const ahead = this.putu.s - s;
      if (ahead >= 0 && ahead <= SIGHT && Math.abs(this.putu.d - d) <= PUTU_HALF_D + SIDE_ROOM) {
        const gap = ahead - PUTU_HALF_S - RIDER_HALF_LENGTH - AUTOPILOT_GAP;
        fastest = Math.min(fastest, Math.max(gap * AUTOPILOT_CLOSING_PER_METRE, 0));
      }
    }
    return fastest;
  }

  /** Takes away what is switched off, and lets the putu vendor come or go, out of sight of the riders. */
  private followSwitches(riders: readonly RoadUser[]): void {
    const isUnseen = (s: number) => riders.every((rider) => Math.abs(rider.s - s) > OUT_OF_SIGHT);
    const mustLeave = (vehicle: Vehicle) =>
      vehicle.isOnRoad && isSwitchedOff(this.off, vehicle.kind) && isUnseen(alongRoad(this.road, vehicle.direction, vehicle.place));
    for (const vehicle of this.vehicles) if (mustLeave(vehicle)) vehicle.isOnRoad = false;
    for (const one of this.overtakers) if (mustLeave(one.vehicle)) one.correct(null, 0, 0, 0);
    if (this.convoy.vehicles.every(mustLeave)) this.convoy.correct(null, false, 0);
    const isHome = this.off.has("putu");
    if (this.putu.isHome !== isHome && isUnseen(this.putu.s)) this.putu.isHome = isHome;
  }

  private freeSpeed({ kind, direction, place, speed, cruise }: Vehicle): number {
    const limits = this.limits[kind][direction];
    const soon = Math.min(Math.floor(place + speed * SPEED_RESPONSE_SECONDS), limits.length - 1);
    return Math.min(cruise, limits[Math.floor(place)]!, limits[soon]!);
  }

  private drive(direction: 1 | -1, riders: readonly RoadUser[], clock: number): void {
    const lane = this.vehicles.filter((vehicle) => vehicle.direction === direction && vehicle.isOnRoad);
    const inOrder = [...lane].sort((one, other) => one.place - other.place);
    const accelerations = new Map(inOrder.map((vehicle, index) => [vehicle, this.accelerationOf(vehicle, inOrder, index, riders, clock)]));
    lane.forEach((vehicle) => {
      const acceleration = accelerations.get(vehicle)!;
      const speed = Math.max(vehicle.speed + acceleration * STEP_SECONDS, 0);
      vehicle.place += ((vehicle.speed + speed) / 2) * STEP_SECONDS;
      vehicle.speed = speed;
      vehicle.isBraking = acceleration < (vehicle.isBraking ? BRAKE_LIGHT_OFF : BRAKE_LIGHT_ON);
      if (vehicle.place >= drivenLength(this.road)) vehicle.isOnRoad = false;
    });
  }

  /** Follows the Intelligent Driver Model of Treiber et al. 2000 behind whatever is in the way. */
  private accelerationOf(
    vehicle: Vehicle, inOrder: readonly Vehicle[], index: number, riders: readonly RoadUser[], clock: number,
  ): number {
    const { acceleration, length, width } = KINDS[vehicle.kind];
    const { place, speed, direction } = vehicle;
    let wanted = Math.min((this.freeSpeed(vehicle) - speed) / SPEED_RESPONSE_SECONDS, acceleration);
    const keepBehind = (ahead: number, halfLength: number, otherSpeed: number) => {
      if (ahead <= 0 || ahead > SIGHT) return;
      const gap = Math.max(ahead - length / 2 - halfLength, 0.1);
      const closing = (speed * (speed - otherSpeed)) / (2 * Math.sqrt(acceleration * COMFORTABLE_BRAKING));
      const wantedGap = STANDING_GAP + Math.max(speed * HEADWAY_SECONDS + closing, 0);
      wanted = Math.min(wanted, acceleration * (1 - (wantedGap / gap) ** 2));
    };
    for (let next = index + 1; next < inOrder.length; next++) {
      const other = inOrder[next]!;
      if (other.place - place > SIGHT) break;
      keepBehind(other.place - place, KINDS[other.kind].length / 2, other.speed);
    }
    for (const { vehicle: big } of this.overtakers) {
      if (!big.isOnRoad || Math.abs(big.d - vehicle.d) >= (width + KINDS[big.kind].width) / 2) continue;
      const bigS = alongRoad(this.road, big.direction, big.place);
      keepBehind(placeOf(this.road, direction, bigS) - place, KINDS[big.kind].length / 2, big.speed * direction);
    }
    for (const scooter of this.convoy.vehicles) {
      if (!scooter.isOnRoad || Math.abs(scooter.d - vehicle.d) >= (width + KINDS.scooter.width) / 2) continue;
      const scooterS = alongRoad(this.road, scooter.direction, scooter.place);
      keepBehind(placeOf(this.road, direction, scooterS) - place, KINDS.scooter.length / 2, scooter.speed * direction);
    }
    if (this.putu.isOnTarmac && Math.abs(this.putu.d - vehicle.d) < width / 2 + PUTU_HALF_D + 0.35) {
      const ahead = placeOf(this.road, direction, this.putu.s) - place;
      const gap = ahead - length / 2 - PUTU_HALF_S;
      if (gap > 0 && (speed <= 6 || speed * speed <= 2 * gap * LIGHT_BRAKING)) {
        const before = wanted;
        keepBehind(ahead, PUTU_HALF_S, 0);
        wanted = Math.max(wanted, Math.min(before, -LIGHT_BRAKING));
      }
    }
    for (const rider of riders) {
      if (Math.abs(rider.d - vehicle.d) > width / 2 + (rider.isDown ? SIDE_ROOM_WHEN_DOWN : SIDE_ROOM)) continue;
      keepBehind(placeOf(this.road, direction, rider.s) - place, RIDER_HALF_LENGTH, rider.speed * direction);
    }
    const front = alongRoad(this.road, direction, place) + (direction * length) / 2;
    const line = lineToStopAt(this.road, clock, direction, front, speed, LIGHT_BRAKING);
    // As behind something standing just far enough past the line that the front stops on it.
    if (line !== null) keepBehind(line + STANDING_GAP + length / 2, 0, 0);
    return Math.max(wanted, -HARDEST_BRAKING);
  }

  private putuBlockers(): Obstacle[] {
    if (!this.putu.isOnTarmac) return [];
    const { s, d } = this.putu;
    return [{ s, d, speed: 0, halfLength: PUTU_HALF_S, halfWidth: PUTU_HALF_D, room: BESIDE_PUTU, isRider: false }];
  }

  private enter(vehicle: Vehicle, riders: readonly RoadUser[]): void {
    const { direction } = vehicle;
    const lane = this.vehicles.filter((other) => other.isOnRoad && other.direction === direction);
    for (let place = 0; place < drivenLength(this.road) - OUT_OF_SIGHT; place += ENTRY_SEARCH_STEP) {
      const s = alongRoad(this.road, direction, place);
      if (riders.some((rider) => Math.abs(rider.s - s) < OUT_OF_SIGHT)) continue;
      if (lane.some((other) => Math.abs(other.place - place) < ENTRY_HEADWAY)) continue;
      if (this.overtakers.some((one) => one.vehicle.isOnRoad && Math.abs(one.s - s) < ENTRY_HEADWAY)) continue;
      if (this.convoy.vehicles.some((scooter) => scooter.isOnRoad && Math.abs(this.convoy.sOf(scooter) - s) < ENTRY_HEADWAY)) continue;
      Object.assign(vehicle, { place, drift: 0, isOnRoad: true, isBraking: false });
      vehicle.speed = this.freeSpeed(vehicle);
      return;
    }
  }
}
