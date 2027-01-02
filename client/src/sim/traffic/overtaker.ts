import { BARRIER_OFFSET, type Road } from "../road/road";
import { KINDS, type Vehicle, type VehicleKind } from "./fleet";
import { glide } from "./sideways";
import { lineToStopAt } from "./signals";
import type { RoadUser } from "./traffic";

/** Past the finish it keeps to the middle, clear of the bikes parked on the verge. */
const PARKING_LINE = 0;
const PARKING_FROM = -20;
const HARDEST_BRAKING = 9;
const PLANNED_BRAKING = 5;
/** It aims this far before a stop line, as it is late to slow down. */
const SHORT_OF_LINE = 1;
/** From flat out it still clears the line before the yellow ends. */
const LIGHT_BRAKING = 8;
const STANDING_GAP = 3;
const HEADWAY_SECONDS = 0.3;
const RIDER_HALF_LENGTH = 0.95;
const RIDER_HALF_WIDTH = 0.32;
/** Room to the side before it goes past. A rider who lies down gets more. */
const BESIDE_RIDER = 0.25;
const BESIDE_DOWN_RIDER = 1;
const BESIDE_VEHICLE = 0.1;
/** It pulls out from this far behind, plus what it needs to lose its speed. */
const PULL_OUT_BRAKING = 4;
/** A rider farther right than this has left it its own lane to go by in. Nearer the middle it waits. */
const UNDERTAKE_FROM = 1.3;

const FAR_BEHIND = 90;

/** Fog hides a vehicle from this far, so nobody sees it come or go. */
const OUT_OF_SIGHT = 220;
/** At the start the road is shorter than that, and it comes out of the bend. */
const NEAREST_ENTRY = 150;
const LOST_BEHIND = 600;
const ENTRY_ROOM = 25;

/** An overtaker is in a hurry, so it swerves more sharply. Metres per second squared. */
const SHARP = 12;
/** Drivers ahead of an overtaker move over this far, towards their verge. */
const MOVE_OVER = 1.25;
const MOVE_OVER_PER_SECOND = 1.2;
const MOVE_OVER_AHEAD = 150;

/** How one kind of overtaker drives. */
export interface DrivingStyle {
  kind: VehicleKind;
  /** Metres per second. */
  fastest: number;
  /** Metres from the centre line to its middle while it overtakes. */
  passingLine: number;
  /** Metres per second sideways. */
  steer: number;
  acceleration: number;
  pullOutAt: number;
  cutInAfter: number;
  easySpeed: number;
  slowestChase: number;
  closingFar: number;
  closingNear: number;
  pullingAway: number;
}

/** Something an overtaker must not drive into. */
export interface Obstacle {
  /** Middle, in metres along the road. */
  s: number;
  d: number;
  /** Along the road, negative when it comes towards the overtaker. */
  speed: number;
  halfLength: number;
  halfWidth: number;
  room: number;
  isRider: boolean;
}

const obstacleOfRider = ({ s, d, speed, isDown }: RoadUser): Obstacle => ({
  s, d, speed, halfLength: RIDER_HALF_LENGTH, halfWidth: RIDER_HALF_WIDTH, room: isDown ? BESIDE_DOWN_RIDER : BESIDE_RIDER, isRider: true,
});

export const obstacleOfVehicle = (road: Road, { kind, direction, d, place, speed }: Vehicle): Obstacle => ({
  s: direction > 0 ? road.start + place : road.end - place,
  d, speed: speed * direction,
  halfLength: KINDS[kind].length / 2, halfWidth: KINDS[kind].width / 2, room: BESIDE_VEHICLE, isRider: false,
});

/** A vehicle that comes up from behind, pulls out and overtakes. */
export abstract class Overtaker {
  readonly vehicle: Vehicle;
  protected waitSeconds = 0;

  constructor(protected readonly road: Road, private readonly style: DrivingStyle) {
    this.vehicle = {
      kind: style.kind, direction: 1, d: -KINDS[style.kind].laneOffset, cruise: style.easySpeed, look: 0, sticker: 0,
      place: 0, speed: 0, isBraking: false, isOnRoad: false, sideSpeed: 0, drift: 0,
    };
  }

  /** In metres along the road. */
  get s(): number {
    return this.road.start + this.vehicle.place;
  }

