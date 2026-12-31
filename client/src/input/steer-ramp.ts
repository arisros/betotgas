import { type Sensitivity, STEER_RESPONSE, steerFromSlide } from "./sensitivity";
import type { SteerTouch } from "./steer-touch";
import { steerFromTilt } from "./tilt";

const KEY_STEER_PER_SECOND = 3.5;
/** How long tilt takes to follow the phone, long enough to iron out a shaking hand. */
const TILT_SMOOTHING_SECONDS = 0.06;

export interface SteerSource {
  touch: Pick<SteerTouch, "steer" | "steerPerSecond"> | null;
  /** Degrees away from straight, or null when tilt does not steer. */
  tilt: number | null;
  /** -1 to 1 from the held keys. */
  keys: number;
  sensitivity: Sensitivity;
}

const approach = (value: number, target: number, change: number) =>
  value < target ? Math.min(value + change, target) : Math.max(value - change, target);

/** The steering one frame later. A finger on the pad wins over tilt, and tilt over keys. */
export function nextSteer(steer: number, { touch, tilt, keys, sensitivity }: SteerSource, seconds: number): number {
  if (touch) return approach(steer, steerFromSlide(touch.steer, sensitivity), touch.steerPerSecond(steer) * seconds);
  if (tilt !== null) {
    const wanted = steerFromTilt(tilt, STEER_RESPONSE[sensitivity].fullTiltDegrees);
    return steer + (wanted - steer) * (1 - Math.exp(-seconds / TILT_SMOOTHING_SECONDS));
  }
  return approach(steer, Math.min(Math.max(keys, -1), 1) * 0.8, KEY_STEER_PER_SECOND * seconds);
}
