import type { BikeTuning } from "./tuning";

const STEP_UP_PER_SECOND = 1.8;
const STEP_DOWN_PER_SECOND = 0.9;
/** Engine speed falls faster when the clutch is pulled for the next gear. */
const SHIFT_DROP_PER_SECOND = 1.3;
const SHIFT_IS_DONE_WITHIN = 0.03;
const SHIFT_SECONDS = 0.34;
const CLUTCH_IN_SECONDS = 0.07;
const CLUTCH_OUT_SECONDS = 0.16;
const PUSH_ON_SECONDS = 1;
const EASE_OFF_SECONDS = 3;
const CALL_FOR_HELP_SECONDS = 0.3;
/** Share of the brake lever from which the engine may help fully. */
const HELPS_FROM_LEVER = 0.25;
/** Metres per second squared at which a stop is hard. */
const HARD_STOP = { from: 4, fully: 6 };
/** Share of their force that hot brakes have lost. */
const WEAK_BRAKES = { from: 0.05, fully: 0.25 };
const STEEP_DESCENT = { from: 0.04, fully: 0.1 };
/** Extra engine speed of a scooter whose engine helps the brakes. */
const HELPING_ENGINE_SPEED = 0.55;
/** Metres per second below which the engine would stall without the clutch. */
const STALL_SPEED = 1;
const FREE_REV_PER_SECOND = 2.4;
const FREE_FALL_PER_SECOND = 1.1;
/** How long the clutch slips after the rider lets it go, while the engine falls to the road speed. */
export const BITE_SECONDS = 0.25;
const BITE_DROP_PER_SECOND = 4;
const CRUISE_ENGINE_SPEED = 0.2;
const FULL_THROTTLE_ENGINE_SPEED = 0.85;
const CLUTCH_SLIP_ENGINE_SPEED = 0.4;
/** Extra engine speed per unit of downhill grade, since the gearbox shortens to hold the bike back. */
const DESCENT_ENGINE_SPEED = 3;
/** Share of its top speed at which an electric motor starts to run out of pull. */
const MOTOR_FADES_FROM = 0.85;
/** Metres per second above which the motor brakes fully. Below it the braking fades, so the bike rolls to a stop softly. */
const FULL_MOTOR_BRAKE_SPEED = 5;
/** Engine speed at which the rider shifts. The gap between the two keeps the gearbox from hunting. */
const SHIFT_UP = { cruising: 0.52, fullThrottle: 0.93 };
const SHIFT_DOWN = { cruising: 0.38, fullThrottle: 0.78 };
/** Share of the limiter from which the engine gives its full power. Below it a gear pulls evenly, so a tall one pulls weakly. */
const FULL_POWER_FROM = 0.75;
/** Share of the limiter over which the spark is cut. */
const LIMITER_CUTS = { from: 0.98, fully: 1.02 };
/** Metres per second squared for each whole share that the road turns the engine past the limiter. */
const OVER_REV_DRAG = 14;
/** Metres per second squared for a whole range of revs that the engine is short of when the clutch closes. */
const REV_GAP_DRAG = 9;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** Whether the rider works a clutch by hand. */
export const hasClutch = ({ hasSteplessGearbox, isPedalled }: Pick<BikeTuning, "hasSteplessGearbox" | "isPedalled">) =>
  !hasSteplessGearbox && !isPedalled;

/** Below this speed the clutch lets go, so the engine neither pulls against nor holds the wheel. */
const clutchIsOpen = (speed: number, tuning: BikeTuning) => speed < tuning.clutchSpeed;

/** Engine speed while the clutch is closed in a gear. It rises exactly with the road speed. */
export function gearedEngineSpeed(gear: number, speed: number, { gearSpeeds, idleShare }: BikeTuning): number {
  return clamp((speed / gearSpeeds[gear]! - idleShare) / (1 - idleShare), 0, 1);
}

/** The rider has pulled the clutch and shut the throttle for the next gear, so the engine neither drives nor brakes. */
export function isShiftingUp(engineSpeed: number, gear: number, speed: number, tuning: BikeTuning): boolean {
  return !tuning.hasSteplessGearbox && gear > 0 && engineSpeed > gearedEngineSpeed(gear, speed, tuning) + SHIFT_IS_DONE_WITHIN;
}

