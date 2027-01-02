import type { RideState } from "../ride/bike";
import { fallDown } from "../ride/crash";
import type { Solid } from "../ride/ragdoll";
import { BARRIER_OFFSET } from "../road/road";
import { KINDS, type Vehicle } from "./fleet";

const BIKE_POINTS = [-0.65, 0, 0.65];
const BIKE_RADIUS = 0.3;
/** Metres from the end of a vehicle within which a bike can touch it. */
const BIKE_REACH = 2;
const SWEEP_STEP = 0.15;
/** Metres in one frame that nothing can drive, so it was moved instead. */
const JUMP_DISTANCE = 5;
/** Metres per second between the two below which a touch only pushes the bike aside. */
const HARMLESS_SPEED = 1.5;

const BOUNCE = 0.15;
const FRICTION = 0.4;
/** A bike never slides backwards, so a head-on keeps this share of the closing speed. */
const SHARE_AFTER_HEAD_ON = 0.15;
/** A bike on the ground slides on under a push up to this speed, so friction ends the fall and not the vehicle. */
const PUSHED_SLIDE = 3;
const WIDEST_SLIDE = 0.6;
const SPIN_PER_SPEED = 0.2;
const FASTEST_SPIN = 3;

type Place = Pick<RideState, "s" | "d" | "heading">;

interface Touch {
  /** Points from the vehicle to the bike. */
  normalS: number;
  normalD: number;
  depth: number;
}

/** How the bike overlaps a vehicle, or null while there is air between them. */
export function touchOf({ s, d, heading }: Place, vehicle: Pick<Vehicle, "kind" | "d">, vehicleS: number): Touch | null {
  const { length, width } = KINDS[vehicle.kind];
  if (Math.abs(s - vehicleS) > length / 2 + BIKE_REACH) return null;
  let deepest: Touch | null = null;
  for (const point of BIKE_POINTS) {
    const along = s + point * Math.cos(heading) - vehicleS;
    const across = d + point * Math.sin(heading) - vehicle.d;
    const outS = Math.max(Math.abs(along) - length / 2, 0);
    const outD = Math.max(Math.abs(across) - width / 2, 0);
    const distance = Math.hypot(outS, outD);
    if (distance >= BIKE_RADIUS) continue;
    let touch: Touch;
    if (distance > 0) {
      touch = {
        normalS: (Math.sign(along) * outS) / distance, normalD: (Math.sign(across) * outD) / distance,
        depth: BIKE_RADIUS - distance,
      };
    } else {
      const inS = length / 2 - Math.abs(along);
      const inD = width / 2 - Math.abs(across);
      touch = inS < inD
        ? { normalS: Math.sign(along) || -1, normalD: 0, depth: inS + BIKE_RADIUS }
        : { normalS: 0, normalD: Math.sign(across) || 1, depth: inD + BIKE_RADIUS };
    }
    if (!deepest || touch.depth > deepest.depth) deepest = touch;
  }
  return deepest;
}

/** The bike moved out of the vehicle, with the speed a vehicle that does not give way leaves it. */
function pushedAway(
  ride: RideState, touch: Touch, vehicleSpeed: number, slowest = 0, bounce = 0, friction = 0,
): RideState {
  const { normalS, normalD, depth } = touch;
  let along = ride.speed * Math.cos(ride.heading) - vehicleSpeed;
  let across = ride.speed * Math.sin(ride.heading);
  const into = -(along * normalS + across * normalD);
  if (into > 0) {
    along += (1 + bounce) * into * normalS;
    across += (1 + bounce) * into * normalD;
    const slip = -along * normalD + across * normalS;
    const rubbed = Math.sign(slip) * Math.min(Math.abs(slip), friction * (1 + bounce) * into);
    along += rubbed * normalD;
    across -= rubbed * normalS;
  }
  const forward = Math.max(along + vehicleSpeed, slowest);
  const heading = Math.min(Math.max(Math.atan2(across, Math.max(forward, 1e-6)), -WIDEST_SLIDE), WIDEST_SLIDE);
  // A bike on an open forecourt is already past the line of the rail.
  const widest = Math.max(Math.abs(ride.d), BARRIER_OFFSET);
  return {
    ...ride,
    s: Math.max(ride.s + normalS * depth, 0),
    d: Math.min(Math.max(ride.d + normalD * depth, -widest), widest),
    speed: Math.hypot(forward, forward * Math.tan(heading)),
    heading: forward > 0 ? heading : ride.heading,
  };
}

