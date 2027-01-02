import type { Road } from "../road/road";
import { KINDS, randomFrom, type Vehicle } from "./fleet";
import { glide } from "./sideways";
import { lineToStopAt } from "./signals";
import type { RoadUser } from "./traffic";

/** Fastest speed a convoy scooter can reach while overtaking. Metres per second. */
export const FASTEST_CONVOY = 15;
/** Maximum scooters in one convoy. */
export const MAX_CONVOY_BIKES = 4;

/** Metres from the centre line in the left lane: noticeably right of lane centre, hugging the middle line. */
const HOME_LINE = -0.82;
/** Slight sideways stagger per scooter so the group feels casual and organic. */
const STAGGER_D = [0.08, -0.08, 0.10, -0.06] as const;
/** Metres across the centre line into the oncoming lane while overtaking on the right. */
const PASSING_LINE = 0.95;
/** Past the finish it stays away from bikes parked on the left verge. */
const PARKING_FROM = -25;
const PARKING_LINE = -0.5;

const GROUP_GAP = 6.2;
const CRUISE_SPEED = 9.2;
const OVERTAKE_BOOST = 2.4;
const STEER_SPEED = 1.4;
const ACCELERATION = 2.4;
const HARDEST_BRAKING = 8;
const PLANNED_BRAKING = 3.5;
/** It aims this far before a stop line, as it is late to slow down. */
const SHORT_OF_LINE = 1;
const LIGHT_BRAKING = 5;
const STANDING_GAP = 2.5;
const HEADWAY_SECONDS = 0.65;

const RIDER_HALF_LENGTH = 0.95;
const RIDER_HALF_WIDTH = 0.32;
const BESIDE_RIDER = 0.35;
const BESIDE_DOWN_RIDER = 1.0;
const BESIDE_VEHICLE = 0.18;

/** Seconds every scooter blinks its left turn signal before swinging right across the centre line. */
const SIGNAL_LEAD_SECONDS = 1.6;
/** Minimum seconds spent in the oncoming lane once clear, unless oncoming traffic forces a return. */
const OVERTAKE_HOLD_SECONDS = 4.5;
/** Cooldown before starting another right-side overtake. */
const OVERTAKE_COOLDOWN_SECONDS = 7;
/** Distance ahead to notice a slower vehicle in the left lane and decide to overtake. */
const PULL_OUT_AT = 55;
/** Rider distance behind the convoy that triggers the left-signal / right-overtake maneuver. */
const RIDER_TRIGGER_NEAR = 14;
const RIDER_TRIGGER_FAR = 90;
/** Minimum clear distance to oncoming traffic before pulling out or while staying in the right lane. */
const ONCOMING_CLEAR = 80;
const ONCOMING_RETREAT = 55;
/** Extra buffer behind an overtaken vehicle before merging back left. */
const CUT_IN_AFTER = 6;

/** Fog hides the convoy from this far ahead of the lead rider when entering, and behind when leaving. */
const OUT_OF_SIGHT = 220;
const NEAREST_ENTRY = 160;
const FINISH_MARGIN = 110;
const ENTRY_ROOM = 12;
const FIRST_WAIT = { least: 2, spread: 3 };
const NEXT_WAIT = { least: 38, spread: 28 };

type Phase = "cruising" | "signaling" | "overtaking" | "returning";

interface Obstacle {
  s: number;
  d: number;
  speed: number;
  halfLength: number;
  halfWidth: number;
  room: number;
  direction: 1 | -1;
  /** A bus or an SUV, which the convoy lets by. */
  isPushy?: boolean;
}

const halfLength = KINDS.scooter.length / 2;
const halfWidth = KINDS.scooter.width / 2;
const reachOf = (other: Obstacle) => halfWidth + other.halfWidth + other.room;

const obstacleOfRider = ({ s, d, speed, isDown }: RoadUser): Obstacle => ({
  s, d, speed, halfLength: RIDER_HALF_LENGTH, halfWidth: RIDER_HALF_WIDTH,
  room: isDown ? BESIDE_DOWN_RIDER : BESIDE_RIDER, direction: 1,
});

const obstacleOfVehicle = (road: Road, { kind, direction, d, place, speed }: Vehicle): Obstacle => ({
  s: direction > 0 ? road.start + place : road.end - place,
  d, speed: speed * direction,
  halfLength: KINDS[kind].length / 2, halfWidth: KINDS[kind].width / 2, room: BESIDE_VEHICLE, direction,
  isPushy: kind === "bus" || kind === "suv",
});

