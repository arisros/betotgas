import { Gestures, type Gesture } from "./gestures";

/** How the rider sits. It changes with the ride, while the hands and feet stay where they are. */
export interface Posture {
  /** 0 sits up with loose arms, 1 lies low behind the bars. */
  tuck: number;
  /** Radians the upper body is thrown forward by braking, or back by the throttle when negative. */
  sway: number;
  /** Metres the rider is off the seat after a bump. */
  lift: number;
  /** 0 to 1, how far the rider hangs back on straight arms while the front wheel is up. */
  hang: number;
  /** Radians the head is bowed to keep the road in sight over a raised front. */
  nod: number;
  /** From 0 to 1 while the rider brakes hard at speed, ready to hang a leg out into the bend. */
  legOut?: number;
  /** From 0 to 1, how hard the air pulls at long hair, and the radians of its flutter. */
  wind?: number;
  gust?: number;
  /** What the rider does at a standstill. Left out, the hands and feet stay on the bike. */
  gesture?: Gesture;
}

export interface RideFeel {
  speed: number;
  /** Shares from 0 to 1. */
  throttle: number;
  brake: number;
  jolt: number;
  /** Radians the front wheel is up. */
  wheelie: number;
  /** From 0 to 1 while the rider revs against the clutch, about to let it go. */
  windUp: number;
}

const TUCK_STARTS = 11;
const TUCK_ENDS = 25;
const CRUISING_TUCK = 0.35;
const TUCK_SECONDS = 0.9;
const SIT_UP_SECONDS = 0.35;
const SWAY_PER_ACCELERATION = 0.0145;
const HARDEST_ACCELERATION = 9;
/** A bigger change of speed than this is a new place on the road and not a push. */
const MOVED_ACCELERATION = 40;
/** A friend's speed arrives in steps, up to this far apart. */
const SPEED_STEP_SECONDS = 0.15;
const PUSH_SECONDS = 0.12;
const SWAY_SPRING = { stiffness: 80, damping: 8 };
const LIFT_SPRING = { stiffness: 260, damping: 13 };
const JOLT_LIFT = 0.6;
const JOLT_SWAY = 0.9;
/** The rider loads the front before a clutch wheelie, is thrown back as it rises and forward as it lands. */
const WIND_UP_SWAY = 0.32;
const RISE_THROWS = 1.7;
const LANDING_THROWS = 1.1;
const FASTEST_RISE = 5;
/** Share of the wheelie the back leans forward again to balance, and the head bows to see the road. */
const BALANCE_SHARE = 0.1;
const NOD_SHARE = 0.55;
const HANGS_FULLY_AT = 0.45;
const HANG_SECONDS = 0.1;
/** Metres per second and share of the brakes from which a leg comes off its footrest, and the seconds that takes. */
const LEG_OUT = { speed: 13, brake: 0.5, seconds: 0.18 };
/** Metres per second at which long hair flies straight back, and how long it takes to follow. */
const FULL_WIND = 28;
const WIND_SECONDS = 0.35;
const GUST_RATE = 7;
const LONGEST_STEP = 1 / 60;
const BREATH = 0.012;
const BREATHS = 1.7;
const BREATH_HIDDEN_AT = 8;

const inside = (value: number) => Math.min(Math.max(value, 0), 1);

interface Swing {
  value: number;
  rate: number;
}

function pull(swing: Swing, target: number, { stiffness, damping }: { stiffness: number; damping: number }, seconds: number): void {
  swing.rate += ((target - swing.value) * stiffness - swing.rate * damping) * seconds;
  swing.value += swing.rate * seconds;
}

/** Makes the body follow the ride with some delay, like a loose body does. */
export class Poise {
  private readonly gestures = new Gestures();
  readonly posture: Posture = { tuck: 0, sway: 0, lift: 0, hang: 0, nod: 0, legOut: 0, wind: 0, gust: 0, gesture: this.gestures.shown };
  private readonly sway: Swing = { value: 0, rate: 0 };
  private readonly lift: Swing = { value: 0, rate: 0 };
  private push = 0;
  private lastSpeed: number | null = null;
  private sameSpeedSeconds = 0;
  private acceleration = 0;
  private lastJolt = 0;
  private lastWheelie = 0;
  private lastRise = 0;
  private breath = 0;

