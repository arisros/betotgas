import { defineSetting } from "../../game/settings";
import { choiceRow, settingRow } from "../../game/setting-rows";
import { build, slots } from "../../game/shell";
import type { Controls } from "../../input/controls";
import { SENSITIVITIES } from "../../input/sensitivity";
import { needsTiltPermission, requestTilt } from "../../input/tilt";
import { nearestStraight, STRAIGHT_POSITIONS } from "./straight";

const FEEDBACK_MS = 1800;

const steering = defineSetting("steering", ["slide", "tilt"]);
const sensitivity = defineSetting("sensitivity", SENSITIVITIES);
const straight = defineSetting("tilt-straight", STRAIGHT_POSITIONS);

export function addSteeringSettings(controls: Controls, arrows: HTMLElement): void {
  const mode = choiceRow("Belok", [["slide", "Geser jari"], ["tilt", "Miringin HP"]], async (choice) => {
    if (choice === "slide") steerBy(false);
    else await tryTilt();
    steering.set(controls.isTiltSteering ? "tilt" : "slide");
  });
  const refusal = build(`<p role="status"></p>`);
  const response = settingRow("Respon setir", sensitivity, [["low", "Kalem"], ["medium", "Biasa"], ["high", "Peka"]]);
  const straighten = build(`<button type="button" id="straighten">Lurusin setir</button>`);
  slots.settings.controls.append(mode.root, refusal, straighten, response);

  const steerBy = (isTilt: boolean) => {
    controls.isTiltSteering = isTilt;
    arrows.hidden = isTilt;
    straighten.hidden = !isTilt;
    mode.show(isTilt ? "tilt" : "slide");
    refusal.textContent = "";
  };
  /** Must run inside a tap, or an iPhone refuses. */
  const tryTilt = async () => {
    const isAllowed = await requestTilt();
    steerBy(isAllowed);
    if (!isAllowed) refusal.textContent = "Sensornya ditolak. Izinin gerak dan orientasi di browser.";
  };

  const mustAskAgain = steering.value === "tilt" && needsTiltPermission();
  steerBy(steering.value === "tilt" && !mustAskAgain);
  // An iPhone forgets the permission when the page closes, so the first tap asks for it again.
  if (mustAskAgain) {
    document.addEventListener("click", ({ target }) => {
      if (!mode.root.contains(target as Node)) void tryTilt();
    }, { once: true, capture: true });
  }

  sensitivity.watch((value) => (controls.sensitivity = value));

  let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  straighten.addEventListener("click", () => {
    if (controls.tilt !== null) straight.set(nearestStraight(controls.tilt));
    straighten.textContent = controls.tilt === null ? "Sensor belum kebaca" : "Sip, udah lurus";
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => (straighten.textContent = "Lurusin setir"), FEEDBACK_MS);
  });
  straight.watch((degrees) => (controls.straightTilt = Number(degrees)));
}
