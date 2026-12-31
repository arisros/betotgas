import { BARRIER_OFFSET, type Road } from "../road/road";
import { KINDS, randomFrom, type Vehicle } from "./fleet";
import type { RoadUser } from "./traffic";

/** The bus only runs the East Java roads. */
export const BUS_ROUTES: readonly string[] = ["selorejo", "pujon", "lawu"];
/** Faster than any bike, so a fast rider is caught too. Metres per second. */
export const FASTEST_BUS = 42;

/** Metres from the centre line to the middle of the bus while it overtakes. */
const PASSING_LINE = 0.65;
/** Past the finish it keeps to the middle, clear of the bikes parked on the verge. */
const PARKING_LINE = 0;
const PARKING_FROM = -20;
/** Metres per second sideways. */
const STEER = 2;
const ACCELERATION = 4;
const HARDEST_BRAKING = 9;
const PLANNED_BRAKING = 5;
const STANDING_GAP = 3;
const HEADWAY_SECONDS = 0.3;
const RIDER_HALF_LENGTH = 0.95;
const RIDER_HALF_WIDTH = 0.32;
/** Room to the side before the bus goes past. A rider who lies down gets more. */
const BESIDE_RIDER = 0.25;
const BESIDE_DOWN_RIDER = 1;
const BESIDE_VEHICLE = 0.1;
/** It pulls out from this far behind, plus what it needs to lose its speed. */
const PULL_OUT_AT = 35;
const PULL_OUT_BRAKING = 4;
const CUT_IN_AFTER = 8;
/** A rider farther right than this has left the bus its own lane to go by in. Nearer the middle it waits. */
const UNDERTAKE_FROM = 1.3;

const EASY_SPEED = 24;
const SLOWEST_CHASE = 20;
const FAR_BEHIND = 90;
const CLOSING_FAR = 14;
const CLOSING_NEAR = 7;
const PULLING_AWAY = 8;

/** Fog hides a vehicle from this far, so nobody sees it come or go. */
const OUT_OF_SIGHT = 220;
/** At the start the road is shorter than that, and the bus comes out of the bend. */
const NEAREST_ENTRY = 150;
const LOST_BEHIND = 600;
const ENTRY_ROOM = 25;
const FIRST_WAIT = { least: 10, spread: 8 };
const NEXT_WAIT = { least: 50, spread: 40 };

/** How far ahead of the bus a rider may be to get the horn and the headlights. */
const WARNING_REACH = 75;

/** Drivers ahead of the bus move over this far, towards their verge. */
const MOVE_OVER = 1.25;
const MOVE_OVER_PER_SECOND = 1.6;
const MOVE_OVER_AHEAD = 150;

/** Something the bus must not drive into. */
interface Obstacle {
  /** Middle, in metres along the road. */
  s: number;
  d: number;
  /** Along the road, negative when it comes towards the bus. */
  speed: number;
  halfLength: number;
  halfWidth: number;
  room: number;
  isRider: boolean;
}

const obstacleOfRider = ({ s, d, speed, isDown }: RoadUser): Obstacle => ({
  s, d, speed, halfLength: RIDER_HALF_LENGTH, halfWidth: RIDER_HALF_WIDTH, room: isDown ? BESIDE_DOWN_RIDER : BESIDE_RIDER, isRider: true,
});

const obstacleOfVehicle = (road: Road, { kind, direction, d, place, speed }: Vehicle): Obstacle => ({
  s: direction > 0 ? road.start + place : road.end - place,
  d, speed: speed * direction,
  halfLength: KINDS[kind].length / 2, halfWidth: KINDS[kind].width / 2, room: BESIDE_VEHICLE, isRider: false,
});

/** Whether a rider this far along gets the long horn and the flashing headlights from a bus at `busS`. */
export function warns(busS: number, riderS: number): boolean {
  const ahead = riderS - busS;
  return ahead > 0 && ahead < WARNING_REACH;
}

const halfLength = KINDS.bus.length / 2;
const halfWidth = KINDS.bus.width / 2;
const reachOf = (other: Obstacle) => halfWidth + other.halfWidth + other.room;

/** A big intercity bus that comes up from behind, pulls out and overtakes. */
export class Bus {
  readonly vehicle: Vehicle;
  private waitSeconds: number;
  private readonly random: () => number;