  /** One step of driving. It only sets out when `letsIn` is true. `vehicles` may hold its own. */
  step(seconds: number, riders: readonly RoadUser[], vehicles: readonly Vehicle[], letsIn: boolean, clock: number,
    blockers: readonly Obstacle[] = []): void {
    if (riders.length === 0 && !this.vehicle.isOnRoad) return;
    if (!this.vehicle.isOnRoad) {
      if (!this.mayWait(riders)) return;
      this.waitSeconds -= seconds;
      if (letsIn && this.waitSeconds <= 0) this.enter(riders, vehicles);
      return;
    }
    const others = [
      ...riders.map(obstacleOfRider),
      ...vehicles.filter((other) => other.isOnRoad && other !== this.vehicle).map((vehicle) => obstacleOfVehicle(this.road, vehicle)),
      ...blockers,
    ];
    const line = this.lineFor(others);
    this.drive(seconds, riders, others, line, clock);
    this.steer(seconds, others, line);
    if (this.isGone(riders)) this.leave();
  }

  /** Takes over what another phone says. A place of null means it is off the road. */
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

  /** Whether the driver of `other` has this one coming and should be out of its way. */
  isComingFor(other: { s: number; direction: 1 | -1; halfLength: number }): boolean {
    const ahead = other.s - this.s;
    const behind = this.halfLength + other.halfLength + (other.direction > 0 ? 2 : 10);
    return this.vehicle.isOnRoad && ahead > -behind && ahead < MOVE_OVER_AHEAD;
  }

  private get halfLength(): number {
    return KINDS[this.style.kind].length / 2;
  }

  private reachOf(other: Obstacle): number {
    return KINDS[this.style.kind].width / 2 + other.halfWidth + other.room;
  }

  /** Out to pass while anything is close ahead or alongside, and back to its own lane after. */
  private lineFor(others: readonly Obstacle[]): number {
    if (this.s > this.road.length + PARKING_FROM) return PARKING_LINE;
    const home = -KINDS[this.style.kind].laneOffset;
    const { pullOutAt, cutInAfter, passingLine } = this.style;
    const { halfLength } = this;
    const isPassing = others.some((other) => {
      if (other.isRider ? other.d >= UNDERTAKE_FROM : Math.abs(other.d - home) >= this.reachOf(other)) return false;
      const ahead = other.s - this.s;
      const closing = Math.max(this.vehicle.speed - other.speed, 0);
      const range = halfLength + other.halfLength + pullOutAt + closing ** 2 / (2 * PULL_OUT_BRAKING);
      return ahead < range && ahead > -(halfLength + other.halfLength + cutInAfter);
    });
    return isPassing ? passingLine : home;
  }

  protected wantedSpeed(riders: readonly RoadUser[]): number {
    const { cutInAfter, easySpeed, slowestChase, closingFar, closingNear, pullingAway, fastest } = this.style;
    const rear = this.s - this.halfLength;
    let next: RoadUser | null = null;
    for (const rider of riders) {
      if (rider.s + RIDER_HALF_LENGTH + cutInAfter < rear) continue;
      if (!next || rider.s < next.s) next = rider;
    }
    const bend = Math.abs(this.road.at(this.s + this.vehicle.speed).curvature);
    const forBend = Math.sqrt(KINDS[this.style.kind].bendComfort / Math.max(bend, 1e-4));
    if (!next) return Math.min(easySpeed, forBend);
    const gap = next.s - this.s;
    const closing = gap > FAR_BEHIND ? closingFar : gap > 0 ? closingNear : pullingAway;
    const chase = Math.max(next.speed + closing, slowestChase);
    // It takes a bend as fast as the rider it chases, or a fast rider would never be caught.
    return Math.min(chase, Math.max(forBend, next.speed + closing), fastest);
  }