/** A lively group of 3-4 scooters riding ahead of the players that signals left before overtaking on the right. */
export class Convoy {
  readonly vehicles: Vehicle[];
  private phase: Phase = "cruising";
  private phaseSeconds = 0;
  private cooldownSeconds = 0;
  private waitSeconds: number;
  private readonly random: () => number;

  constructor(private readonly road: Road, seed: string) {
    this.random = randomFrom(`${seed}/convoy`);
    const count = this.random() < 0.5 ? 3 : 4;
    this.waitSeconds = FIRST_WAIT.least + this.random() * FIRST_WAIT.spread;
    this.vehicles = Array.from({ length: count }, (_, index) => ({
      kind: "scooter", direction: 1, d: this.homeD(index), cruise: CRUISE_SPEED,
      look: (index + 0.5) / MAX_CONVOY_BIKES, sticker: 0, place: 0, speed: 0,
      isBraking: false, isOnRoad: false, sideSpeed: 0, drift: 0,
    }));
  }

  /** True while every scooter in the convoy has its left turn signal blinking. */
  get isSignalingLeft(): boolean {
    return this.isOnRoad && (this.phase === "signaling" || this.phase === "overtaking");
  }

  get isOnRoad(): boolean {
    return this.vehicles.some((vehicle) => vehicle.isOnRoad);
  }

  /** Position of one convoy scooter along the road, in metres. */
  sOf(vehicle: Vehicle): number {
    return this.road.start + vehicle.place;
  }

  step(seconds: number, riders: readonly RoadUser[], otherVehicles: readonly Vehicle[], letsIn: boolean, clock: number): void {
    if (riders.length === 0 && !this.isOnRoad) return;
    if (!this.isOnRoad) {
      this.waitSeconds -= seconds;
      if (letsIn && this.waitSeconds <= 0) this.enter(riders, otherVehicles);
      return;
    }

    const activeOthers = otherVehicles
      .filter(({ isOnRoad }) => isOnRoad)
      .map((vehicle) => obstacleOfVehicle(this.road, vehicle));
    const riderObstacles = riders.map(obstacleOfRider);
    const allExternal = [...riderObstacles, ...activeOthers];

    this.updatePhase(seconds, riders, activeOthers);

    this.vehicles.forEach((vehicle, index) => {
      if (!vehicle.isOnRoad) return;
      const peers = this.vehicles
        .filter((peer) => peer !== vehicle && peer.isOnRoad)
        .map((peer) => obstacleOfVehicle(this.road, peer));
      const others = [...allExternal, ...peers];
      const line = this.targetD(index, vehicle);
      this.drive(seconds, index, vehicle, others, line, clock);
      this.steer(seconds, vehicle, others, line);
    });

    if (this.isGone(riders)) this.leave();
  }

  /** Takes over positions and signal state sent by the room's traffic leader. */
  correct(states: readonly (readonly [number, number, number])[] | null, isSignalingLeft: boolean, jumpDistance: number): void {
    if (states === null) {
      if (this.isOnRoad) this.leave();
      return;
    }
    this.vehicles.forEach((vehicle, index) => {
      const state = states[index];
      if (!state) {
        vehicle.isOnRoad = false;
        return;
      }
      const [place, speed, d] = state;
      const drift = vehicle.place + vehicle.drift - place;
      vehicle.drift = vehicle.isOnRoad && Math.abs(drift) < jumpDistance ? drift : 0;
      Object.assign(vehicle, { place, speed, d, isOnRoad: true });
    });
    const isOut = this.phase === "signaling" || this.phase === "overtaking";
    // It blinks for a while before it swings out here too, as the sender may only be blinking.
    if (isSignalingLeft !== isOut) {
      this.phase = isSignalingLeft ? "signaling" : "returning";
      this.phaseSeconds = 0;
    }
  }

  private homeD(index: number): number {
    return HOME_LINE + STAGGER_D[index % STAGGER_D.length]!;
  }

  private passingD(index: number): number {
    return PASSING_LINE + STAGGER_D[index % STAGGER_D.length]!;
  }