  constructor(private readonly road: Road, seed: string) {
    this.random = randomFrom(`${seed}/bus`);
    this.waitSeconds = FIRST_WAIT.least + this.random() * FIRST_WAIT.spread;
    this.vehicle = {
      kind: "bus", direction: 1, d: -KINDS.bus.laneOffset, cruise: EASY_SPEED, look: 0, sticker: 0, place: 0, speed: 0,
      isBraking: false, isOnRoad: false, drift: 0,
    };
  }

  /** In metres along the road. */
  get s(): number {
    return this.road.start + this.vehicle.place;
  }

  /** One step of driving. It only sets out when `letsIn` is true. */
  step(seconds: number, riders: readonly RoadUser[], vehicles: readonly Vehicle[], letsIn: boolean): void {
    if (riders.length === 0 && !this.vehicle.isOnRoad) return;
    if (!this.vehicle.isOnRoad) {
      this.waitSeconds -= seconds;
      if (letsIn && this.waitSeconds <= 0) this.enter(riders, vehicles);
      return;
    }
    const others = [
      ...riders.map(obstacleOfRider),
      ...vehicles.filter(({ isOnRoad }) => isOnRoad).map((vehicle) => obstacleOfVehicle(this.road, vehicle)),
    ];
    const line = this.lineFor(others);
    this.drive(seconds, riders, others, line);
    this.steer(seconds, others, line);
    if (this.isGone(riders)) this.leave();
  }

  /** Takes over what another phone says. A place of null means the bus is off the road. */
  correct(place: number | null, speed: number, d: number, jumpDistance: number): void {
    const { vehicle } = this;
    if (place === null) {
      if (vehicle.isOnRoad) this.leave();
      return;
    }
    const drift = vehicle.place + vehicle.drift - place;
    vehicle.drift = vehicle.isOnRoad && Math.abs(drift) < jumpDistance ? drift : 0;
    Object.assign(vehicle, { place, speed, d, isOnRoad: true });
  }

  /** Where another driver wants to be, in metres from the centre line. */
  moveOver(seconds: number, vehicle: Vehicle, riders: readonly RoadUser[]): void {
    const { kind, direction } = vehicle;
    const { laneOffset, length, width } = KINDS[kind];
    // Nearly every step the bus is away and there is nothing to work out.
    if (!this.vehicle.isOnRoad && vehicle.d === -direction * laneOffset) return;
    const other = obstacleOfVehicle(this.road, vehicle);
    const ahead = other.s - this.s;
    const behind = halfLength + other.halfLength + (direction > 0 ? 2 : 10);
    const isInTheWay = this.vehicle.isOnRoad && ahead > -behind && ahead < MOVE_OVER_AHEAD;
    const offset = isInTheWay ? Math.min(laneOffset + MOVE_OVER, BARRIER_OFFSET - width / 2 - 0.2) : laneOffset;
    const change = -direction * offset - vehicle.d;
    if (change === 0) return;
    const d = vehicle.d + Math.sign(change) * Math.min(Math.abs(change), MOVE_OVER_PER_SECOND * seconds);
    const near = [...riders.map(obstacleOfRider)];
    if (this.vehicle.isOnRoad) near.push(obstacleOfVehicle(this.road, this.vehicle));
    const isBlocked = near.some((one) =>
      Math.abs(one.s - other.s) < one.halfLength + length / 2 + 1 &&
      Math.abs(one.d - d) < one.halfWidth + width / 2 + BESIDE_VEHICLE && Math.abs(one.d - d) < Math.abs(one.d - vehicle.d));
    if (!isBlocked) vehicle.d = d;
  }

  /** Out to pass while anything is close ahead or alongside, and back to its own lane after. */
  private lineFor(others: readonly Obstacle[]): number {
    if (this.s > this.road.length + PARKING_FROM) return PARKING_LINE;
    const home = -KINDS.bus.laneOffset;
    const isPassing = others.some((other) => {
      if (other.isRider ? other.d >= UNDERTAKE_FROM : Math.abs(other.d - home) >= reachOf(other)) return false;
      const ahead = other.s - this.s;
      const closing = Math.max(this.vehicle.speed - other.speed, 0);
      const range = halfLength + other.halfLength + PULL_OUT_AT + closing ** 2 / (2 * PULL_OUT_BRAKING);
      return ahead < range && ahead > -(halfLength + other.halfLength + CUT_IN_AFTER);
    });
    return isPassing ? PASSING_LINE : home;
  }

