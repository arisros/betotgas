import type { RideState } from "../ride/bike";
import { fallDown, GRAVITY } from "../ride/crash";
import { BARRIER_OFFSET, TARMAC_HALF_WIDTH, type Road } from "../road/road";
import { randomFrom } from "./fleet";
import { SIGNALS } from "./lights";
import type { RoadUser } from "./traffic";

export type PutuPhase = "waiting" | "crossing" | "crossed" | "fallen";

/** Starts on the right verge and pushes straight across to the left verge. */
export const PUTU_START_D = 3.55;
export const PUTU_END_D = -3.75;
/** Walking speed while pushing the heavy cart across the tarmac, in metres per second. */
export const PUTU_CROSS_SPEED = 1.15;
/** Half-size of the cart while facing across the road: narrow along s, longer across d. */
export const PUTU_HALF_S = 0.42;
export const PUTU_HALF_D = 0.72;
/** Target lead time before a rider arrives so the cart is right near mid-road when they get close. */
export const PUTU_TRIGGER_LEAD_SECONDS = 3.4;
/** Minimum and maximum ahead distance (metres) that starts the crossing across slow and fast speeds. */
export const PUTU_TRIGGER_MIN_AHEAD = 38;
export const PUTU_TRIGGER_AHEAD = 90;
/** Distance within which the steam whistle can be heard. */
export const PUTU_WHISTLE_REACH = 115;
export const PUTU_CAKE_COUNT = 24;

const FIRST_CROSSING_MIN = 280;
const FIRST_CROSSING_SPREAD = 140;
const CROSSING_GAP_MIN = 1150;
const CROSSING_GAP_SPREAD = 400;
const FINISH_CLEARANCE = 240;
const SEARCH_STEP = 15;
const SEARCH_WINDOW = 140;
const MAX_BEND = 0.008;
const SIGNAL_CLEARANCE = 45;
const ADVANCE_BEHIND = 240;

const BIKE_POINTS = [-0.65, 0, 0.65];
const BIKE_RADIUS = 0.3;
const HARMLESS_SPEED = 1.5;
const BOUNCE = 0.15;
const FRICTION = 0.4;
const SHARE_AFTER_HEAD_ON = 0.2;
const WIDEST_SLIDE = 0.6;
const SPIN_PER_SPEED = 0.22;
const FASTEST_SPIN = 3;

const CART_FRICTION = 7.5;
const TIP_TARGET = Math.PI / 2 - 0.04;
const TIP_GRAVITY = 13;
const TIP_BOUNCE = 0.24;
const VENDOR_OFFSET = 1.4;
const VENDOR_JUMP_DISTANCE = 1.05;
const VENDOR_JUMP_SECONDS = 0.45;
const VENDOR_JUMP_HEIGHT = 0.48;

const CAKE_START_Y = 1.24;
const CAKE_RADIUS = 0.032;
const CAKE_BOUNCE = 0.36;
const CAKE_GROUND_DRAG = 0.62;
const CAKE_SETTLE_SPEED = 0.45;

export interface ScatteredCake {
  s: number;
  d: number;
  y: number;
  vs: number;
  vd: number;
  vy: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  settled: boolean;
}

interface Touch {
  normalS: number;
  normalD: number;
  depth: number;
}

/** Picks straighter spots away from traffic lights so riders can spot the crossing vendor from afar. */
function chooseCrossings(road: Road, seed: string): number[] {
  const roll = randomFrom(`${seed}/putu`);
  const signals = SIGNALS[road.route.id] ?? [];
  const nearSignal = (s: number) => signals.some((signal) => Math.abs(s - signal.s) < SIGNAL_CLEARANCE);
  const lastAllowed = road.length - FINISH_CLEARANCE;
  const spots: number[] = [];
  let cursor = FIRST_CROSSING_MIN + roll() * FIRST_CROSSING_SPREAD;
  while (cursor < lastAllowed) {
    let bestS = cursor;
    let lowestBend = nearSignal(cursor) ? Infinity : Math.abs(road.at(cursor).curvature);
    if (lowestBend > MAX_BEND) {
      for (let shift = -SEARCH_WINDOW; shift <= SEARCH_WINDOW; shift += SEARCH_STEP) {
        const candidate = cursor + shift;
        if (candidate < FIRST_CROSSING_MIN || candidate > lastAllowed || nearSignal(candidate)) continue;
        const bend = Math.abs(road.at(candidate).curvature);
        if (bend < lowestBend) {
          lowestBend = bend;
          bestS = candidate;
        }
      }
    }
    if (!nearSignal(bestS)) spots.push(Math.round(bestS));
    cursor = bestS + CROSSING_GAP_MIN + roll() * CROSSING_GAP_SPREAD;
  }
  return spots;
}