  private targetD(index: number, vehicle: Vehicle): number {
    if (this.sOf(vehicle) > this.road.length + PARKING_FROM) return PARKING_LINE;
    if (this.phase === "overtaking") {
      // Scooters swing out into the oncoming lane one right after the other while all blink left.
      if (this.phaseSeconds >= index * 0.28) return this.passingD(index);
    }
    return this.homeD(index);
  }

  private updatePhase(seconds: number, riders: readonly RoadUser[], otherVehicles: readonly Obstacle[]): void {
    this.phaseSeconds += seconds;
    this.cooldownSeconds = Math.max(this.cooldownSeconds - seconds, 0);

    const active = this.vehicles.filter((vehicle) => vehicle.isOnRoad);
    if (active.length === 0) return;
    const frontS = Math.max(...active.map((vehicle) => this.sOf(vehicle)));
    const rearS = Math.min(...active.map((vehicle) => this.sOf(vehicle)));

    const oncomingAhead = (range: number) => otherVehicles.some((other) =>
      other.direction < 0 && other.d > -0.2 && other.s > rearS - 5 && other.s < frontS + range);
    const slowAheadInLeft = otherVehicles.some((other) =>
      other.direction > 0 && other.d < 0 && other.s > rearS - CUT_IN_AFTER && other.s < frontS + PULL_OUT_AT &&
      other.speed < CRUISE_SPEED + 1.5);
    const pushyBehind = otherVehicles.some((other) =>
      other.direction > 0 && other.isPushy && other.s < frontS && frontS - other.s < 110);
    const riderApproaching = riders.some((rider) => {
      const gap = rearS - rider.s;
      return gap >= RIDER_TRIGGER_NEAR && gap <= RIDER_TRIGGER_FAR && rider.speed > CRUISE_SPEED * 0.5;
    });

    if (pushyBehind) {
      if (this.phase !== "cruising") {
        this.phase = "returning";
        this.phaseSeconds = 0;
      }
      return;
    }

    if (this.phase === "cruising") {
      if (this.cooldownSeconds <= 0 && !oncomingAhead(ONCOMING_CLEAR) && (slowAheadInLeft || riderApproaching)) {
        this.phase = "signaling";
        this.phaseSeconds = 0;
      }
    } else if (this.phase === "signaling") {
      if (oncomingAhead(ONCOMING_RETREAT)) {
        this.phase = "cruising";
        this.phaseSeconds = 0;
      } else if (this.phaseSeconds >= SIGNAL_LEAD_SECONDS) {
        this.phase = "overtaking";
        this.phaseSeconds = 0;
      }
    } else if (this.phase === "overtaking") {
      const mustRetreat = oncomingAhead(ONCOMING_RETREAT);
      const finishedPassing = this.phaseSeconds >= OVERTAKE_HOLD_SECONDS && !slowAheadInLeft;
      if (mustRetreat || finishedPassing) {
        this.phase = "returning";
        this.phaseSeconds = 0;
      }
    } else if (this.phase === "returning") {
      const allHome = active.every((vehicle, index) => Math.abs(vehicle.d - this.homeD(index)) < 0.15);
      if (allHome) {
        this.phase = "cruising";
        this.phaseSeconds = 0;
        this.cooldownSeconds = OVERTAKE_COOLDOWN_SECONDS;
      }
    }
  }

  private wantedSpeed(index: number, vehicle: Vehicle): number {
    const s = this.sOf(vehicle);
    const bend = Math.abs(this.road.at(s + vehicle.speed).curvature);
    const forBend = Math.sqrt(KINDS.scooter.bendComfort / Math.max(bend, 1e-4));
    let target = this.phase === "overtaking" ? CRUISE_SPEED + OVERTAKE_BOOST : CRUISE_SPEED;
    // Gently keep formation spacing with the scooter immediately ahead.
    const leader = index > 0 ? this.vehicles[index - 1] : null;
    if (leader?.isOnRoad) {
      const gap = leader.place - vehicle.place;
      target += Math.max(Math.min((gap - GROUP_GAP) * 0.45, 2.2), -2.2);
    }
    return Math.min(Math.max(target, 3), forBend, FASTEST_CONVOY);
  }

