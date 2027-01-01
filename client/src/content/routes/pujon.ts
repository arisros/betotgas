import type { RouteSpec } from "../../sim/road/route";
import shape from "./shapes/pujon";
import { shop } from "../shops";

export default {
  id: "pujon",
  name: "Pujon–Coban Rondo",
  credit: "© OpenStreetMap contributors",
  startHeight: 60,
  ...shape,
  climate: "highland",
  air: "morning",
  // Gunung Panderman, above Batu.
  mountain: { bearing: 1.2, rise: 0.2 },
  skies: [
    { s: 0, sky: "morning" }, { s: 600, sky: "cloudy" }, { s: 1100, sky: "overcast" }, { s: 1480, sky: "overcast" },
    { s: 2300, sky: "cloudy" }, { s: 3200, sky: "bright" }, { s: 4000, sky: "bright" }, { s: 4800, sky: "dusk" },
  ],
  mist: [{ start: 500, end: 1550 }],
  landmarks: [
    { s: 180, name: "Mantung" }, { s: 1690, name: "Pujon" }, { s: 3850, name: "Pandesari" },
    { s: 4800, name: "Coban Rondo" },
  ],
  // The cow statue stands where the road to the waterfall leaves on the right. The waterfall itself is not on the route.
  buildings: [
    { model: "gerbang_coban_rondo", s: 4800, d: 22, turn: 1.0, height: 0, radius: 14 },
    // Shops of the roadside.
    shop("padang", 90, 1), shop("indomart", 405, -1), shop("indomart", 813, -1),
    shop("pecel", 1128, -1), shop("padang", 1443, -1), shop("indomart", 1854, -1),
    shop("indomart", 2412, -1), shop("pecel", 2727, 1), shop("padang", 3042, -1),
    shop("indomart", 3414, 1), shop("mbg", 3729, 1), shop("pecel", 4044, 1),
    shop("pecel", 4455, -1), shop("indomart", 4848, 1),
  ],
  // Rice terraces below a forested hill, the view the road to Malang is known for.
  paddies: [
    { start: 200, end: 900, side: -1 },
    { start: 1860, end: 2450, side: -1 },
    { start: 2560, end: 3200, side: -1 },
    { start: 3320, end: 3800, side: -1 },
  ],
  speedBumps: [],
  wetZone: { start: 1150, end: 1450 },
  stops: [
    { s: 130, side: -1, stall: "lapak_sate" }, { s: 560, side: -1, stall: "lapak_susu" },
    { s: 960, side: 1, stall: "lapak_sayur" },
    { s: 1560, side: -1, stall: "lapak_ruko" }, { s: 1573, side: 1, stall: "lapak_ruko" },
    { s: 1620, side: -1, stall: "lapak_susu" }, { s: 1640, side: 1, stall: "lapak_ruko" },
    { s: 1680, side: -1, stall: "lapak_ruko" }, { s: 1710, side: 1 },
    { s: 1740, side: -1, stall: "lapak_sate" }, { s: 1760, side: 1, stall: "lapak_ruko" },
    { s: 1800, side: -1, stall: "lapak_ruko" }, { s: 1830, side: 1, stall: "lapak_sayur" },
    { s: 2500, side: -1, stall: "lapak_sayur" }, { s: 2513, side: -1, stall: "lapak_sayur" },
    { s: 3240, side: -1 }, { s: 3252, side: -1 }, { s: 3264, side: -1 }, { s: 3276, side: 1 }, { s: 3288, side: 1 },
    { s: 3300, side: 1 },
    { s: 3850, side: -1, stall: "lapak_susu" }, { s: 3863, side: -1, stall: "lapak_ruko" },
    { s: 4420, side: 1, stall: "lapak_sate" }, { s: 4433, side: 1, stall: "lapak_sate" },
    { s: 4700, side: -1, stall: "lapak_sayur" }, { s: 4880, side: -1, stall: "lapak_susu" },
  ],
} satisfies RouteSpec;
