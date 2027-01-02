const CYCLE_SECONDS = 3.4;
const HORN_SECONDS = 1.6;
const FLASH_SECONDS = 0.2;

/** The long horn and the flashing headlights, so many seconds into a warning. */
export function busSignals(seconds: number): { isHonking: boolean; isFlashing: boolean } {
  const inCycle = seconds % CYCLE_SECONDS;
  const isHonking = inCycle < HORN_SECONDS;
  return { isHonking, isFlashing: isHonking && inCycle % (FLASH_SECONDS * 2) < FLASH_SECONDS };
}

const SUV_CYCLE_SECONDS = 1.8;
const SUV_BLASTS = [[0, 0.35], [0.5, 1]] as const;

/** Two blasts and quick flashes, so many seconds into a warning from an SUV. */
export function suvSignals(seconds: number): { isHonking: boolean; isFlashing: boolean } {
  const inCycle = seconds % SUV_CYCLE_SECONDS;
  const isHonking = SUV_BLASTS.some(([from, to]) => inCycle >= from && inCycle < to);
  return { isHonking, isFlashing: isHonking && inCycle % 0.24 < 0.12 };
}