/** How the bike overlaps the crosswise putu cart, or null while there is air between them. */
function cartTouch(ride: Pick<RideState, "s" | "d" | "heading">, cartS: number, cartD: number): Touch | null {
  if (Math.abs(ride.s - cartS) > PUTU_HALF_S + 2) return null;
  let deepest: Touch | null = null;
  for (const point of BIKE_POINTS) {
    const along = ride.s + point * Math.cos(ride.heading) - cartS;
    const across = ride.d + point * Math.sin(ride.heading) - cartD;
    const outS = Math.max(Math.abs(along) - PUTU_HALF_S, 0);
    const outD = Math.max(Math.abs(across) - PUTU_HALF_D, 0);
    const distance = Math.hypot(outS, outD);
    if (distance >= BIKE_RADIUS) continue;
    let touch: Touch;
    if (distance > 0) {
      touch = {
        normalS: (Math.sign(along) * outS) / distance,
        normalD: (Math.sign(across) * outD) / distance,
        depth: BIKE_RADIUS - distance,
      };
    } else {
      const inS = PUTU_HALF_S - Math.abs(along);
      const inD = PUTU_HALF_D - Math.abs(across);
      touch = inS < inD
        ? { normalS: Math.sign(along) || -1, normalD: 0, depth: inS + BIKE_RADIUS }
        : { normalS: 0, normalD: Math.sign(across) || 1, depth: inD + BIKE_RADIUS };
    }
    if (!deepest || touch.depth > deepest.depth) deepest = touch;
  }
  return deepest;
}

function pushedFromCart(ride: RideState, touch: Touch, slowest = 0, bounce = 0, friction = 0): RideState {
  const { normalS, normalD, depth } = touch;
  let along = ride.speed * Math.cos(ride.heading);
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
  const forward = Math.max(along, slowest);
  const heading = Math.min(Math.max(Math.atan2(across, Math.max(forward, 1e-6)), -WIDEST_SLIDE), WIDEST_SLIDE);
  const widest = Math.max(Math.abs(ride.d), BARRIER_OFFSET);
  return {
    ...ride,
    s: Math.max(ride.s + normalS * depth, 0),
    d: Math.min(Math.max(ride.d + normalD * depth, -widest), widest),
    speed: Math.hypot(forward, forward * Math.tan(heading)),
    heading: forward > 0 ? heading : ride.heading,
  };
}

/** A kue putu pushcart vendor who crosses from the right verge to the left, whistling steam until knocked over. */
export class PutuVendor {
  readonly crossings: readonly number[];
  index = 0;
  anchorS = 0;
  s = 0;
  d = PUTU_START_D;
  phase: PutuPhase = "waiting";
  walkSeconds = 0;
  steamSeconds = 0;
  fallSeconds = 0;
  cartVelS = 0;
  cartVelD = 0;
  tipAngle = 0;
  tipRate = 0;
  tipDirection: 1 | -1 = 1;
  vendorS = 0;
  vendorD = PUTU_START_D + VENDOR_OFFSET;
  vendorStartD = PUTU_START_D + VENDOR_OFFSET;
  vendorJump = 0;
  cakes: ScatteredCake[] = [];
  /** Set when a rider does not want the vendor on the road. */
  isHome = false;
  private readonly seed: string;

  constructor(road: Road, seed: string) {
    this.seed = seed;
    this.crossings = chooseCrossings(road, seed);
    this.placeAt(0);
  }

  get isActive(): boolean {
    return !this.isHome && this.index < this.crossings.length;
  }

  /** True while the cart is still upright and steaming. Stops abruptly once knocked over. */
  get isWhistling(): boolean {
    return this.isActive && this.phase !== "fallen";
  }

  /** True while the cart actively crosses the paved road surface. */
  get isOnTarmac(): boolean {
    return this.isActive && this.phase === "crossing" && Math.abs(this.d) < TARMAC_HALF_WIDTH + PUTU_HALF_D;
  }

  private placeAt(nextIndex: number): void {
    this.index = nextIndex;
    const spot = this.crossings[nextIndex] ?? 0;
    this.anchorS = spot;
    this.s = spot;
    this.d = PUTU_START_D;
    this.phase = "waiting";
    this.walkSeconds = 0;
    this.steamSeconds = 0;
    this.fallSeconds = 0;
    this.cartVelS = 0;
    this.cartVelD = 0;
    this.tipAngle = 0;
    this.tipRate = 0;
    this.tipDirection = 1;
    this.vendorS = spot;
    this.vendorD = PUTU_START_D + VENDOR_OFFSET;
    this.vendorStartD = this.vendorD;
    this.vendorJump = 0;
    this.cakes = [];
  }

