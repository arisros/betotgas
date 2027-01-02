import type { RouteSpec } from "../../sim/road/route";
import shape from "./shapes/mandalika";

export default {
  id: "mandalika",
  name: "Mandalika",
  credit: "© OpenStreetMap contributors",
  startHeight: 60,
  ...shape,
  // The real track lies between low hills by the sea, and is drawn level.
  slope: { average: 0, waves: [] },
  banks: [{ start: 0, left: "flat", right: "flat" }],
  circuit: { halfWidth: 7.5 },
  climate: "lowland",
  air: "morning",
  skies: [
    { s: 0, sky: "morning" }, { s: 700, sky: "bright" }, { s: 1700, sky: "cloudy" }, { s: 2450, sky: "overcast" },
    { s: 2780, sky: "overcast" }, { s: 3300, sky: "dusk" }, { s: 4000, sky: "sunset" },
  ],
  landmarks: [
    { s: 240, name: "Tikungan Pertama" }, { s: 2010, name: "Tikungan Balik" }, { s: 3555, name: "Tikungan Jepit" },
    { s: 3730, name: "Tikungan Akhir" }, { s: 4050, name: "Paddock" },
  ],
  speedBumps: [],
  wetZone: { start: 2590, end: 2740 },
  stops: [],
} satisfies RouteSpec;
