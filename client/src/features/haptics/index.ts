import type { Feature } from "../../game/feature";
import { defineSetting } from "../../game/settings";
import { settingRow } from "../../game/setting-rows";
import { slots } from "../../game/shell";
import { Knocks } from "../../sim/ride/knocks";
import { Shaker } from "./pulse";

const vibration = defineSetting("vibration", ["on", "off"]);

export default {
  mount(game) {
    // Safari on iPhone cannot vibrate, so the choice would do nothing there.
    if (!("vibrate" in navigator)) return;
    slots.settings.controls.append(settingRow("Getar", vibration, [["on", "Nyala"], ["off", "Mati"]]));

    const knocks = new Knocks();
    const shaker = new Shaker((milliseconds) => navigator.vibrate(milliseconds));
    game.onFrame((_seconds, now) => {
      const felt = knocks.read(game.telemetry);
      if (vibration.value === "on" && game.isPlaying && game.screen !== "pause") shaker.shake(felt, now);
    });
  },
} satisfies Feature;