  update({ speed, throttle, brake, jolt, wheelie, windUp }: RideFeel, seconds: number): void {
    if (seconds <= 0) return;
    this.followWheelie(wheelie, seconds);
    const share = inside((speed - TUCK_STARTS) / (TUCK_ENDS - TUCK_STARTS));
    const effort = (CRUISING_TUCK + (1 - CRUISING_TUCK) * inside(throttle)) * (1 - 0.6 * inside(brake));
    const wanted = share * share * (3 - 2 * share) * effort * (1 - this.posture.hang);
    const isMoved = this.followSpeed(speed, seconds);
    this.gestures.update({ speed, throttle }, seconds, isMoved);
    if (isMoved) this.posture.tuck = wanted;
    const settling = wanted > this.posture.tuck ? TUCK_SECONDS : SIT_UP_SECONDS;
    this.posture.tuck += (wanted - this.posture.tuck) * (1 - Math.exp(-seconds / settling));

    const wantedLeg = speed > LEG_OUT.speed && brake > LEG_OUT.brake ? 1 : 0;
    this.posture.legOut! += (wantedLeg - this.posture.legOut!) * (1 - Math.exp(-seconds / LEG_OUT.seconds));
    const felt = Math.min(Math.max(this.acceleration, -HARDEST_ACCELERATION), HARDEST_ACCELERATION);
    this.push += (felt - this.push) * (1 - Math.exp(-seconds / PUSH_SECONDS));
    const hit = Math.max(jolt - this.lastJolt, 0);
    this.lastJolt = jolt;
    this.lift.rate += hit * JOLT_LIFT;
    this.sway.rate += hit * JOLT_SWAY;
    const wantedSway = wheelie * BALANCE_SHARE + inside(windUp) * WIND_UP_SWAY - this.push * SWAY_PER_ACCELERATION;
    const steps = Math.ceil(seconds / LONGEST_STEP);
    for (let step = 0; step < steps; step++) {
      pull(this.sway, wantedSway, SWAY_SPRING, seconds / steps);
      pull(this.lift, 0, LIFT_SPRING, seconds / steps);
    }
    this.breath += seconds * BREATHS;
    const air = inside(speed / FULL_WIND);
    this.posture.wind! += (air * air * (3 - 2 * air) - this.posture.wind!) * (1 - Math.exp(-seconds / WIND_SECONDS));
    this.posture.gust! += seconds * GUST_RATE * (1 + air);
    this.posture.sway = this.sway.value + Math.sin(this.breath) * BREATH * (1 - inside(speed / BREATH_HIDDEN_AT));
    this.posture.lift = Math.max(this.lift.value, 0);
  }

  /** Returns whether the rider was put in a new place. */
  private followSpeed(speed: number, seconds: number): boolean {
    const change = speed - (this.lastSpeed ?? speed);
    const isNew = this.lastSpeed === null;
    this.lastSpeed = speed;
    this.sameSpeedSeconds = Math.min(this.sameSpeedSeconds + seconds, Math.max(SPEED_STEP_SECONDS, seconds));
    if (change === 0) {
      if (speed === 0 || this.sameSpeedSeconds >= SPEED_STEP_SECONDS) this.acceleration = 0;
      return isNew;
    }
    const acceleration = change / this.sameSpeedSeconds;
    const isMoved = Math.abs(acceleration) > MOVED_ACCELERATION;
    this.acceleration = isMoved ? 0 : acceleration;
    this.sameSpeedSeconds = 0;
    return isMoved;
  }

  private followWheelie(wheelie: number, seconds: number): void {
    const { posture } = this;
    const rise = Math.min(Math.max((wheelie - this.lastWheelie) / seconds, -FASTEST_RISE), FASTEST_RISE);
    const kick = Math.max(rise, 0) - Math.max(this.lastRise, 0);
    const hasLanded = wheelie === 0 && this.lastWheelie > 0;
    this.sway.rate -= Math.max(kick, 0) * RISE_THROWS;
    if (hasLanded) this.sway.rate += Math.max(-this.lastRise, 0) * LANDING_THROWS;
    this.lastRise = rise;
    this.lastWheelie = wheelie;
    posture.hang += (inside(wheelie / HANGS_FULLY_AT) - posture.hang) * (1 - Math.exp(-seconds / HANG_SECONDS));
    posture.nod = wheelie * NOD_SHARE;
  }
}
