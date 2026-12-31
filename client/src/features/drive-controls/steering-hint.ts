import { defineSetting } from "../../game/settings";
import type { Controls } from "../../input/controls";
import { SlideCount } from "./slide-count";

const SLIDES_TO_LEARN = 3;

const hint = defineSetting("steering-hint", ["shown", "learned"]);

/** Takes the arrows away for good once the rider has slid to steer a few times. The pad keeps working. */
export function retireSteeringHint(pad: HTMLElement, controls: Controls): void {
  const count = new SlideCount();
  hint.watch((value) => pad.classList.toggle("is-learned", value === "learned"));
  pad.addEventListener("pointerdown", ({ clientX }) => {
    if (!controls.isTiltSteering) count.land(clientX);
  });
  pad.addEventListener("pointermove", ({ clientX }) => {
    count.moveTo(clientX);
    if (hint.value === "shown" && count.slides >= SLIDES_TO_LEARN) hint.set("learned");
  });
  for (const end of ["pointerup", "pointercancel"]) window.addEventListener(end, () => count.lift());
}
