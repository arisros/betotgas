import { FADE_START } from "../../sim/ride/brakes";

/** Heat at which the ring starts to show and at which it is fully there. One firm stop is enough. */
const SHOWS = { from: 0.02, fully: 0.06 };

/** The ring around a brake button. It is full where the brake starts to lose force. */
export function heatRing(heat: number): { filled: number; opacity: number; isFading: boolean } {
  const shown = (heat - SHOWS.from) / (SHOWS.fully - SHOWS.from);
  return { filled: Math.min(heat / FADE_START, 1), opacity: Math.min(Math.max(shown, 0), 1), isFading: heat > FADE_START };
}

export function showHeat(button: HTMLElement, heat: number): void {
  const { filled, opacity, isFading } = heatRing(heat);
  button.style.setProperty("--heat", filled.toFixed(2));
  button.style.setProperty("--heat-opacity", opacity.toFixed(2));
  button.classList.toggle("fades", isFading);
}
