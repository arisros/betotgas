import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { slots } from "../../game/shell";

/** The first is the default. Other features hide their extras under `body.is-minimal`, and keys keep working. */
const layout = defineSetting("ride-buttons", ["minimal", "full"]);

export function addLayoutSetting(): void {
  slots.settings.controls.append(settingRow("Tombol di layar", layout, [["minimal", "Minimal"], ["full", "Lengkap"]]));
  layout.watch((value) => document.body.classList.toggle("is-minimal", value === "minimal"));
}
