import { FADE_START } from "../../sim/ride/brakes";

/** Heat at which the ring starts to show, above that of one hard stop from 60 km/h, and at which it is fully there. */
const SHOWS = { from: 0.15, fully: 0.25 };

/** The ring around a brake button: how much of it is filled, how clearly it shows and whether the brake loses force. */
export function heatRing(heat: number): { filled: number; opacity: number; isFading: boolean } {
  const shown = (heat - SHOWS.from) / (SHOWS.fully - SHOWS.from);
  return { filled: heat, opacity: Math.min(Math.max(shown, 0), 1), isFading: heat > FADE_START };
}

export function showHeat(button: HTMLElement, heat: number): void {
  const { filled, opacity, isFading } = heatRing(heat);
  button.style.setProperty("--heat", filled.toFixed(2));
  button.style.setProperty("--heat-opacity", opacity.toFixed(2));
  button.classList.toggle("fades", isFading);
}
