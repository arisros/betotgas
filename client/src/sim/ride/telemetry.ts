import type { Road, Surface } from "../road/road";
import { pegScrape, type RideInput, type RideState } from "./bike";
import { engineBrakingShare, gearPedal, isOpenForBlip, isShiftingUp } from "./engine";
import type { BikeTuning } from "./tuning";

/** What the bike is doing, for sound, effects and displays. Shares run from 0 to 1. */
export interface Telemetry {
  /** Metres per second, forwards or backwards. */
  speed: number;
  /** 0 is idle and 1 is the limiter. An electric motor turns with the wheel, so 0 is a standstill. */
  engineSpeed: number;
  /** How hard the engine pulls. */
  engineLoad: number;
  /** How hard the closed throttle holds the bike back. */
  engineBraking: number;
  /** How far the clutch lever is pulled. Always 0 on a scooter, which has none. */
  clutch: number;
  /** From -1 while the foot presses for a lower gear to 1 while it lifts for a higher one. */
  gearPedal: number;
  frontBrake: number;
  rearBrake: number;
  /** How hot each brake is. It loses force above `FADE_START`, and 1 is as hot as it gets. */
  frontBrakeHeat: number;
  rearBrakeHeat: number;
  /** 0 is full grip and 1 is a lost tyre. */
  frontSlip: number;
  rearSlip: number;
  /** 0 while a wheel turns with the road or the bike stands, rising to 1 as its brake locks it on the move. */
  frontLock: number;
  rearLock: number;
  /** How much of its grip the harder working tyre uses, which warns before it slides. */
  gripUse: number;
  /** How hard the footrest is dragged over the road. */
  pegScrape: number;
  /** How hard the last bump or pothole hit each wheel. It fades within a fifth of a second. */
  frontJolt: number;
  rearJolt: number;
  /** How hard the bike rubs along the barrier. */
  barrierScrape: number;
  /** Whether the bike is on its side. */
  isDown: boolean;
  surface: Surface;
}

const HARD_SCRAPE_SPEED = 12;

const share =(value: number) => Math.min(Math.max(value, 0), 1);

export function telemetryOf(state: RideState, input: RideInput, road: Road, tuning: BikeTuning): Telemetry {
  const speed = Math.abs(state.speed);
  const isRiding = state.crashSecondsLeft === 0;
  const throttle = isRiding ? share(input.throttle) : 0;
  const isOpen = state.isClutchIn || (input.gearLever !== undefined && isOpenForBlip(state.shift));
  const isShifting = !isOpen && state.biteSecondsLeft === 0 && isShiftingUp(state.engineSpeed, state.gear, speed, tuning);
  return {
    speed,
    engineSpeed: state.engineSpeed,
    engineLoad: isShifting ? 0 : throttle,
    engineBraking: isRiding && !isShifting && !isOpen ? engineBrakingShare(state.engineSpeed, throttle, speed, tuning) : 0,
    clutch: state.clutch,
    gearPedal: gearPedal(state.shift),
    frontBrake: share(input.frontBrake),
    rearBrake: share(input.rearBrake),
    frontBrakeHeat: state.frontHeat,
    rearBrakeHeat: state.rearHeat,
    frontSlip: state.frontSlide,
    rearSlip: state.rearSlide,
    frontLock: isRiding ? state.frontLock : 0,
    rearLock: isRiding ? state.rearLock : 0,
    gripUse: share(Math.max(state.frontGripUse, state.rearGripUse)),
    pegScrape: isRiding ? pegScrape(state.lean, tuning) : 0,
    frontJolt: isRiding ? state.frontJolt : 0,
    rearJolt: isRiding ? state.rearJolt : 0,
    barrierScrape: isRiding ? state.barrierTouch * share(speed / HARD_SCRAPE_SPEED) : 0,
    isDown: !isRiding,
    surface: road.surfaceAt(state.s, state.d),
  };
}
