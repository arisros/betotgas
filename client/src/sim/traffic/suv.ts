import type { Road } from "../road/road";
import { KINDS, randomFrom, type Vehicle } from "./fleet";
import { Overtaker, type DrivingStyle, type Obstacle } from "./overtaker";
import type { RoadUser } from "./traffic";

/** A step above the bus: the shortest route leaves a fast rider little time. Metres per second. */
export const FASTEST_SUV = 44;

const STYLE: DrivingStyle = {
  kind: "suv", fastest: FASTEST_SUV, passingLine: 0.75, steer: 3, acceleration: 6, pullOutAt: 20, cutInAfter: 4,
  easySpeed: 26, slowestChase: 22, closingFar: 16, closingNear: 10, pullingAway: 10,
};
/** Once the riders reach its place on the route, one sets out after this. */
const WAIT = { least: 1, spread: 4 };
/** Metres before the finish after which none sets out, as it would not catch a fast rider any more. */
const LAST_START_BEFORE_FINISH = 1500;
/** How often a ride has only one, and how often a second one comes right behind the first. */
const ALONE_SHARE = 0.35;
const TOGETHER_SHARE = 0.4;
/** After it lost the riders before passing them all. */
const RETRY_WAIT = 4;
/** The second one stays this far behind the first until the first is past. */
const APART = 60;
const CLOSE_UP_PER_SECOND = 0.2;
const PASSED_BY = 1;
const WARNING_REACH = 80;
/** A rider farther from the centre line than this is on another road. */
const OFF_THIS_ROAD = 50;
/** Riders who all go back to the start after one of them got this far are on a new ride. */
const RIDDEN = 300;
const BACK_AT_START = 30;

/** Whether a rider this far along gets the horn and the flashing headlights from an SUV at `suvS`. */
export function suvWarns(suvS: number, riderS: number): boolean {
  const ahead = riderS - suvS;
  return ahead > 0 && ahead < WARNING_REACH;
}

/** How many bodies there are to choose from. The two of a ride never share one. */
export const SUV_BODIES = 3;
/** The paints come in pairs, half of all looks apart. */
const PAINT_PAIRS = 2;

/** Null while it waits to set out, 0 once it is done, else place, speed, d and whether it has passed. */
export type SuvState = null | 0 | readonly [number, number, number, 0 | 1];

/** Metres along the route at which each SUV sets out, or null when it stays away. At least one comes. */
function startsOf(road: Road, random: () => number): [number, number | null] {
  const last = Math.max(road.length - LAST_START_BEFORE_FINISH, 0);
  const [one, other, share] = [random() * last, random() * last, random()];
  if (share < ALONE_SHARE) return [one, null];
  return share < ALONE_SHARE + TOGETHER_SHARE ? [one, one] : [Math.min(one, other), Math.max(one, other)];
}

/** A big reckless SUV that overtakes the riders at most once a ride. */
export class Suv extends Overtaker {
  hasPassed = false;
  isDone = false;

  private startsAt = 0;

  constructor(road: Road, private readonly ahead: Suv | null) {
    super(road, STYLE);
  }

  override step(
    seconds: number, riders: readonly RoadUser[], vehicles: readonly Vehicle[], letsIn: boolean, clock: number,
    blockers: readonly Obstacle[] = [],
  ): void {
    super.step(seconds, riders, vehicles, letsIn, clock, blockers);
    const isPast = riders.every((rider) => this.s - rider.s > KINDS.suv.length / 2 + PASSED_BY);
    if (this.vehicle.isOnRoad && riders.length > 0 && isPast) this.hasPassed = true;
  }

  /** Gets it ready for a ride. With a start of null it stays away. */
  rearm(startsAt: number | null, waitSeconds: number): void {
    this.vehicle.isOnRoad = this.hasPassed = false;
    this.isDone = startsAt === null;
    this.startsAt = startsAt ?? 0;
    this.waitSeconds = waitSeconds;
  }

