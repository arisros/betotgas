import type { RouteSpec } from "../../sim/road/route";
import shape from "./shapes/baduy";
import { shop } from "../shops";

export default {
  id: "baduy",
  name: "Baduy",
  credit: "© OpenStreetMap contributors",
  startHeight: 60,
  ...shape,
  air: "morning",
  skies: [
    { s: 0, sky: "morning" }, { s: 900, sky: "bright" }, { s: 1700, sky: "cloudy" }, { s: 2200, sky: "overcast" },
    { s: 2630, sky: "overcast" }, { s: 3300, sky: "dusk" }, { s: 3960, sky: "sunset" },
  ],
  mist: [{ start: 1000, end: 2000 }],
  landmarks: [
    { s: 1295, name: "Tikungan Balik" }, { s: 1939, name: "Kipar" },
    { s: 3071, name: "Babakanpeundeuy" }, { s: 3962, name: "Tugu Ciboleger" },
  ],
  buildings: [
    { model: "rumah_baduy", s: 3845, d: 29.5, turn: 0.35, height: 2, radius: 13 },
    { model: "tugu_ciboleger", s: 3966, d: -23, turn: -0.6, height: 1, radius: 6.5 },
    // Shops of the roadside.
    shop("pecel", 309, 1), shop("indomart", 609, 1), shop("indomart", 1113, 1),
    shop("pecel", 1440, 1), shop("padang", 1749, 1), shop("indomart", 2112, 1),
    shop("mbg", 2412, 1), shop("pecel", 2712, -1), shop("pecel", 3111, -1),
    shop("indomart", 3411, -1), shop("mbg", 3714, -1),
  ],
  speedBumps: [3700],
  potholes: [
    { s: 710, d: 1.5, length: 1, width: 0.8, depth: 0.06 },
    { s: 713, d: -1.2, length: 0.8, width: 0.6, depth: 0.05 },
    { s: 2180, d: -2.2, length: 0.8, width: 0.7, depth: 0.05 },
    { s: 2840, d: -1.4, length: 1.1, width: 0.8, depth: 0.06 },
  ],
  gravel: [{ s: 1295, d: -2.3, length: 7, width: 1.3 }, { s: 3235, d: -2.3, length: 6, width: 1.3 }],
  wetZone: { start: 2250, end: 2600 },
  guidePosts: true,
  stops: [
    { s: 180, side: -1 }, { s: 193, side: -1 },
    { s: 560, side: 1 }, { s: 571, side: 1 }, { s: 582, side: 1 },
    { s: 1939, side: 1 }, { s: 1952, side: 1, stall: "lapak_madu" },
    { s: 3060, side: 1 }, { s: 3073, side: 1 }, { s: 3086, side: 1 },
    { s: 3780, side: -1, stall: "lapak_madu" }, { s: 3793, side: -1 }, { s: 3806, side: -1, stall: "lapak_madu" },
  ],
} satisfies RouteSpec;
