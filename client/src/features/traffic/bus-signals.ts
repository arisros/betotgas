const CYCLE_SECONDS = 3.4;
const HORN_SECONDS = 1.6;
const FLASH_SECONDS = 0.2;

/** The long horn and the flashing headlights, so many seconds into a warning. */
export function busSignals(seconds: number): { isHonking: boolean; isFlashing: boolean } {
  const inCycle = seconds % CYCLE_SECONDS;
  const isHonking = inCycle < HORN_SECONDS;
  return { isHonking, isFlashing: isHonking && inCycle % (FLASH_SECONDS * 2) < FLASH_SECONDS };
}
