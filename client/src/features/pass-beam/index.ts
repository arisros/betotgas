import "./style.css";
import type { Feature } from "../../game/feature";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, icon, slots } from "../../game/shell";

const visibility = defineSetting("pass-beam-button", ["shown", "hidden"]);
const HIGH_BEAM = `<path d="M13 5.5c5 0 8 2.6 8 6.5s-3 6.5-8 6.5c-1.4-4.3-1.4-8.7 0-13zM9 7H3M8.3 10.3H3M8.3 13.7H3M9 17H3"/>`;

/** Lights the road ahead of the rider's own bike, and flashes the high beam while the button is held. */
export default {
  mount(game) {
    const button = build(`<button type="button" id="pass-beam" aria-label="Pass beam">${icon(HIGH_BEAM)}</button>`);
    slots.controls.append(button);
    slots.settings.view.append(settingRow("Tombol lampu dim", visibility, [["shown", "Tampil"], ["hidden", "Sembunyi"]]));
    visibility.watch((value) => (button.hidden = value === "hidden"));
    let pointer: number | null = null;
    let isKeyDown = false;
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pointer = event.pointerId;
    });
    button.addEventListener("lostpointercapture", (event) => {
      if (event.pointerId === pointer) pointer = null;
    });
    game.onKey("KeyP", () => (isKeyDown = true));
    window.addEventListener("keyup", ({ code }) => {
      if (code === "KeyP") isKeyDown = false;
    });
    const letGo = () => {
      pointer = null;
      isKeyDown = false;
    };
    window.addEventListener("blur", letGo);
    game.events.on("screen", letGo);

    let canThrowBeam = false;
    // The fastest graphics have no shadows, and go without this light too.
    game.stage.onQuality(({ shadowSize }) => (canThrowBeam = shadowSize > 0));
    game.onFrame(() => {
      const { lights } = game.bike;
      lights.beam.visible = canThrowBeam;
      lights.isPassing = pointer !== null || isKeyDown;
      button.classList.toggle("held", lights.isPassing);
    });
  },
} satisfies Feature;