  private drive(
    seconds: number, index: number, vehicle: Vehicle, others: readonly Obstacle[], line: number, clock: number,
  ): void {
    const s = this.sOf(vehicle);
    let acceleration = Math.min((this.wantedSpeed(index, vehicle) - vehicle.speed) / 0.5, ACCELERATION);
    for (const other of others) {
      const ahead = other.s - s;
      const reach = reachOf(other);
      if (ahead <= 0 || other.d <= Math.min(vehicle.d, line) - reach || other.d >= Math.max(vehicle.d, line) + reach) continue;
      const gap = ahead - halfLength - other.halfLength - STANDING_GAP - HEADWAY_SECONDS * Math.abs(other.speed);
      const safe = Math.max(other.speed, 0) + Math.sqrt(2 * PLANNED_BRAKING * Math.max(gap, 0));
      acceleration = Math.min(acceleration, (safe - vehicle.speed) / 0.25);
    }
    const stopIn = lineToStopAt(this.road, clock, 1, s + halfLength, vehicle.speed, LIGHT_BRAKING);
    if (stopIn !== null) acceleration = Math.min(acceleration, (Math.sqrt(2 * PLANNED_BRAKING * Math.max(stopIn - SHORT_OF_LINE, 0)) - vehicle.speed) / 0.25);
    acceleration = Math.max(acceleration, -HARDEST_BRAKING);
    const speed = Math.max(vehicle.speed + acceleration * seconds, 0);
    vehicle.place += ((vehicle.speed + speed) / 2) * seconds;
    vehicle.speed = speed;
    vehicle.isBraking = acceleration < (vehicle.isBraking ? -0.2 : -0.8);
  }

  /** Never steers sideways into a rider or another vehicle that is alongside. */
  private steer(seconds: number, vehicle: Vehicle, others: readonly Obstacle[], line: number): void {
    const s = this.sOf(vehicle);
    if (line === vehicle.d && vehicle.sideSpeed === 0) return;
    const { d, sideSpeed } = glide(vehicle, line, seconds, STEER_SPEED);
    const isBlocked = others.some((other) =>
      Math.abs(other.s - s) < halfLength + other.halfLength + 1.2 &&
      Math.abs(other.d - d) < reachOf(other) && Math.abs(other.d - d) < Math.abs(other.d - vehicle.d));
    Object.assign(vehicle, isBlocked ? { sideSpeed: 0 } : { d, sideSpeed });
  }

  private enter(riders: readonly RoadUser[], otherVehicles: readonly Vehicle[]): void {
    const foremost = Math.max(...riders.map((rider) => rider.s));
    const frontS = foremost + OUT_OF_SIGHT;
    const groupLength = (this.vehicles.length - 1) * GROUP_GAP;
    if (frontS - groupLength < foremost + NEAREST_ENTRY || frontS > this.road.length - FINISH_MARGIN) return;

    const isTaken = otherVehicles.some((other) => {
      if (!other.isOnRoad || other.direction < 0) return false;
      const otherS = obstacleOfVehicle(this.road, other).s;
      return otherS > frontS - groupLength - ENTRY_ROOM && otherS < frontS + ENTRY_ROOM;
    });
    if (isTaken) return;

    this.vehicles.forEach((vehicle, index) => {
      const s = frontS - index * GROUP_GAP;
      Object.assign(vehicle, {
        place: s - this.road.start, speed: CRUISE_SPEED, d: this.homeD(index),
        sideSpeed: 0, drift: 0, isOnRoad: true, isBraking: false,
      });
    });
    this.phase = "cruising";
    this.phaseSeconds = 0;
    this.cooldownSeconds = 0;
  }

  private isGone(riders: readonly RoadUser[]): boolean {
    const maxPlace = this.road.end - this.road.start;
    if (this.vehicles.every((vehicle) => !vehicle.isOnRoad || vehicle.place >= maxPlace)) return true;
    if (riders.length === 0) return false;
    const frontS = Math.max(...this.vehicles.filter((v) => v.isOnRoad).map((v) => this.sOf(v)));
    const rearS = Math.min(...this.vehicles.filter((v) => v.isOnRoad).map((v) => this.sOf(v)));
    return riders.every((rider) => rider.s - frontS > OUT_OF_SIGHT) ||
      riders.every((rider) => rearS - rider.s > OUT_OF_SIGHT * 2.5);
  }

  private leave(): void {
    for (const vehicle of this.vehicles) vehicle.isOnRoad = false;
    this.phase = "cruising";
    this.phaseSeconds = 0;
    this.waitSeconds = NEXT_WAIT.least + this.random() * NEXT_WAIT.spread;
  }
}