/** From 0 to 1, how much the rider wants the engine to help the brakes: in a hard stop, with hot brakes or down a steep hill. */
export function engineHelp(lever: number, slowing: number, brakeFade: number, grade: number): number {
  const ramp = (value: number, { from, fully }: { from: number; fully: number }) => clamp((value - from) / (fully - from), 0, 1);
  return Math.min(lever / HELPS_FROM_LEVER, 1) * Math.max(ramp(slowing, HARD_STOP), ramp(brakeFade, WEAK_BRAKES), ramp(-grade, STEEP_DESCENT));
}

/** How hard the rider means to ride. It lags behind the throttle, so blipping it does not change gear. Calling for `help` is quicker. */
export function nextEffort(effort: number, throttle: number, seconds: number, help = 0): number {
  const eased = clamp(throttle, effort - seconds / EASE_OFF_SECONDS, effort + seconds / PUSH_ON_SECONDS);
  return Math.max(eased, Math.min(help, effort + seconds / CALL_FOR_HELP_SECONDS));
}

/** Index of the gear after one step. The rider shifts early when cruising and late when riding hard. */
export function nextGear(gear: number, effort: number, speed: number, tuning: BikeTuning): number {
  if (tuning.hasSteplessGearbox) return 0;
  const engineSpeedIn = (index: number) => speed / tuning.gearSpeeds[index]!;
  const isLast = gear === tuning.gearSpeeds.length - 1;
  if (!isLast && engineSpeedIn(gear) > SHIFT_UP.cruising + effort * (SHIFT_UP.fullThrottle - SHIFT_UP.cruising)) return gear + 1;
  if (gear > 0 && engineSpeedIn(gear - 1) < SHIFT_DOWN.cruising + effort * (SHIFT_DOWN.fullThrottle - SHIFT_DOWN.cruising)) return gear - 1;
  return gear;
}

/** The gear after the rider's foot moves the pedal from `heldBefore` to `lever`. Each press is one gear, and a stop ends in first. */
export function pickedGear(gear: number, lever: number, heldBefore: number, speed: number, { gearSpeeds }: BikeTuning): number {
  if (speed < STALL_SPEED) return 0;
  const isPress = lever !== 0 && lever !== heldBefore;
  return isPress ? clamp(gear + Math.sign(lever), 0, gearSpeeds.length - 1) : gear;
}

/** Seconds left of the last gear change, above zero for a higher gear and below it for a lower one. */
export function nextShift(shift: number, gearChange: number, seconds: number): number {
  if (gearChange !== 0) return Math.sign(gearChange) * SHIFT_SECONDS;
  return Math.sign(shift) * Math.max(Math.abs(shift) - seconds, 0);
}

/** How far the foot moves the gear pedal, from -1 at the bottom to 1 at the top. */
export function gearPedal(shift: number): number {
  return Math.sign(shift) * Math.sin(Math.PI * Math.min(Math.abs(shift) / SHIFT_SECONDS, 1));
}

/** How far the clutch lever is pulled. It is held in at a standstill, let out once to pull away and pulled for every gear. */
export function nextClutch(
  clutch: number, shift: number, throttle: number, speed: number, tuning: BikeTuning, seconds: number, isHeld = false,
): number {
  if (!hasClutch(tuning)) return 0;
  const isStalling = speed < STALL_SPEED && throttle === 0;
  const pullingAway = Math.min(clutch, Math.max(1 - speed / tuning.clutchSpeed, 0));
  const wanted = isHeld || isStalling || Math.abs(shift) > CLUTCH_OUT_SECONDS ? 1 : pullingAway;
  return clamp(wanted, clutch - seconds / CLUTCH_OUT_SECONDS, clutch + seconds / CLUTCH_IN_SECONDS);
}

function steplessEngineSpeed(throttle: number, speed: number, grade: number, { gearSpeeds }: BikeTuning, help: number): number {
  const slowest = speed / gearSpeeds.at(-1)!;
  const fastest = speed / gearSpeeds[0]!;
  const wanted =
    throttle > 0
      ? CRUISE_ENGINE_SPEED + throttle * (FULL_THROTTLE_ENGINE_SPEED - CRUISE_ENGINE_SPEED)
      : CRUISE_ENGINE_SPEED + Math.max(Math.max(-grade, 0) * DESCENT_ENGINE_SPEED, help * HELPING_ENGINE_SPEED);
  return clamp(wanted, slowest, Math.max(fastest, throttle * CLUTCH_SLIP_ENGINE_SPEED));
}

/**
 * Engine speed after one step, from 0 at idle to 1 at the limiter.
 * A scooter gearbox holds the engine where the throttle wants it. A manual one ties it to the road speed.
 */