  private drive(seconds: number, riders: readonly RoadUser[], others: readonly Obstacle[], line: number, clock: number): void {
    const { vehicle } = this;
    let acceleration = Math.min((this.wantedSpeed(riders) - vehicle.speed) / 0.5, this.style.acceleration);
    for (const other of others) {
      const ahead = other.s - this.s;
      // Everything between here and the line it is steering for counts as in the way.
      const reach = this.reachOf(other);
      if (ahead <= 0 || other.d <= Math.min(vehicle.d, line) - reach || other.d >= Math.max(vehicle.d, line) + reach) continue;
      const gap = ahead - this.halfLength - other.halfLength - STANDING_GAP - HEADWAY_SECONDS * Math.abs(other.speed);
      const safe = Math.max(other.speed, 0) + Math.sqrt(2 * PLANNED_BRAKING * Math.max(gap, 0));
      acceleration = Math.min(acceleration, (safe - vehicle.speed) / 0.25);
    }
    const stopIn = lineToStopAt(this.road, clock, 1, this.s + this.halfLength, vehicle.speed, LIGHT_BRAKING);
    if (stopIn !== null) acceleration = Math.min(acceleration, (Math.sqrt(2 * PLANNED_BRAKING * Math.max(stopIn - SHORT_OF_LINE, 0)) - vehicle.speed) / 0.25);
    acceleration = Math.max(acceleration, -HARDEST_BRAKING);
    const speed = Math.max(vehicle.speed + acceleration * seconds, 0);
    vehicle.place += ((vehicle.speed + speed) / 2) * seconds;
    vehicle.speed = speed;
    vehicle.isBraking = acceleration < (vehicle.isBraking ? -0.2 : -0.8);
  }

  /** Never sideways into something that is alongside. */
  private steer(seconds: number, others: readonly Obstacle[], line: number): void {
    const { vehicle } = this;
    const { d, sideSpeed } = glide(vehicle, line, seconds, this.style.steer, SHARP);
    // Like a look in the mirror: it does not swing out just ahead of one that comes up faster.
    const roomFor = (other: Obstacle) => this.halfLength + other.halfLength + 1 +
      (other.isRider || other.s >= this.s ? 0 : Math.max(other.speed - vehicle.speed, 0) * 1);
    const isBlocked = others.some((other) =>
      Math.abs(other.s - this.s) < roomFor(other) &&
      Math.abs(other.d - d) < this.reachOf(other) && Math.abs(other.d - d) < Math.abs(other.d - vehicle.d));
    Object.assign(vehicle, isBlocked ? { sideSpeed: 0 } : { d, sideSpeed });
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
    const speed = Math.min(Math.max(rider.speed + this.style.closingNear, this.style.slowestChase), this.style.fastest);
    Object.assign(this.vehicle, { place, speed, d: -KINDS[this.style.kind].laneOffset, sideSpeed: 0, drift: 0, isOnRoad: true, isBraking: false });
  }

  protected isGone(riders: readonly RoadUser[]): boolean {
    if (this.vehicle.place >= this.road.end - this.road.start) return true;
    if (riders.length === 0) return false;
    return riders.every((rider) => this.s - rider.s > OUT_OF_SIGHT) || riders.every((rider) => rider.s - this.s > LOST_BEHIND);
  }

  /** Whether the wait to set out runs now. */
  protected mayWait(_riders: readonly RoadUser[]): boolean {
    return true;
  }

  protected leave(): void {
    this.vehicle.isOnRoad = false;
  }
}

/** Where another driver wants to be, in metres from the centre line, with these overtakers about. */
export function moveOver(
  road: Road, seconds: number, vehicle: Vehicle, riders: readonly RoadUser[], overtakers: readonly Overtaker[],
): void {
  const { kind, direction } = vehicle;
  const { laneOffset, length, width } = KINDS[kind];
  // Nearly every step they are all away and there is nothing to work out.
  if (vehicle.d === -direction * laneOffset && !overtakers.some((one) => one.vehicle.isOnRoad)) return;
  const other = obstacleOfVehicle(road, vehicle);
  const isInTheWay = overtakers.some((one) => one.isComingFor({ s: other.s, direction, halfLength: other.halfLength }));
  const offset = isInTheWay ? Math.min(laneOffset + MOVE_OVER, BARRIER_OFFSET - width / 2 - 0.2) : laneOffset;
  const line = -direction * offset;
  if (line === vehicle.d && vehicle.sideSpeed === 0) return;
  const { d, sideSpeed } = glide(vehicle, line, seconds, MOVE_OVER_PER_SECOND);
  const near = [...riders.map(obstacleOfRider)];
  for (const one of overtakers) if (one.vehicle.isOnRoad) near.push(obstacleOfVehicle(road, one.vehicle));
  const isBlocked = near.some((one) =>
    Math.abs(one.s - other.s) < one.halfLength + length / 2 + 1 &&
    Math.abs(one.d - d) < one.halfWidth + width / 2 + BESIDE_VEHICLE && Math.abs(one.d - d) < Math.abs(one.d - vehicle.d));
  Object.assign(vehicle, isBlocked ? { sideSpeed: 0 } : { d, sideSpeed });
}
