import { fullDrive, isShiftingUp, nextEngineSpeed, nextGear } from "./engine";
import type { BikeTuning } from "./tuning";

const STEP_SECONDS = 1 / 60;
const LONGEST_RUN_SECONDS = 90;
const HUNDRED_KMH = 100 / 3.6;

export interface Performance {
  /** Metres per second. */
  topSpeed: number;
  /** From a standstill to 100 km/h, or null for a bike that never gets there. */
  secondsToHundred: number | null;
}

/** What a bike does at full throttle on a flat, dry road. */
export function performanceOf(tuning: BikeTuning): Performance {
  let speed = 0;
  let topSpeed = 0;
  let gear = 0;
  let engineSpeed = 0;
  let secondsToHundred: number | null = null;
  for (let seconds = 0; seconds < LONGEST_RUN_SECONDS; seconds += STEP_SECONDS) {
    gear = nextGear(gear, 1, speed, tuning);
    engineSpeed = nextEngineSpeed(engineSpeed, gear, 1, speed, 0, tuning, STEP_SECONDS, false);
    const drive = isShiftingUp(engineSpeed, gear, speed, tuning) ? 0 : fullDrive(speed, tuning);
    speed = Math.max(speed + (drive - tuning.rollingDrag - tuning.airDrag * speed ** 2) * STEP_SECONDS, 0);
    topSpeed = Math.max(topSpeed, speed);
    if (speed >= HUNDRED_KMH) secondsToHundred ??= seconds + STEP_SECONDS;
  }
  return { topSpeed, secondsToHundred };
}