  step(dt: number, riders: readonly RoadUser[], letsAdvance: boolean): void {
    if (!this.isActive) return;

    if (this.phase !== "fallen") this.steamSeconds += dt;
    if (this.phase === "waiting") {
      if (
        letsAdvance &&
        riders.some((rider) => {
          const ahead = this.anchorS - rider.s;
          if (ahead <= 0) return false;
          const triggerDistance = Math.min(
            Math.max(rider.speed * PUTU_TRIGGER_LEAD_SECONDS, PUTU_TRIGGER_MIN_AHEAD),
            PUTU_TRIGGER_AHEAD,
          );
          return ahead <= triggerDistance;
        })
      ) {
        this.phase = "crossing";
      }
    }
    if (this.phase === "crossing") {
      this.walkSeconds += dt;
      this.d = Math.max(this.d - PUTU_CROSS_SPEED * dt, PUTU_END_D);
      this.vendorD = this.d + VENDOR_OFFSET;
      if (this.d <= PUTU_END_D) this.phase = "crossed";
    } else if (this.phase === "crossed") {
      this.walkSeconds += dt * 0.2;
      this.vendorD = this.d + VENDOR_OFFSET;
    } else if (this.phase === "fallen") {
      this.stepFallen(dt);
    }

    if (
      letsAdvance &&
      this.index + 1 < this.crossings.length &&
      riders.length > 0 &&
      riders.every((rider) => rider.s > this.anchorS + ADVANCE_BEHIND)
    ) {
      this.placeAt(this.index + 1);
    }
  }

  /** Knocks the cart over, scatters kue putu cakes through the air, and makes the vendor hop back. */
  hit(impactSpeed: number, impactD = 0): void {
    if (!this.isActive || this.phase === "fallen") return;
    this.phase = "fallen";
    this.fallSeconds = 0;
    const clampedSpeed = Math.min(Math.max(Math.abs(impactSpeed), 6), 24);
    const forwardSign = impactSpeed >= 0 ? 1 : -1;
    this.cartVelS = forwardSign * Math.min(Math.max(clampedSpeed * 0.42, 3.4), 8.5);
    this.cartVelD = Math.min(Math.max(-Math.sign(impactD || 1) * 1.1, -2), 2);
    this.tipDirection = forwardSign;
    this.tipAngle = 0.08;
    this.tipRate = 2.6 + clampedSpeed * 0.14;
    this.vendorStartD = this.vendorD;
    this.vendorJump = 0;
    this.spawnCakes(clampedSpeed, forwardSign);
  }

  /** Checks bike impact against the cart. Returns the updated ride and whether a fresh crash happened. */
  checkContact(ride: RideState): { ride: RideState; hitNow: boolean } {
    if (!this.isActive || this.phase === "fallen" || ride.crashSecondsLeft > 0) {
      return { ride, hitNow: false };
    }
    const touch = cartTouch(ride, this.s, this.d);
    if (!touch) return { ride, hitNow: false };
    const closing = Math.hypot(ride.speed * Math.cos(ride.heading), ride.speed * Math.sin(ride.heading));
    if (closing <= HARMLESS_SPEED) {
      return { ride: pushedFromCart(ride, touch), hitNow: false };
    }
    this.hit(ride.speed * Math.cos(ride.heading), ride.d - this.d);
    const pushed = pushedFromCart(ride, touch, closing * SHARE_AFTER_HEAD_ON, BOUNCE, FRICTION);
    const crashed: RideState = {
      ...fallDown(pushed, "barrier"),
      spin: ride.heading - pushed.heading,
      spinRate: Math.sign(this.d - ride.d || 1) * Math.min(closing * SPIN_PER_SPEED, FASTEST_SPIN),
    };
    return { ride: crashed, hitNow: true };
  }

  /** Applies the room leader's vendor state so friends see the same crossing and scattered cakes. */
  syncFromNetwork(index: number, phase: PutuPhase, d: number, s: number, fallSeconds: number): void {
    if (index < 0 || index >= this.crossings.length) return;
    if (index !== this.index) this.placeAt(index);
    if (phase === "fallen") {
      if (this.phase !== "fallen") {
        this.d = d;
        this.hit(12, 0);
        const catchUp = Math.min(Math.max(fallSeconds, 0), 4);
        const step = 1 / 60;
        for (let elapsed = 0; elapsed < catchUp; elapsed += step) this.stepFallen(Math.min(step, catchUp - elapsed));
      }
      this.s = s;
      this.d = d;
      return;
    }
    if (this.phase === "fallen") return;
    this.phase = phase;
    this.s = s;
    this.d = d;
    this.vendorS = this.anchorS;
    this.vendorD = d + VENDOR_OFFSET;
  }

