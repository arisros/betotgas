import type { RouteSpec } from "../../sim/road/route";
import { home } from "../homes";
import { shop } from "../shops";

export default {
  id: "bukit-kopi",
  name: "Bukit Kopi",
  startHeight: 60,
  skies: [{ s: 0, sky: "dusk" }, { s: 380, sky: "cloudy" }, { s: 660, sky: "overcast" }, { s: 840, sky: "overcast" }, { s: 1180, sky: "sunset" }],
  segments: [
    [80, 0], [60, 90], [30, 0], [70, -70], [50, 0], [60, 55], [30, 0],
    [65, -48], [40, 0], [90, 130], [60, 0], [70, -60], [25, 0], [60, 50],
    [80, 0], [80, -110], [50, 0], [70, 75], [30, 0], [100, 0],
  ],
  slope: { average: -0.035, waves: [{ height: 0.035, length: 47 }, { height: 0.015, length: 19 }] },
  photoSpots: [
    { name: "Lembah Kopi", s: 330, side: -1 },
    { name: "Senja Bukit Kopi", s: 1160, side: -1 },
  ],
  buildings: [
    // Homes in the villages along the way.
    home(48, 21, 0.2, 2.5), home(51, -20, -0.2, -1.5), home(71, 21, -0.2, 2.5), home(422, 21, -0.1, 2.5),
    home(423, -21, 0.1, -1.5), home(472, 21, 0.2, 2.5), home(496, 21, 0.1, 2.5), home(543, -20, -0.1, -1.5),
    home(864, 22, 0, 2.5), home(865, -20, 0.2, -1.5), home(893, -21, 0.2, -1.5), home(931, 22, -0.1, 2.5),
    home(1018, 21, 0.1, 2.5), home(1073, 22, 0.2, 2.5), home(1111, 21, 0.1, 2.5),
    // Shops of the roadside.
    shop("indomart", 123, 1), shop("mbg", 447, 1), shop("pecel", 792, 1),
    shop("padang", 1092, 1),
  ],
  speedBumps: [335, 905],
  potholes: [
    { s: 158, d: -2.3, length: 0.8, width: 0.6, depth: 0.05 },
    { s: 214, d: -1.1, length: 0.9, width: 0.7, depth: 0.05 },
    { s: 216.4, d: -2.2, length: 0.6, width: 0.5, depth: 0.04 },
    { s: 398, d: -1.7, length: 1, width: 0.8, depth: 0.06 },
    { s: 466, d: 1.4, length: 0.9, width: 0.7, depth: 0.06 },
    { s: 543, d: -2.4, length: 0.7, width: 0.6, depth: 0.05 },
    { s: 545.2, d: -1.2, length: 1.1, width: 0.7, depth: 0.06 },
    { s: 547, d: 0.7, length: 0.6, width: 0.5, depth: 0.04 },
    { s: 664, d: -1.5, length: 0.9, width: 0.8, depth: 0.06 },
    { s: 742, d: -0.6, length: 1.1, width: 0.8, depth: 0.05 },
    { s: 790, d: -0.8, length: 0.8, width: 0.6, depth: 0.05 },
    { s: 872, d: 1.8, length: 1, width: 0.8, depth: 0.06 },
    { s: 1012, d: -1.8, length: 1.1, width: 0.8, depth: 0.07 },
    { s: 1014.5, d: -0.7, length: 0.7, width: 0.6, depth: 0.05 },
    { s: 1096, d: -2.2, length: 0.8, width: 0.6, depth: 0.05 },
  ],
  gravel: [
    { s: 188, d: -2.5, length: 7, width: 1.3 }, { s: 312, d: 2.4, length: 7, width: 1.4 },
    { s: 410, d: -2.5, length: 7, width: 1.3 }, { s: 652, d: -2.5, length: 8, width: 1.3 },
    { s: 1030, d: 2.4, length: 8, width: 1.4 },
  ],
  wetZone: { start: 690, end: 830 },
  stops: [
    { s: 95, side: -1 },
    { s: 230, side: -1 }, { s: 241, side: -1 }, { s: 252, side: -1 }, { s: 263, side: -1 }, { s: 274, side: -1 },
    { s: 230, side: 1 }, { s: 241, side: 1 }, { s: 252, side: 1 }, { s: 263, side: 1 }, { s: 274, side: 1 },
    { s: 320, side: 1 }, { s: 344, side: -1 }, { s: 505, side: -1 },
    { s: 577, side: -1 }, { s: 588, side: -1 }, { s: 599, side: -1 }, { s: 610, side: -1 }, { s: 621, side: -1 },
    { s: 577, side: 1 }, { s: 588, side: 1 }, { s: 599, side: 1 }, { s: 610, side: 1 }, { s: 621, side: 1 },
    { s: 890, side: 1 },
    { s: 945, side: -1 }, { s: 956, side: -1 }, { s: 967, side: -1 }, { s: 978, side: -1 }, { s: 989, side: -1 },
    { s: 951, side: 1 }, { s: 962, side: 1 }, { s: 973, side: 1 }, { s: 984, side: 1 },
    { s: 1050, side: -1 },
  ],
} satisfies RouteSpec;
