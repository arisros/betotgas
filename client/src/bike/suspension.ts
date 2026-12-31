/** What the springs and tyres of a bike look like now. Metres, positive while pressed in. */
export interface Travel {
  /** How far the axle is up from where it sits on a parked bike, seen from the body. */
  frontAxle: number;
  rearAxle: number;
  /** How far each end of the body is off the height that physics gave it. */
  frontBody: number;
  rearBody: number;
  /** How far the road pushes each tyre in. */
  frontTyre: number;
  rearTyre: number;
}

export interface Springs {
  /** Height of the body above its parked height at each end, and of the road below it. */
  frontHeight: number;
  rearHeight: number;
  frontRoad: number;
  rearRoad: number;
  /** Radians the front wheel is up. */
  wheelie: number;
  isFallen: boolean;
}

/** Real springs move further than the physics needs. */
const SHOWN_TRAVEL = 2.3;
const MOST_PRESSED = 0.1;
const MOST_STRETCHED = 0.05;
/** How far the front wheel hangs down once nothing presses on it. */
const DROOP = 0.06;
const SQUAT = 0.05;
const SQUATS_FULLY_AT = 0.3;
const SQUAT_SPRING = { stiffness: 190, damping: 13 };
const LONGEST_STEP = 1 / 60;
const PARKED_TYRE = 0.006;
const TYRE_PER_TRAVEL = 0.16;
const MOST_TYRE = 0.022;
const WHEELIE_TYRE = 0.008;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const soften = (value: number, most: number) => most * Math.tanh(value / most);
const shown = (pressed: number) => soften(pressed * SHOWN_TRAVEL, pressed > 0 ? MOST_PRESSED : MOST_STRETCHED);
const tyreUnder = (pressed: number) => clamp(PARKED_TYRE + pressed * TYRE_PER_TRAVEL, 0, MOST_TYRE);

/** Turns the ride into spring and tyre movement that can be seen. Physics does not read it. */
export class Suspension {
  readonly travel: Travel = { frontAxle: 0, rearAxle: 0, frontBody: 0, rearBody: 0, frontTyre: 0, rearTyre: 0 };
  private squat = 0;
  private squatRate = 0;

  constructor(private readonly wheelbase: number, private readonly isRigid = false) {}

  update({ frontHeight, rearHeight, frontRoad, rearRoad, wheelie, isFallen }: Springs, seconds: number): void {
    const { travel } = this;
    if (this.isRigid) {
      travel.frontBody = wheelie > 0 && !isFallen ? 0 : frontRoad - frontHeight;
      travel.rearBody = rearRoad - rearHeight;
      return;
    }
    // The wheel stays on the road until the fork is stretched out, and touches it first on the way down.
    const droop = isFallen ? 0 : Math.min(DROOP, this.wheelbase * Math.sin(wheelie));
    const loaded = 1 - droop / DROOP;
    const steps = Math.ceil(seconds / LONGEST_STEP);
    const wanted = isFallen ? 0 : SQUAT * Math.min(wheelie / SQUATS_FULLY_AT, 1);
    for (let step = 0; step < steps; step++) {
      this.squatRate += ((wanted - this.squat) * SQUAT_SPRING.stiffness - this.squatRate * SQUAT_SPRING.damping) * (seconds / steps);
      this.squat += this.squatRate * (seconds / steps);
    }

    const front = frontRoad - frontHeight;
    const rear = rearRoad - rearHeight;
    const pressedFront = isFallen ? front : shown(front);
    const pressedRear = isFallen ? rear : clamp(shown(rear) + this.squat, -MOST_STRETCHED, MOST_PRESSED);
    travel.frontAxle = pressedFront * loaded - droop;
    travel.rearAxle = pressedRear;
    travel.frontTyre = isFallen ? 0 : tyreUnder(pressedFront) * loaded;
    travel.rearTyre = isFallen ? 0 : clamp(tyreUnder(pressedRear) + (1 - loaded) * WHEELIE_TYRE, 0, MOST_TYRE);
    travel.frontBody = (front - pressedFront) * loaded - travel.frontTyre;
    travel.rearBody = rear - pressedRear - travel.rearTyre;
  }
}
