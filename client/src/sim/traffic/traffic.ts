import type { Road } from "../road/road";
import { Bus, BUS_ROUTES } from "./bus";
import { createFleet, KINDS, type Vehicle, type VehicleKind } from "./fleet";

const STEP_SECONDS = 1 / 60;
const HARDEST_BRAKING = 8;
const COMFORTABLE_BRAKING = 2;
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
  private readonly limits: Record<VehicleKind, Record<1 | -1, Float64Array>>;
  private leftoverSeconds = 0;

  constructor(private readonly road: Road, seed: string) {
    const limitsOf = (kind: VehicleKind) => ({
      1: speedLimits(road, KINDS[kind].bendComfort, 1),
      [-1]: speedLimits(road, KINDS[kind].bendComfort, -1),
    }) as Record<1 | -1, Float64Array>;
    const truckLimits = limitsOf("truck");
    this.limits = { angkot: limitsOf("angkot"), truck: truckLimits, boxTruck: truckLimits, motorbike: limitsOf("motorbike"), bus: limitsOf("bus") };
    this.vehicles = createFleet(road, seed);
    this.bus = BUS_ROUTES.includes(road.route.id) ? new Bus(road, seed) : null;
    for (const vehicle of this.vehicles) vehicle.speed = this.freeSpeed(vehicle);
  }

  /** Every vehicle that can be seen and hit: the fleet, then the bus. */
  get everyVehicle(): readonly Vehicle[] {
    return this.bus ? [...this.vehicles, this.bus.vehicle] : this.vehicles;
  }

  /** Where a vehicle is drawn and can be hit, in metres along the road. */
  shownAt({ direction, place, speed, drift }: Vehicle): number {
    const shown = Math.min(Math.max(place + speed * this.leftoverSeconds + drift, 0), drivenLength(this.road));
    return alongRoad(this.road, direction, shown);
  }

  /** Vehicles that reached the end come back in only when `letsIn` is true. */
  update(seconds: number, riders: readonly RoadUser[], letsIn: boolean): void {
    this.leftoverSeconds += seconds;
    while (this.leftoverSeconds >= STEP_SECONDS) {
      for (const direction of DIRECTIONS) this.drive(direction, riders);
      this.bus?.step(STEP_SECONDS, riders, this.vehicles, letsIn);
      for (const vehicle of this.vehicles) this.bus?.moveOver(STEP_SECONDS, vehicle, riders);
      this.leftoverSeconds -= STEP_SECONDS;
    }
    const driftLeft = Math.exp(-seconds / DRIFT_FADE_SECONDS);
    for (const vehicle of this.everyVehicle) vehicle.drift *= driftLeft;
    if (letsIn) for (const vehicle of this.vehicles) if (!vehicle.isOnRoad) this.enter(vehicle, riders);
  }

  /** Takes over what another phone says. A place of null means the vehicle is off the road. */
  correct(index: number, place: number | null, speed: number): void {
    const vehicle = this.vehicles[index]!;
    if (place === null) {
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
    return fastest;
  }

  private freeSpeed({ kind, direction, place, speed, cruise }: Vehicle): number {
    const limits = this.limits[kind][direction];
    const soon = Math.min(Math.floor(place + speed * SPEED_RESPONSE_SECONDS), limits.length - 1);
    return Math.min(cruise, limits[Math.floor(place)]!, limits[soon]!);
  }

  private drive(direction: 1 | -1, riders: readonly RoadUser[]): void {
    const lane = this.vehicles.filter((vehicle) => vehicle.direction === direction && vehicle.isOnRoad);
    const accelerations = lane.map((vehicle) => this.accelerationOf(vehicle, lane, riders));
    lane.forEach((vehicle, index) => {
      const acceleration = accelerations[index]!;
      const speed = Math.max(vehicle.speed + acceleration * STEP_SECONDS, 0);
      vehicle.place += ((vehicle.speed + speed) / 2) * STEP_SECONDS;
      vehicle.speed = speed;
      vehicle.isBraking = acceleration < (vehicle.isBraking ? BRAKE_LIGHT_OFF : BRAKE_LIGHT_ON);
      if (vehicle.place >= drivenLength(this.road)) vehicle.isOnRoad = false;
    });
  }

  /** Follows the Intelligent Driver Model of Treiber et al. 2000 behind whatever is in the way. */
  private accelerationOf(vehicle: Vehicle, lane: readonly Vehicle[], riders: readonly RoadUser[]): number {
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
    for (const other of lane) if (other !== vehicle) keepBehind(other.place - place, KINDS[other.kind].length / 2, other.speed);
    const bus = this.bus?.vehicle;
    if (bus?.isOnRoad && Math.abs(bus.d - vehicle.d) < (width + KINDS.bus.width) / 2) {
      const busS = alongRoad(this.road, bus.direction, bus.place);
      keepBehind(placeOf(this.road, direction, busS) - place, KINDS.bus.length / 2, bus.speed * direction);
    }
    for (const rider of riders) {
      if (Math.abs(rider.d - vehicle.d) > width / 2 + (rider.isDown ? SIDE_ROOM_WHEN_DOWN : SIDE_ROOM)) continue;
      keepBehind(placeOf(this.road, direction, rider.s) - place, RIDER_HALF_LENGTH, rider.speed * direction);
    }
    return Math.max(wanted, -HARDEST_BRAKING);
  }

  private enter(vehicle: Vehicle, riders: readonly RoadUser[]): void {
    const { direction } = vehicle;
    const lane = this.vehicles.filter((other) => other.isOnRoad && other.direction === direction);
    for (let place = 0; place < drivenLength(this.road) - OUT_OF_SIGHT; place += ENTRY_SEARCH_STEP) {
      const s = alongRoad(this.road, direction, place);
      if (riders.some((rider) => Math.abs(rider.s - s) < OUT_OF_SIGHT)) continue;
      if (lane.some((other) => Math.abs(other.place - place) < ENTRY_HEADWAY)) continue;
      if (this.bus?.vehicle.isOnRoad && Math.abs(this.bus.s - s) < ENTRY_HEADWAY) continue;
      Object.assign(vehicle, { place, drift: 0, isOnRoad: true, isBraking: false });
      vehicle.speed = this.freeSpeed(vehicle);
      return;
    }
  }
}
