import type { RideState } from "../../sim/ride/bike";
import { TARMAC_HALF_WIDTH } from "../../sim/road/road";

/** Metres of smooth riding from no flow to full flow. */
const METRES_TO_FULL_FLOW = 400;
const FLOW_LOST_PER_SECOND = 0.6;
const HIGHEST_MULTIPLIER = 4;
/** Metres per second below which nobody rides, they manoeuvre. */
const SLOWEST_FLOW = 4;
/** A longer step is a restart or a jump, and not riding. */
const LONGEST_FRAME_METRES = 10;

/** Where riding stops being smooth, and where it is as rough as it counts. */
const ROUGH_LEAN_RATE = [0.45, 1] as const;
const ROUGH_BRAKING = [4.5, 7.5] as const;
const ROUGH_SLIDE = [0.35, 0.8] as const;

type Riding = Pick<RideState, "s" | "d" | "speed" | "acceleration" | "leanRate" | "frontSlide" | "rearSlide" | "barrierTouch" | "crashSecondsLeft">;

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const within = (value: number, [start, end]: readonly [number, number]) => clamp((value - start) / (end - start));

/** From 0 for a smooth ride to 1 for a wild one. */
export function roughness({ d, acceleration, leanRate, frontSlide, rearSlide, barrierTouch }: Riding, halfWidth = TARMAC_HALF_WIDTH): number {
  if (Math.abs(d) > halfWidth) return 1;
  return Math.max(
    within(Math.abs(leanRate), ROUGH_LEAN_RATE),
    within(-acceleration, ROUGH_BRAKING),
    within(Math.max(frontSlide, rearSlide), ROUGH_SLIDE),
    clamp(barrierTouch),
  );
}

/** Points for every metre of road. Smooth riding multiplies them, and speed alone earns nothing. */
export class FlowScore {
  /** From 0 to 1. */
  flow = 0;
  private exactPoints = 0;
  private furthest: number;

  constructor(startS: number, private readonly halfWidth = TARMAC_HALF_WIDTH) {
    this.furthest = startS;
  }

  get points(): number {
    return Math.floor(this.exactPoints);
  }

  get multiplier(): number {
    return 1 + this.flow * (HIGHEST_MULTIPLIER - 1);
  }

  /** `metresPerS` is below 1 on a shortcut, where `s` counts the longer way it cuts off. */
  update(ride: Riding, seconds: number, metresPerS = 1): void {
    if (ride.crashSecondsLeft > 0) this.flow = 0;
    const metres = ride.s - this.furthest;
    this.furthest = Math.max(this.furthest, ride.s);
    if (ride.crashSecondsLeft > 0) return;
    const rough = roughness(ride, this.halfWidth);
    this.flow = clamp(this.flow - rough * FLOW_LOST_PER_SECOND * seconds);
    if (metres <= 0 || metres > LONGEST_FRAME_METRES / metresPerS) return;
    if (ride.speed > SLOWEST_FLOW) this.flow = clamp(this.flow + ((1 - rough) * metres) / METRES_TO_FULL_FLOW);
    this.exactPoints += metres * metresPerS * this.multiplier;
  }
}