  private wantedSpeed(riders: readonly RoadUser[]): number {
    const rear = this.s - halfLength;
    let next: RoadUser | null = null;
    for (const rider of riders) {
      if (rider.s + RIDER_HALF_LENGTH + CUT_IN_AFTER < rear) continue;
      if (!next || rider.s < next.s) next = rider;
    }
    const bend = Math.abs(this.road.at(this.s + this.vehicle.speed).curvature);
    const forBend = Math.sqrt(KINDS.bus.bendComfort / Math.max(bend, 1e-4));
    if (!next) return Math.min(EASY_SPEED, forBend);
    const gap = next.s - this.s;
    const closing = gap > FAR_BEHIND ? CLOSING_FAR : gap > 0 ? CLOSING_NEAR : PULLING_AWAY;
    const chase = Math.max(next.speed + closing, SLOWEST_CHASE);
    // It takes a bend as fast as the rider it chases, or a fast rider would never be caught.
    return Math.min(chase, Math.max(forBend, next.speed + closing), FASTEST_BUS);
  }

  private drive(seconds: number, riders: readonly RoadUser[], others: readonly Obstacle[], line: number): void {
    const { vehicle } = this;
    let acceleration = Math.min((this.wantedSpeed(riders) - vehicle.speed) / 0.5, ACCELERATION);
    for (const other of others) {
      const ahead = other.s - this.s;
      // Everything between here and the line it is steering for counts as in the way.
      const reach = reachOf(other);
      if (ahead <= 0 || other.d <= Math.min(vehicle.d, line) - reach || other.d >= Math.max(vehicle.d, line) + reach) continue;
      const gap = ahead - halfLength - other.halfLength - STANDING_GAP - HEADWAY_SECONDS * Math.abs(other.speed);
      const safe = Math.max(other.speed, 0) + Math.sqrt(2 * PLANNED_BRAKING * Math.max(gap, 0));
      acceleration = Math.min(acceleration, (safe - vehicle.speed) / 0.25);
    }
    acceleration = Math.max(acceleration, -HARDEST_BRAKING);
    const speed = Math.max(vehicle.speed + acceleration * seconds, 0);
    vehicle.place += ((vehicle.speed + speed) / 2) * seconds;
    vehicle.speed = speed;
    vehicle.isBraking = acceleration < (vehicle.isBraking ? -0.2 : -0.8);
  }

  /** Never sideways into something that is alongside. */
  private steer(seconds: number, others: readonly Obstacle[], line: number): void {
    const { vehicle } = this;
    const d = vehicle.d + Math.sign(line - vehicle.d) * Math.min(Math.abs(line - vehicle.d), STEER * seconds);
    const isBlocked = others.some((other) =>
      Math.abs(other.s - this.s) < halfLength + other.halfLength + 1 &&
      Math.abs(other.d - d) < reachOf(other) && Math.abs(other.d - d) < Math.abs(other.d - vehicle.d));
    if (!isBlocked) vehicle.d = d;
  }

  private enter(riders: readonly RoadUser[], vehicles: readonly Vehicle[]): void {
    const rearmost = Math.min(...riders.map((rider) => rider.s));
    const s = Math.max(rearmost - OUT_OF_SIGHT, this.road.start);
    if (rearmost - s < NEAREST_ENTRY) return;
    const place = s - this.road.start;
    const isTaken = vehicles.some((other) =>
      other.isOnRoad && Math.abs(obstacleOfVehicle(this.road, other).s - s) < ENTRY_ROOM);
    if (isTaken) return;
    const rider = riders.find((one) => one.s === rearmost)!;
    const speed = Math.min(Math.max(rider.speed + CLOSING_NEAR, SLOWEST_CHASE), FASTEST_BUS);
    Object.assign(this.vehicle, { place, speed, d: -KINDS.bus.laneOffset, drift: 0, isOnRoad: true, isBraking: false });
  }

  private isGone(riders: readonly RoadUser[]): boolean {
    if (this.vehicle.place >= this.road.end - this.road.start) return true;
    if (riders.length === 0) return false;
    return riders.every((rider) => this.s - rider.s > OUT_OF_SIGHT) || riders.every((rider) => rider.s - this.s > LOST_BEHIND);
  }

  private leave(): void {
    this.vehicle.isOnRoad = false;
    this.waitSeconds = NEXT_WAIT.least + this.random() * NEXT_WAIT.spread;
  }
}