  private spawnCakes(impactSpeed: number, forwardSign: 1 | -1): void {
    const roll = randomFrom(`${this.seed}/putu-cakes/${this.index}`);
    this.cakes = Array.from({ length: PUTU_CAKE_COUNT }, () => {
      const spreadS = (roll() - 0.5) * 0.45;
      const spreadD = -0.32 + (roll() - 0.5) * 0.48;
      return {
        s: this.s + spreadS,
        d: this.d + spreadD,
        y: CAKE_START_Y + roll() * 0.16,
        vs: forwardSign * (impactSpeed * (0.28 + roll() * 0.45) + (roll() - 0.25) * 2.5),
        vd: (roll() - 0.5) * 6.4,
        vy: 3.0 + roll() * 3.8,
        rotX: roll() * Math.PI * 2,
        rotY: roll() * Math.PI * 2,
        rotZ: roll() * Math.PI * 2,
        spinX: (roll() - 0.5) * 18,
        spinY: (roll() - 0.5) * 12,
        spinZ: (roll() - 0.5) * 18,
        settled: false,
      };
    });
  }

  private stepFallen(dt: number): void {
    this.fallSeconds += dt;

    // Cart slides forward and comes to rest on the asphalt
    const slideSpeed = Math.hypot(this.cartVelS, this.cartVelD);
    if (slideSpeed > 0.01) {
      const nextSpeed = Math.max(slideSpeed - CART_FRICTION * dt, 0);
      const scale = nextSpeed / slideSpeed;
      this.s += this.cartVelS * dt;
      this.d = Math.min(Math.max(this.d + this.cartVelD * dt, -BARRIER_OFFSET), BARRIER_OFFSET);
      this.cartVelS *= scale;
      this.cartVelD *= scale;
    }

    // Cart tips over ~90 degrees onto its side with one small asphalt bounce
    if (this.tipAngle < TIP_TARGET || Math.abs(this.tipRate) > 0.05) {
      this.tipRate += TIP_GRAVITY * dt;
      this.tipAngle += this.tipRate * dt;
      if (this.tipAngle >= TIP_TARGET) {
        this.tipAngle = TIP_TARGET;
        this.tipRate = Math.abs(this.tipRate) > 0.9 ? -this.tipRate * TIP_BOUNCE : 0;
      }
    }

    // Vendor hops back in surprise toward the right edge
    const hop = Math.min(this.fallSeconds / VENDOR_JUMP_SECONDS, 1);
    const ease = 1 - (1 - hop) * (1 - hop);
    this.vendorD = Math.min(this.vendorStartD + VENDOR_JUMP_DISTANCE * ease, BARRIER_OFFSET + 0.5);
    this.vendorJump = hop < 1 ? Math.sin(hop * Math.PI) * VENDOR_JUMP_HEIGHT : 0;

    // Scattered kue putu cakes fly, spin, bounce on the road, and settle
    for (const cake of this.cakes) {
      if (cake.settled) continue;
      cake.vy -= GRAVITY * dt;
      cake.s += cake.vs * dt;
      cake.d = Math.min(Math.max(cake.d + cake.vd * dt, -BARRIER_OFFSET), BARRIER_OFFSET);
      cake.y += cake.vy * dt;
      cake.rotX += cake.spinX * dt;
      cake.rotY += cake.spinY * dt;
      cake.rotZ += cake.spinZ * dt;
      if (cake.y <= CAKE_RADIUS) {
        cake.y = CAKE_RADIUS;
        if (Math.abs(cake.vy) < CAKE_SETTLE_SPEED) {
          cake.vy = 0;
          cake.vs = 0;
          cake.vd = 0;
          cake.spinX = 0;
          cake.spinY = 0;
          cake.spinZ = 0;
          cake.settled = true;
        } else {
          cake.vy = -cake.vy * CAKE_BOUNCE;
          cake.vs *= CAKE_GROUND_DRAG;
          cake.vd *= CAKE_GROUND_DRAG;
          cake.spinX *= 0.5;
          cake.spinY *= 0.5;
          cake.spinZ *= 0.5;
        }
      }
    }
  }
}
