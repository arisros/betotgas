import "./style.css";
import type { Feature } from "../../game/feature";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, find, slots } from "../../game/shell";
import { bendAhead, type BendShape, planBends } from "./bends";

const mode = defineSetting("bend-sign", ["always", "alert", "hidden"]);

/** Arrows to the left. The sign is mirrored for a bend to the right. */
const ARROWS: Record<BendShape, string> = {
  slight: "M35 45V35L23 21M22 31V20h11",
  sharp: "M38 44V32c0-5-3-7-7-7H21M27 18l-7 7 7 7",
  hairpin: "M39 44V27a8.500 8.500 0 0 0-17 0v13M15 34l7 7 7-7",
};

export default {
  mount(game) {
    const { road } = game;
    let plan = planBends(road, game.bikeSpec.tuning);
    const sign = build(`
      <div id="bend-alert" hidden>
        <svg viewBox="0 0 60 60" aria-hidden="true"><rect x="11" y="11" width="38" height="38" rx="5" transform="rotate(45 30 30)"/><path/></svg>
        <b>Rem</b>
      </div>`);
    slots.hud.append(sign);
    slots.settings.view.append(settingRow("Rambu tikungan", mode, [["always", "Selalu"], ["alert", "Pas ngebut"], ["hidden", "Mati"]]));
    const arrow = sign.querySelector("path")!;
    const brake = find(sign, "b");

    let isAlertOn = false;
    game.onFrame(() => {
      const { ride, bikeSpec: { tuning } } = game;
      if (plan.tuning !== tuning) plan = planBends(road, tuning, plan.bends);
      const isRiding = game.screen === "ride" && mode.value !== "hidden" && ride.crashSecondsLeft === 0 && !ride.finished;
      const ahead = isRiding ? bendAhead(plan, ride, isAlertOn) : null;
      isAlertOn = ahead?.isTooFast ?? false;
      sign.hidden = !ahead || (mode.value === "alert" && !ahead.isTooFast);
      if (!ahead || sign.hidden) return;
      arrow.setAttribute("d", ARROWS[ahead.shape]);
      sign.classList.toggle("is-right", ahead.side === "right");
      sign.classList.toggle("is-too-fast", ahead.isTooFast);
      brake.hidden = !ahead.isTooFast;
    });
  },
} satisfies Feature;
