import { FADE_START } from "../../sim/ride/brakes";

/** Heat at which the ring starts to show and at which it is fully there. One firm stop is enough. */
const SHOWS = { from: 0.02, fully: 0.06 };
/** Beats per second where the brake starts to fade and at full heat. More than three flashes a second can harm people. */
const BEATS = { slowest: 0.8, fastest: 2.8 };
const DIMMEST = 0.3;

/** The ring around a brake button. It is full where the brake starts to lose force. */
export function heatRing(heat: number): { filled: number; opacity: number; isFading: boolean } {
  const shown = (heat - SHOWS.from) / (SHOWS.fully - SHOWS.from);
  return { filled: Math.min(heat / FADE_START, 1), opacity: Math.min(Math.max(shown, 0), 1), isFading: heat > FADE_START };
}

/** Beats so far after one frame. They add up, so a beat never jumps when the brake gets hotter. */
export function nextBeat(beat: number, heat: number, seconds: number): number {
  if (heat <= FADE_START) return 0;
  const depth = Math.min((heat - FADE_START) / (1 - FADE_START), 1);
  return beat + (BEATS.slowest + depth * (BEATS.fastest - BEATS.slowest)) * seconds;
}

/** How clearly the ring shows within a beat, which starts bright. */
export const beatGlow = (beat: number) => DIMMEST + (1 - DIMMEST) * (0.5 + 0.5 * Math.cos(2 * Math.PI * beat));

const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Shows the heat of one brake around its button. */
export function createHeatRing(button: HTMLElement): (heat: number, seconds: number) => void {
  let beat = 0;
  return (heat, seconds) => {
    const { filled, opacity, isFading } = heatRing(heat);
    beat = calm.matches ? 0 : nextBeat(beat, heat, seconds);
    button.style.setProperty("--heat", filled.toFixed(2));
    button.style.setProperty("--heat-opacity", (opacity * beatGlow(beat)).toFixed(2));
    button.classList.toggle("fades", isFading);
  };
}
