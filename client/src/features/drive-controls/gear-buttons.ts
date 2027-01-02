import type { Game } from "../../game/game";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, icon, slots } from "../../game/shell";
import { hasClutch } from "../../sim/ride/engine";

const gearbox = defineSetting("gearbox", ["automatic", "manual"]);

const PRESSES = [
  { way: 1, id: "gear-up", key: "KeyE", label: "Naik gigi", text: "Naik", arrow: `<path d="M5 15l7-7 7 7"/>` },
  { way: -1, id: "gear-down", key: "KeyQ", label: "Turun gigi", text: "Turun", arrow: `<path d="M5 9l7 7 7-7"/>` },
] as const;

export function addGearButtons(game: Game): void {
  const { controls } = game;
  const buttons = PRESSES.map(({ way, id, key, label, text, arrow }) => {
    const button = build(`<button type="button" id="${id}" class="gear" aria-label="${label}">${icon(arrow)}${text}</button>`);
    const press = () => {
      if (!button.hidden) controls.gearPedal.press(way);
    };
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      press();
    });
    game.onKey(key, press);
    return button;
  });
  slots.controls.append(...buttons);
  slots.settings.controls.append(settingRow("Gigi motor kopling", gearbox, [["automatic", "Otomatis"], ["manual", "Manual"]]));
  gearbox.watch((value) => (controls.isManual = value === "manual"));
  game.events.on("screen", () => controls.gearPedal.release());
  game.onFrame(() => {
    const isHidden = !controls.isManual || !hasClutch(game.bikeSpec.tuning);
    for (const button of buttons) {
      button.hidden = isHidden;
      button.dataset.gear = String(game.ride.gear + 1);
    }
  });
}
