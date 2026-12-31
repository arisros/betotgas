import { type Sensitivity, STEER_RESPONSE, steerFromSlide } from "./sensitivity";
import type { SteerTouch } from "./steer-touch";
import { steerFromTilt } from "./tilt";

const KEY_STEER_PER_SECOND = 3.5;
/** How long tilt takes to follow the phone: long enough to iron out a shaking hand, and short for a real turn. */
const TILT_SMOOTHING_SECONDS = { shake: 0.06, turn: 0.02 };
/** A difference in steering larger than a shaking hand makes. */
const TILT_TURN = 0.15;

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
    const smoothing = Math.abs(wanted - steer) > TILT_TURN ? TILT_SMOOTHING_SECONDS.turn : TILT_SMOOTHING_SECONDS.shake;
    return steer + (wanted - steer) * (1 - Math.exp(-seconds / smoothing));
  }
  return approach(steer, Math.min(Math.max(keys, -1), 1) * 0.8, KEY_STEER_PER_SECOND * seconds);
}
