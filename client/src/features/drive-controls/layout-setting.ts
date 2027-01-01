import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { slots } from "../../game/shell";

/** A computer or a tablet. One side of a phone is always shorter than this. */
const hasSpace = matchMedia("(pointer: fine), (min-width: 600px) and (min-height: 600px)");
/** Other features hide their extras under `body.is-minimal`, and keys keep working. */
const layout = defineSetting("ride-buttons", hasSpace.matches ? ["full", "minimal"] : ["minimal", "full"]);

export function addLayoutSetting(): void {
  slots.settings.controls.append(settingRow("Tombol di layar", layout, [["minimal", "Minimal"], ["full", "Lengkap"]]));
  layout.watch((value) => document.body.classList.toggle("is-minimal", value === "minimal"));
}
