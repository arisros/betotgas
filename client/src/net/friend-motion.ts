import { RideFlag, type NetworkRideState } from "./codec";
import { SEND_INTERVAL_MS } from "./send-clock";

/** A friend rides on at full speed for this long without news, then rolls to a stop. */
const FULL_SPEED_MS = 1000;
const ROLL_OUT_MS = 1000;
const MAX_SIDEWAYS_PREDICTION_MS = 350;
const ERROR_BLEND_MS = 180;
/** A state that came quicker than the others corrects the clock by this share, and a slower one by the other. */
const QUICKER_SHARE = 0.3;
const SLOWER_SHARE = 0.03;
/** Later than this, the friend's phone stopped sending for a while. */
const CLOCK_JUMP_MS = 600;
const JUMP_DISTANCE = 16;

const MAX_FRIEND_SPEED = 60;
const MAX_FRIEND_OFFSET = 6;
const MAX_FRIEND_ANGLE = 1.6;

export type FriendPose = Omit<NetworkRideState, "sequence">;

const clampMagnitude = (value: number, limit: number) => Math.min(Math.max(value, -limit), limit);

export function isNewerSequence(sequence: number, previous: number): boolean {
  const ahead = (sequence - previous) & 0xffff;
  return ahead > 0 && ahead < 0x8000;
}

/** What is left of an error that started as `offset` and changed by `rate` each second. It ends without a jolt. */
class Easing {
  constructor(private readonly offset = 0, private readonly rate = 0) {}

  at(age: number): number {
    const pull = this.rate + this.offset / (ERROR_BLEND_MS / 1000);
    return (this.offset + (pull * age) / 1000) * Math.exp(-age / ERROR_BLEND_MS);
  }

  rateAt(age: number): number {
    const pull = this.rate + this.offset / (ERROR_BLEND_MS / 1000);
    return pull * Math.exp(-age / ERROR_BLEND_MS) - this.at(age) / (ERROR_BLEND_MS / 1000);
  }
}

const NO_ERROR = { s: new Easing(), d: new Easing(), heading: new Easing(), lean: new Easing() };

/** Metres for each metre per second, and the share of the speed that is left. */
function rollOut(age: number): { seconds: number; share: number } {
  const slowing = Math.min(Math.max(age - FULL_SPEED_MS, 0), ROLL_OUT_MS);
  const share = 1 - slowing / ROLL_OUT_MS;
  return { seconds: (Math.min(age, FULL_SPEED_MS) + (slowing * (1 + share)) / 2) / 1000, share };
}

/** Predicts one friend's ride between snapshots. Times are in milliseconds. */
export class FriendMotion {
  private latest: NetworkRideState;
  /** When the latest state would have come without any delay on the way. A quick one can come before that. */
  private latestAt: number;
  private receivedAt: number;
  private error = NO_ERROR;

  constructor(state: NetworkRideState, now: number, private readonly roadLength: number) {
    this.latest = this.withinLimits(state);
    this.latestAt = this.receivedAt = now;
  }

  receive(state: NetworkRideState, now: number): void {
    if (!isNewerSequence(state.sequence, this.latest.sequence)) return;
    const shown = this.poseAt(now);
    const rates = this.ratesAt(now);
    const sent = (state.sequence - this.latest.sequence) & 0xffff;
    this.latest = this.withinLimits(state);
    this.latestAt = this.arrivalWithoutDelay(this.latestAt + sent * SEND_INTERVAL_MS, now);
    this.receivedAt = now;
    this.error = NO_ERROR;
    const wanted = this.poseAt(now);
    if (Math.abs(shown.s - wanted.s) > JUMP_DISTANCE) return;
    const wantedRates = this.ratesAt(now);
    this.error = {
      s: new Easing(shown.s - wanted.s, rates.s - wantedRates.s),
      d: new Easing(shown.d - wanted.d, rates.d - wantedRates.d),
      heading: new Easing(shown.heading - wanted.heading, rates.heading),
      lean: new Easing(shown.lean - wanted.lean, rates.lean),
    };
  }

  poseAt(now: number): FriendPose {
    const { latest, error } = this;
    const age = now - this.latestAt;
    const sinceError = now - this.receivedAt;
    const { seconds, share } = rollOut(age);
    const sidewaysAhead = Math.min(age, MAX_SIDEWAYS_PREDICTION_MS) / 1000;
    const s = latest.s + latest.speed * Math.cos(latest.heading) * seconds + error.s.at(sinceError);
    const d = latest.d + latest.speed * Math.sin(latest.heading) * sidewaysAhead + error.d.at(sinceError);
    const { wheelie, steer, gesture, engine } = latest;
    return {
      wheelie, steer, gesture, engine,
      // A phone that lost its connection while honking would honk until the server lets go of it.
      flags: share < 1 ? latest.flags & ~RideFlag.horn : latest.flags,
      // A fork has places far past the end of the road.
      s: Math.max(Math.min(s, latest.flags & RideFlag.fork ? Infinity : this.roadLength), 0),
      d: clampMagnitude(d, MAX_FRIEND_OFFSET),
      heading: latest.heading + error.heading.at(sinceError),
      lean: latest.lean + error.lean.at(sinceError),
      speed: latest.speed * share,
    };
  }

  /** How fast the pose changes, in units per second. */
  private ratesAt(now: number): { s: number; d: number; heading: number; lean: number } {
    const { latest, error } = this;
    const age = now - this.latestAt;
    const sinceError = now - this.receivedAt;
    const sideways = age < MAX_SIDEWAYS_PREDICTION_MS ? latest.speed * Math.sin(latest.heading) : 0;
    return {
      s: latest.speed * Math.cos(latest.heading) * rollOut(age).share + error.s.rateAt(sinceError),
      d: sideways + error.d.rateAt(sinceError),
      heading: error.heading.rateAt(sinceError),
      lean: error.lean.rateAt(sinceError),
    };
  }

  /** States wait a different time in the server and the network. The quickest ones tell when they were really sent. */
  private arrivalWithoutDelay(expected: number, now: number): number {
    const late = now - expected;
    if (Math.abs(late) > CLOCK_JUMP_MS) return now;
    return expected + late * (late < 0 ? QUICKER_SHARE : SLOWER_SHARE);
  }

  private withinLimits(state: NetworkRideState): NetworkRideState {
    return {
      ...state,
      s: state.flags & RideFlag.fork ? state.s : Math.min(state.s, this.roadLength),
      d: clampMagnitude(state.d, MAX_FRIEND_OFFSET),
      heading: clampMagnitude(state.heading, MAX_FRIEND_ANGLE),
      lean: clampMagnitude(state.lean, MAX_FRIEND_ANGLE),
      speed: Math.min(state.speed, MAX_FRIEND_SPEED),
    };
  }
}
