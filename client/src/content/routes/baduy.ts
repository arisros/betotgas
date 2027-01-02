import type { RouteSpec } from "../../sim/road/route";
import shape from "./shapes/baduy";
import { home } from "../homes";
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
  photoSpots: [
    { name: "Lembah Bambu", s: 520, side: -1 },
    { name: "Lembah Babakan", s: 2900, side: 1 },
    { name: "Lembah Kipar", s: 2030, side: -1 },
    { name: "Rumah Baduy", s: 3833, side: 1 },
    { name: "Tugu Ciboleger", s: 3966, side: -1 },
  ],
  buildings: [
    { model: "rumah_baduy", s: 3845, d: 29.5, turn: 0.35, height: 2, radius: 13 },
    { model: "tugu_ciboleger", s: 3966, d: -23, turn: -0.6, height: 1, radius: 6.5 },
    // Homes in the villages along the way.
    home(43, 20, 0, -1.5), home(51, -20, -0.2, -1.5), home(66, 21, 0.2, -1.5), home(78, -20, -0.1, -1.5),
    home(105, -20, 0, -1.5), home(176, 20, 0.2, -1.5), home(200, 20, 0.2, -1.5), home(224, 20, 0.1, -1.5),
    home(326, -21, 0.1, -1.5), home(347, -21, -0.2, -1.5), home(423, 21, -0.1, 2.5), home(446, 21, 0, 2.5),
    home(784, 21, 0.1, 2.5), home(785, -20, -0.2, -1.5), home(814, -21, 0.1, -1.5), home(960, 20, 0, -1.5),
    home(988, -20, 0.1, -1.5), home(1043, 21, -0.2, -1.5), home(1386, -21, 0, -1.5), home(1415, -20, -0.1, -1.5),
    home(1440, -21, 0.2, -1.5), home(1469, 21, -0.2, 2.5), home(1495, 22, -0.2, 2.5), home(1518, 22, 0, 2.5),
    home(1654, -21, -0.2, -1.5), home(1670, 21, 0.1, 2.5), home(1680, -20, -0.1, -1.5),
    home(2001, -20, 0.1, -1.5), home(2002, 20, 0, -1.5), home(2028, 20, 0, -1.5), home(2515, -20, -0.2, -1.5),
    home(2515, 21, 0, -1.5), home(2545, -20, 0.2, -1.5), home(2568, -20, 0.2, -1.5), home(2596, 20, 0.2, -1.5),
    home(2620, 21, -0.2, -1.5), home(3019, -20, 0, -1.5), home(3033, 20, -0.2, -1.5), home(3044, -20, -0.2, -1.5),
    home(3163, 20, 0.1, -1.5), home(3177, -22, -0.2, 2.5), home(3189, 20, 0.2, -1.5), home(3222, -21, -0.2, 2.5),
    home(3444, -21, 0.2, 2.5), home(3470, -22, -0.2, 2.5), home(3510, 20, -0.1, -1.5), home(3529, 20, -0.2, -1.5),
    home(3547, 21, -0.1, -1.5), home(3614, -21, 0.1, 2.5), home(3632, -21, 0.2, 2.5), home(3654, -21, 0, 2.5),
    home(3731, 20, 0, -1.5), home(3792, 20, 0, -1.5), home(3816, 20, 0.2, -1.5), home(3864, -21, 0.1, 2.5),
    home(3867, 20, -0.2, -1.5),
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
    { s: 2044, side: -1 },
    { s: 3060, side: 1 }, { s: 3073, side: 1 }, { s: 3086, side: 1 },
    { s: 3780, side: -1, stall: "lapak_madu" }, { s: 3793, side: -1 }, { s: 3806, side: -1, stall: "lapak_madu" },
  ],
} satisfies RouteSpec;
