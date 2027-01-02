import type { RouteSpec } from "../../sim/road/route";
import shape from "./shapes/lawu";
import { shop } from "../shops";

export default {
  id: "lawu",
  name: "Gunung Lawu",
  credit: "© OpenStreetMap contributors",
  startHeight: 60,
  ...shape,
  climate: "mountain",
  air: "morning",
  skies: [
    { s: 0, sky: "sunrise" }, { s: 1100, sky: "morning" }, { s: 1700, sky: "cloudy" }, { s: 2200, sky: "overcast" },
    { s: 2680, sky: "overcast" }, { s: 3400, sky: "bright" },
  ],
  mountain: { bearing: 0.12, rise: 0.3 },
  mist: [{ start: 1900, end: 3150 }],
  landmarks: [
    { s: 214, name: "Gondosuli" }, { s: 535, name: "Embun Lawu" }, { s: 3015, name: "Cemoro Kandang" },
    { s: 3218, name: "Batas Jateng-Jatim" }, { s: 3724, name: "Cemoro Sewu" },
  ],
  buildings: [
    { model: "gerbang_cemoro_sewu", s: 3724, d: -23.5, turn: -0.6, height: 0.6, radius: 7.5 },
    // Shops of the roadside.
    shop("pecel", 90, 1), shop("pecel", 411, -1), shop("indomart", 711, -1),
    shop("mbg", 1011, -1), shop("pecel", 1311, -1), shop("padang", 1611, -1),
    shop("indomart", 2124, -1), shop("mbg", 2478, -1), shop("pecel", 2778, 1),
    shop("padang", 3135, -1), shop("indomart", 3477, -1),
  ],
  speedBumps: [],
  gravel: [
    { s: 197, d: -2.6, length: 14, width: 1.2 }, { s: 541, d: -2.6, length: 14, width: 1.2 },
    { s: 924, d: -2.5, length: 7, width: 1.3 }, { s: 1279, d: -2.5, length: 8, width: 1.3 },
    { s: 1502, d: -2.5, length: 8, width: 1.3 }, { s: 2113, d: 2.4, length: 8, width: 1.4 },
    { s: 2958, d: 2.4, length: 7, width: 1.4 }, { s: 3097, d: -2.5, length: 8, width: 1.3 },
    { s: 3450, d: -2.5, length: 8, width: 1.3 }, { s: 3660, d: -2.6, length: 14, width: 1.2 },
  ],
  wetZone: { start: 2280, end: 2620 },
  guidePosts: true,
  stops: [
    { s: 190, side: -1 }, { s: 203, side: -1, stall: "lapak_sate" },
    { s: 535, side: -1 }, { s: 548, side: -1, stall: "lapak_stroberi" },
    { s: 1560, side: 1, stall: "lapak_stroberi" },
    { s: 2975, side: -1, stall: "lapak_sate" }, { s: 2988, side: -1 }, { s: 3001, side: -1, stall: "lapak_sate" },
    { s: 3014, side: -1, stall: "lapak_stroberi" }, { s: 3027, side: -1, stall: "lapak_sate" },
    { s: 3205, side: 1, stall: "lapak_stroberi" },
    { s: 3640, side: -1, stall: "lapak_sate" }, { s: 3653, side: -1 }, { s: 3666, side: -1, stall: "lapak_stroberi" },
    { s: 3679, side: -1, stall: "lapak_sate" },
    { s: 3754, side: -1 }, { s: 3767, side: -1, stall: "lapak_stroberi" },
    { s: 3700, side: 1 }, { s: 3713, side: 1, stall: "lapak_sate" }, { s: 3726, side: 1, stall: "lapak_stroberi" },
    { s: 3739, side: 1, stall: "lapak_sate" },
  ],
} satisfies RouteSpec;
