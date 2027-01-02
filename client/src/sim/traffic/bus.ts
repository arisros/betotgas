import type { Road } from "../road/road";
import { randomFrom } from "./fleet";
import { Overtaker, type DrivingStyle } from "./overtaker";

/** The bus only runs the East Java roads. */
export const BUS_ROUTES: readonly string[] = ["selorejo", "pujon", "lawu"];
/** Faster than any bike, so a fast rider is caught too. Metres per second. */
export const FASTEST_BUS = 42;

const STYLE: DrivingStyle = {
  kind: "bus", fastest: FASTEST_BUS, passingLine: 0.65, steer: 2, acceleration: 4, pullOutAt: 35, cutInAfter: 8,
  easySpeed: 24, slowestChase: 20, closingFar: 14, closingNear: 7, pullingAway: 8,
};
const FIRST_WAIT = { least: 10, spread: 8 };
const NEXT_WAIT = { least: 50, spread: 40 };
/** How far ahead of the bus a rider may be to get the horn and the headlights. */
const WARNING_REACH = 75;

/** Whether a rider this far along gets the long horn and the flashing headlights from a bus at `busS`. */
export function warns(busS: number, riderS: number): boolean {
  const ahead = riderS - busS;
  return ahead > 0 && ahead < WARNING_REACH;
}

/** A big intercity bus that comes up from behind, pulls out and overtakes, again and again. */
export class Bus extends Overtaker {
  private readonly random: () => number;

  constructor(road: Road, seed: string) {
    super(road, STYLE);
    this.random = randomFrom(`${seed}/bus`);
    this.waitSeconds = FIRST_WAIT.least + this.random() * FIRST_WAIT.spread;
  }

  protected override leave(): void {
    super.leave();
    this.waitSeconds = NEXT_WAIT.least + this.random() * NEXT_WAIT.spread;
  }
}
