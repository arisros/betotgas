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
/** The first one sets out after this, plus up to a wait that grows with the route. */
const FIRST_WAIT = { least: 4, metresPerSecond: 200, longest: 40 };
const SECOND_WAIT = { least: 4, spread: 3 };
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

/** A big reckless SUV that overtakes the riders once a ride. */
export class Suv extends Overtaker {
  hasPassed = false;
  isDone = false;

  constructor(road: Road, private readonly firstWait: () => number, private readonly ahead: Suv | null) {
    super(road, STYLE);
    this.waitSeconds = firstWait();
  }

  override step(
    seconds: number, riders: readonly RoadUser[], vehicles: readonly Vehicle[], letsIn: boolean, clock: number,
    blockers: readonly Obstacle[] = [],
  ): void {
    super.step(seconds, riders, vehicles, letsIn, clock, blockers);
    const isPast = riders.every((rider) => this.s - rider.s > KINDS.suv.length / 2 + PASSED_BY);
    if (this.vehicle.isOnRoad && riders.length > 0 && isPast) this.hasPassed = true;
  }

  rearm(): void {
    this.vehicle.isOnRoad = false;
    this.hasPassed = this.isDone = false;
    this.waitSeconds = this.firstWait();
  }

  protected override mayWait(riders: readonly RoadUser[]): boolean {
    const isFirstOut = !this.ahead || this.ahead.isDone || this.ahead.vehicle.isOnRoad;
    return !this.isDone && isFirstOut && riders.some((rider) => rider.speed > 1);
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

/** The two SUVs of a ride. */
export class SuvPair {
  readonly all: Suv[];
  private farthest = 0;

  constructor(road: Road, seed: string) {
    const random = randomFrom(`${seed}/suv`);
    const spread = Math.min(Math.max(road.length / FIRST_WAIT.metresPerSecond - FIRST_WAIT.least, 0), FIRST_WAIT.longest);
    const first = new Suv(road, () => FIRST_WAIT.least + random() * spread, null);
    const second = new Suv(road, () => SECOND_WAIT.least + random() * SECOND_WAIT.spread, first);
    this.all = [first, second];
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
    for (const suv of this.all) suv.rearm();
  }
}
