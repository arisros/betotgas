import type { Feature } from "../../game/feature";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { slots } from "../../game/shell";
import type { GraphicsLevel } from "../../render/graphics";

const graphics = defineSetting<GraphicsLevel>("graphics", ["auto", "realistic", "light"]);

export default {
  mount(game) {
    slots.settings.view.append(settingRow("Grafik", graphics, [["light", "Ringan"], ["auto", "Otomatis"], ["realistic", "Realistis"]]));
    graphics.watch((level) => game.stage.setGraphics(level));
  },
} satisfies Feature;