function crashInto(ride: RideState, touch: Touch, vehicle: Vehicle): RideState {
  const vehicleSpeed = vehicle.speed * vehicle.direction;
  const closing = Math.hypot(ride.speed * Math.cos(ride.heading) - vehicleSpeed, ride.speed * Math.sin(ride.heading));
  const hit = pushedAway(ride, touch, vehicleSpeed, closing * SHARE_AFTER_HEAD_ON, BOUNCE, FRICTION);
  return {
    ...fallDown(hit, "barrier"),
    spin: ride.heading - hit.heading,
    spinRate: Math.sign(vehicle.d - ride.d) * Math.min(closing * SPIN_PER_SPEED, FASTEST_SPIN),
  };
}

/** The vehicles on the road, as a thrown rider meets them. */
export function solidsOf(vehicles: readonly Vehicle[], places: readonly number[]): Solid[] {
  return vehicles.flatMap(({ kind, d, speed, direction, isOnRoad }, index) => {
    const { length, width } = KINDS[kind];
    return isOnRoad ? [{ s: places[index]!, d, length, width, speed: speed * direction }] : [];
  });
}

/** Watches one bike from frame to frame and puts it down when it runs into a vehicle. */
export class ContactWatch {
  private last: { ride: Place; isDown: boolean; vehicles: number[] } | null = null;
  /** Vehicles the bike was put inside of. They count again once it is clear of them. */
  private readonly ignored = new Set<number>();

  /** Forget the last frame, so nothing counts as driven between then and now. */
  reset(): void {
    this.last = null;
  }

  /** `places` is where each vehicle is, in metres along the road. Returns the same ride when nothing touches. */
  check(ride: RideState, vehicles: readonly Vehicle[], places: readonly number[]): RideState {
    const { last } = this;
    const isDown = ride.crashSecondsLeft > 0;
    let result = ride;
    vehicles.forEach((vehicle, index) => {
      const now = places[index]!;
      if (!vehicle.isOnRoad) {
        this.ignored.delete(index);
        return;
      }
      if (result.crashSecondsLeft > 0) {
        const touch = touchOf(result, vehicle, now);
        if (touch) result = pushedAway(result, touch, vehicle.speed * vehicle.direction, Math.min(result.speed, PUSHED_SLIDE));
        return;
      }
      const before = last?.vehicles[index] ?? NaN;
      const wasMoved = !last || last.isDown || !(Math.abs(ride.s - last.ride.s - (now - before)) < JUMP_DISTANCE);
      if (wasMoved || this.ignored.has(index)) {
        if (touchOf(ride, vehicle, now)) this.ignored.add(index);
        else this.ignored.delete(index);
        return;
      }
      result = this.sweep(result, last.ride, vehicle, before, now);
    });
    this.last = {
      ride: { s: result.s, d: result.d, heading: result.heading }, isDown,
      vehicles: vehicles.map(({ isOnRoad }, index) => (isOnRoad ? places[index]! : NaN)),
    };
    return result;
  }

  private sweep(ride: RideState, from: Place, vehicle: Vehicle, before: number, now: number): RideState {
    const startGap = from.s - before;
    const endGap = ride.s - now;
    if (Math.min(Math.abs(startGap), Math.abs(endGap)) > KINDS[vehicle.kind].length / 2 + BIKE_REACH + JUMP_DISTANCE) return ride;
    const steps = Math.max(Math.ceil(Math.hypot(endGap - startGap, ride.d - from.d) / SWEEP_STEP), 1);
    for (let step = 1; step <= steps; step++) {
      const share = step / steps;
      const place = {
        s: now + startGap + (endGap - startGap) * share,
        d: from.d + (ride.d - from.d) * share,
        heading: from.heading + (ride.heading - from.heading) * share,
      };
      const touch = touchOf(place, vehicle, now);
      if (!touch) continue;
      const closing = Math.hypot(
        ride.speed * Math.cos(ride.heading) - vehicle.speed * vehicle.direction, ride.speed * Math.sin(ride.heading));
      const met = { ...ride, ...place, heading: ride.heading };
      return closing > HARMLESS_SPEED
        ? crashInto(met, touch, vehicle)
        : pushedAway(met, touch, vehicle.speed * vehicle.direction);
    }
    return ride;
  }
}
