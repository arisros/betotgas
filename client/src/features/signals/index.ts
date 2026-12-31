import "./style.css";
import type { Feature } from "../../game/feature";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, icon, slots } from "../../game/shell";
import { SelfCancel, type SignalSide } from "./self-cancel";

const visibility = defineSetting("signal-buttons", ["shown", "hidden"]);

const BUTTONS: readonly { side: SignalSide; label: string; key: string; arrow: string }[] = [
  { side: "left", label: "Sein kiri", key: "Comma", arrow: `<path d="M3 12l8-7v4h9v6h-9v4z"/>` },
  { side: "right", label: "Sein kanan", key: "Period", arrow: `<path d="M21 12l-8-7v4H4v6h9v4z"/>` },
];

export default {
  mount(game) {
    const signal = new SelfCancel();
    const buttons = BUTTONS.map(({ side, label, key, arrow }) => {
      const button = build(
        `<button type="button" id="signal-${side}" class="signal" aria-label="${label}" aria-pressed="false">${icon(arrow)}</button>`,
      );
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        signal.toggle(side);
      });
      game.onKey(key, () => signal.toggle(side));
      slots.controls.append(button);
      return { side, button };
    });
    slots.settings.view.append(settingRow("Tombol sein", visibility, [["shown", "Tampil"], ["hidden", "Sembunyi"]]));
    visibility.watch((value) => {
      const isHidden = value === "hidden";
      for (const { button } of buttons) button.hidden = isHidden;
      if (isHidden) signal.clear();
    });
    game.events.on("crash", () => signal.clear());
    game.events.on("leave", () => signal.clear());
    game.onFrame(() => {
      signal.update(game.ride.lean);
      const { lights } = game.bike;
      const next = signal.side ?? "off";
      if (lights.signal === next) return;
      lights.signal = next;
      for (const { side, button } of buttons) button.setAttribute("aria-pressed", String(signal.side === side));
    });
  },
} satisfies Feature;
