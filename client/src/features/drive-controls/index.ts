import { hasClutch } from "../../sim/ride/engine";
import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, icon, slots } from "../../game/shell";
import { createHeatRing } from "./brake-heat";
import { addGearButtons } from "./gear-buttons";
import { addLayoutSetting } from "./layout-setting";
import { retireSteeringHint } from "./steering-hint";
import { addSteeringSettings } from "./steering-settings";

const ICONS = {
  gas: `<path d="M5 9l7-7 7 7M8 18l4 4 4-4M12 5v14"/>`,
  brake: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 6.4v.01M17.6 12v.01M12 17.6v.01M6.4 12v.01"/><path d="M18 6a8.5 8.5 0 0 1 2.5 6" stroke-width="4"/>`,
  lift: `<circle cx="6.5" cy="17.5" r="3.5"/><circle cx="17.5" cy="10" r="3.5"/><path d="M6.5 17.5l5-6.5 6-1M11.5 11L9 7.5M4 9V3M1.8 5.2L4 3l2.2 2.2"/>`,
  clutch: `<path d="M4 8.5h6.5l8.5 3.2M4 14h4"/><path d="M4 5.5v11.5"/><path d="M9 18c4 1.6 7.5.6 9.5-2.2M18.8 19v-3.6h-3.6"/>`,
  stand: `<circle cx="13" cy="4" r="2"/><path d="M12.5 8L9.5 13l4 2.5-1.5 5M12.5 8l2.5 3.2 4 .3M4 20.5h16"/>`,
  backUp: `<path d="M12 4v13M6.500 11.500L12 17l5.500-5.500M5 20.500h14"/>`,
  horn: `<path d="M3.5 10v4H7l8 4.5v-13L7 10z"/><path d="M18.3 9.2a4 4 0 0 1 0 5.6"/>`,
};

/** Metres per second below which the feet can reach the road, so the button to stand up makes way for backing up. */
const FEET_DOWN_SPEED = 0.5;

export default {
  mount(game) {
    const { controls } = game;
    const pad = build(`<div id="steer-pad"><span>Belok</span></div>`);
    const rearBrake = build(`<button type="button" id="rear-brake" aria-label="Rem belakang">${icon(ICONS.brake)}Belakang</button>`);
    const stand = build(`<button type="button" id="stand" aria-pressed="false">${icon(ICONS.stand)}Berdiri</button>`);
    const backUp = build(`<button type="button" id="back-up">${icon(ICONS.backUp)}Mundur</button>`);
    const lift = build(`<button type="button" id="lift">${icon(ICONS.lift)}Angkat</button>`);
    const clutch = build(`<button type="button" id="clutch">${icon(ICONS.clutch)}Kopling</button>`);
    const horn = build(`<button type="button" id="horn" aria-label="Klakson">${icon(ICONS.horn)}</button>`);
    const frontBrake = build(`<button type="button" id="front-brake" aria-label="Rem depan">${icon(ICONS.brake)}Depan</button>`);
    const throttle = build(`<button type="button" id="throttle">${icon(ICONS.gas)}Gas</button>`);
    slots.controls.prepend(pad);
    slots.controls.append(rearBrake, stand, backUp, lift, clutch, horn, frontBrake, throttle);
    controls.bindSteerPad(pad, find(pad, "span"));
    game.events.on("screen", () => controls.releaseTouches());
    controls.bindButtons({ throttle, frontBrake, rearBrake, horn, lift, clutch, backUp });
    controls.bindThrottle(throttle);
    const showFrontHeat = createHeatRing(frontBrake);
    const showRearHeat = createHeatRing(rearBrake);
    game.onFrame((seconds) => {
      const { tuning } = game.bikeSpec;
      const isClutched = hasClutch(tuning);
      throttle.lastChild!.textContent = tuning.isPedalled ? "Kayuh" : "Gas";
      const isWalking = game.ride.speed < FEET_DOWN_SPEED && game.ride.crashSecondsLeft === 0;
      stand.hidden = isWalking;
      backUp.hidden = !isWalking;
      stand.classList.toggle("sprints", Boolean(tuning.sprint));
      if (tuning.sprint) stand.style.setProperty("--breath", game.ride.breath.toFixed(2));
      lift.hidden = isClutched;
      clutch.hidden = !isClutched;
      showFrontHeat(game.telemetry.frontBrakeHeat, seconds);
      showRearHeat(game.telemetry.rearBrakeHeat, seconds);
      if (isClutched) clutch.style.setProperty("--revs", game.telemetry.engineSpeed.toFixed(2));
    });

    const toggleStanding = () => {
      controls.isStanding = !controls.isStanding;
      stand.setAttribute("aria-pressed", String(controls.isStanding));
    };
    stand.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      toggleStanding();
    });
    game.onKey("KeyF", toggleStanding);

    addLayoutSetting();
    addSteeringSettings(controls, find(pad, "span"));
    addGearButtons(game);
    retireSteeringHint(pad, controls);
  },
} satisfies Feature;