export function nextEngineSpeed(
  engineSpeed: number, gear: number, throttle: number, speed: number, grade: number, tuning: BikeTuning, seconds: number,
  isBiting = false, help = 0,
): number {
  if (tuning.isElectric) return clamp(speed / tuning.gearSpeeds[0]!, 0, 1);
  const slipping = throttle * CLUTCH_SLIP_ENGINE_SPEED;
  let target = slipping;
  if (!clutchIsOpen(speed, tuning)) {
    target = tuning.hasSteplessGearbox
      ? steplessEngineSpeed(throttle, speed, grade, tuning, help)
      : Math.max(gearedEngineSpeed(gear, speed, tuning), gear === 0 ? slipping : 0);
  }
  const fall = isBiting ? BITE_DROP_PER_SECOND : tuning.hasSteplessGearbox ? STEP_DOWN_PER_SECOND : SHIFT_DROP_PER_SECOND;
  const change = clamp(target - engineSpeed, -fall * seconds, STEP_UP_PER_SECOND * seconds);
  return clamp(engineSpeed + change, 0, 1);
}

/** Engine speed after one step with the clutch pulled in, when only the throttle decides it. */
export function nextFreeEngineSpeed(engineSpeed: number, throttle: number, seconds: number): number {
  return clamp(throttle, engineSpeed - FREE_FALL_PER_SECOND * seconds, engineSpeed + FREE_REV_PER_SECOND * seconds);
}

/** Metres per second squared that letting the clutch go adds. A stronger engine kicks harder and a higher gear softens it. */
export function clutchKick(engineSpeed: number, gear: number, speed: number, tuning: BikeTuning): number {
  const excess = Math.max(engineSpeed - gearedEngineSpeed(gear, speed, tuning), 0);
  return (excess * tuning.power) / tuning.gearSpeeds[gear]!;
}

/** The gear a rider picks with the clutch in, which kicks hardest from full revs. */
export function kickGear(speed: number, tuning: BikeTuning): number {
  const kicks = tuning.gearSpeeds.map((_, gear) => clutchKick(1, gear, speed, tuning));
  return kicks.indexOf(Math.max(...kicks));
}

/** How much of the strongest engine braking is holding the bike back, from 0 to 1. */
export function engineBrakingShare(engineSpeed: number, throttle: number, speed: number, tuning: BikeTuning): number {
  if (tuning.isElectric) return (1 - throttle) * clamp(speed / FULL_MOTOR_BRAKE_SPEED, 0, 1);
  return clutchIsOpen(speed, tuning) ? 0 : (1 - throttle) * engineSpeed;
}

/** Whether the lever is still in after pressing for a lower gear, when a blip of the throttle can match the revs. */
export const isOpenForBlip = (shift: number) => shift < -CLUTCH_OUT_SECONDS;

/** Metres per second squared that the rear wheel loses while it pulls a slow engine up to the revs of the gear. */
export function revGapDrag(engineSpeed: number, gear: number, throttle: number, speed: number, tuning: BikeTuning): number {
  if (clutchIsOpen(speed, tuning)) return 0;
  return Math.max(gearedEngineSpeed(gear, speed, tuning) - engineSpeed - SHIFT_IS_DONE_WITHIN, 0) * REV_GAP_DRAG * (1 - throttle);
}

/** Metres per second squared that too low a gear drags the rear wheel back, on top of the usual engine braking. */
export function overRevDrag(engineSpeed: number, gear: number, speed: number, { gearSpeeds }: BikeTuning): number {
  return Math.max(speed / gearSpeeds[gear]! - 1, 0) * OVER_REV_DRAG * engineSpeed;
}

/** Metres per second squared at full throttle in a picked gear. */
export function gearedDrive(gear: number, speed: number, tuning: BikeTuning): number {
  const revs = speed / tuning.gearSpeeds[gear]!;
  const pull = tuning.power / (Math.max(revs, FULL_POWER_FROM) * tuning.gearSpeeds[gear]!);
  const spark = clamp((LIMITER_CUTS.fully - revs) / (LIMITER_CUTS.fully - LIMITER_CUTS.from), 0, 1);
  return Math.min(tuning.maxDrive, pull) * spark;
}

/** Metres per second squared at full throttle. An electric motor pulls hardest from a standstill and is spent at its top speed. */
export function fullDrive(speed: number, { maxDrive, power, isElectric, gearSpeeds }: BikeTuning): number {
  const drive = Math.min(maxDrive, power / Math.max(speed, 1));
  return isElectric ? drive * clamp((1 - speed / gearSpeeds[0]!) / (1 - MOTOR_FADES_FROM), 0, 1) : drive;
}