  protected override mayWait(riders: readonly RoadUser[]): boolean {
    const isFirstOut = !this.ahead || this.ahead.isDone || this.ahead.vehicle.isOnRoad;
    return !this.isDone && isFirstOut && riders.some((rider) => rider.s >= this.startsAt) && riders.some((rider) => rider.speed > 1);
  }

  protected override wantedSpeed(riders: readonly RoadUser[]): number {
    let wanted = super.wantedSpeed(riders);
    // Once past it drives off, or it would ease up and hang about in front of a fast rider.
    if (this.hasPassed && riders.length > 0) {
      const quickest = Math.max(...riders.map((rider) => rider.speed));
      wanted = Math.max(wanted, Math.min(quickest + STYLE.pullingAway, STYLE.fastest));
    }
    const { ahead } = this;
    if (!ahead?.vehicle.isOnRoad || ahead.hasPassed) return wanted;
    const gap = ahead.s - this.s;
    if (gap <= 0 || gap >= APART) return wanted;
    return Math.min(wanted, Math.max(ahead.vehicle.speed - (APART - gap) * CLOSE_UP_PER_SECOND, 0));
  }

  protected override leave(): void {
    super.leave();
    if (this.hasPassed) this.isDone = true;
    else this.waitSeconds = RETRY_WAIT;
  }
}

/** The SUVs of a ride. One or two of them come, anywhere on the route. */
export class SuvPair {
  readonly all: Suv[];
  private farthest = 0;
  private readonly random: () => number;

  constructor(private readonly road: Road, seed: string) {
    this.random = randomFrom(`${seed}/suv`);
    const first = new Suv(road, null);
    this.all = [first, new Suv(road, first)];
    this.rearm();
    const choose = randomFrom(`${seed}/suv-bodies`);
    const firstBody = Math.floor(choose() * SUV_BODIES);
    const bodiesApart = 1 + Math.floor(choose() * (SUV_BODIES - 1));
    const paints = Math.floor(choose() * PAINT_PAIRS) / (2 * PAINT_PAIRS);
    this.all.forEach((suv, index) => {
      suv.vehicle.sticker = (firstBody + index * bodiesApart) % SUV_BODIES;
      suv.vehicle.look = paints + index / 2;
    });
  }

  get vehicles(): Vehicle[] {
    return this.all.map((suv) => suv.vehicle);
  }

  step(
    seconds: number, riders: readonly RoadUser[], vehicles: readonly Vehicle[], letsIn: boolean, clock: number,
    blockers: readonly Obstacle[],
  ): void {
    const here = riders.filter((rider) => Math.abs(rider.d) < OFF_THIS_ROAD);
    if (letsIn) this.watchForNewRide(here);
    for (const suv of this.all) {
      if (suv.isDone) continue;
      suv.step(seconds, here, vehicles, letsIn, clock, blockers);
    }
  }

  state(): SuvState[] {
    return this.all.map(({ isDone, hasPassed, vehicle: { isOnRoad, place, speed, d } }): SuvState => {
      if (isDone) return 0;
      return isOnRoad ? [place, speed, d, hasPassed ? 1 : 0] : null;
    });
  }

  /** Takes over what another phone says. */
  correct(states: readonly SuvState[], jumpDistance: number): void {
    this.all.forEach((suv, index) => {
      const state = states[index]!;
      if (state === null || state === 0) suv.correct(null, 0, 0, jumpDistance);
      else suv.correct(state[0], state[1], state[2], jumpDistance);
      suv.isDone = state === 0;
      suv.hasPassed = state === 0 || (state !== null && state[3] === 1);
    });
  }

  private watchForNewRide(riders: readonly RoadUser[]): void {
    if (riders.length === 0) return;
    this.farthest = Math.max(this.farthest, ...riders.map((rider) => rider.s));
    if (this.farthest < RIDDEN || riders.some((rider) => rider.s > BACK_AT_START)) return;
    this.farthest = 0;
    this.rearm();
  }

  private rearm(): void {
    const starts = startsOf(this.road, this.random);
    this.all.forEach((suv, index) => suv.rearm(starts[index]!, WAIT.least + this.random() * WAIT.spread));
  }
}
