import type { RouteSpec } from "../../sim/road/route";
import shape from "./shapes/selorejo";
import { home } from "../homes";
import { shop } from "../shops";
import skyline from "./shapes/selorejo_skyline";
import rivers from "./shapes/selorejo_rivers";
import shore from "./shapes/selorejo_water";
import { screeOf } from "./hazards/landslides";

export default {
  id: "selorejo",
  name: "Ngantang–Selorejo",
  credit: "© OpenStreetMap contributors",
  startHeight: 60,
  ...shape,
  climate: "lowland",
  air: "morning",
  skies: [
    { s: 0, sky: "sunrise" }, { s: 900, sky: "morning" }, { s: 1700, sky: "bright" }, { s: 2400, sky: "cloudy" },
    { s: 2780, sky: "overcast" }, { s: 3150, sky: "overcast" }, { s: 3700, sky: "dusk" }, { s: 4300, sky: "sunset" },
  ],
  skyline,
  water: {
    level: -55,
    shore,
    dam: { start: 4060, end: 4500, side: 1, sign: { text: "BENDUNGAN SELOREJO", s: 4535, d: 20, height: 7 } },
  },
  landmarks: [
    { s: 40, name: "Ngantang" }, { s: 425, name: "Kali Konto" }, { s: 3520, name: "Pandansari" },
    { s: 3700, name: "Wisata Selorejo" }, { s: 4050, name: "Waduk Selorejo" }, { s: 4350, name: "Bendungan Selorejo" },
  ],
  // As the road looks today: cuttings in the woods, level land in the fields and villages, a drop only off the dam.
  banks: [
    { start: 0, left: "cliff", right: "cliff" }, { start: 160, left: "flat", right: "flat" },
    { start: 1150, left: "cliff", right: "cliff" }, { start: 1300, left: "flat", right: "flat" },
    { start: 1450, left: "cliff", right: "flat" }, { start: 1850, left: "flat", right: "flat" },
    { start: 2800, left: "flat", right: "cliff" }, { start: 2900, left: "cliff", right: "cliff" },
    { start: 3450, left: "flat", right: "flat" }, { start: 4060, left: "valley", right: "valley" },
    { start: 4500, left: "valley", right: "cliff" },
  ],
  forest: [{ start: 0, end: 160 }, { start: 1150, end: 1300 }, { start: 2820, end: 3450 }, { start: 3760, end: 4050 }],
  photoSpots: [
    { name: "Kali Konto", s: 366, side: -1, sight: { s: 402, d: -48, height: -7 } },
    { name: "Sawah Pagi", s: 960, side: 1 },
    { name: "Sawah Ngantang", s: 2382, side: 1 },
    { name: "Waduk Selorejo", s: 4434, side: 1, sight: { s: 4400, d: 160, height: -14 } },
  ],
  buildings: [
    // Homes in the villages along the way.
    home(172, -18, -0.2), home(180, 19, -0.1), home(198, -18, -0.1), home(203, 19, -0.1), home(224, -18),
    home(229, 18, -0.2), home(246, -18), home(253, 19, 0.2), home(273, 18, 0.1), home(1302, -21, -0.1, 1),
    home(1330, 17, -0.1), home(1333, -18), home(1355, -17, -0.2), home(1359, 17, -0.2), home(1382, -16, -0.2),
    home(1406, -24), home(1408, 15, 0.2), home(1431, 16, 0.2), home(1433, -16, 0.2), home(1454, 16, 0.2),
    home(1703, -21, -0.1, 2.5), home(1728, -21, -0.2, 2.5), home(1751, -21, -0.2, 2.5), home(1756, 15, 0.2),
    home(1781, -21, 0.1, 2.5), home(1786, 15, 0.2), home(1808, 16, -0.1), home(1811, -21, -0.1, 2.5),
    home(1830, 16), home(3462, -15, 0.1), home(3466, 16, -0.1), home(3484, -15, 0.2), home(3492, 15, -0.1),
    home(3501, -16, 0.2), home(3538, 15), home(3559, 15, 0.2), home(3574, -15, 0.2), home(3593, -16, -0.2),
    home(3604, 17, 0.1), home(3632, -16, 0.1), home(3648, 15, -0.1), home(3654, -16, 0.2), home(3671, 15, -0.2),
    home(3676, -15, -0.2), home(3696, 17, 0.1), home(3725, -16, 0.1), home(3739, 16, -0.1),
    // Shops of the roadside.
    shop("pecel", 123, -1), shop("padang", 510, 1), shop("indomart", 810, -1),
    shop("mbg", 1110, 1), shop("pecel", 1410, -1), shop("padang", 1710, 1),
    shop("indomart", 2049, -1), shop("mbg", 2349, 1), shop("pecel", 2649, -1),
    shop("padang", 2979, 1), shop("indomart", 3279, -1), shop("indomart", 3585, 1),
    shop("pecel", 3885, -1),
  ],
  bridges: [rivers.channel.bridge, rivers.river.bridge],
  // Rice terraces below a forested hill, the view the road to Malang is known for.
  paddies: [
    { start: 620, end: 1130, side: -1 },
    { start: 620, end: 1060, side: 1 },
    { start: 1460, end: 2780, side: -1 },
    { start: 1860, end: 2780, side: 1 },
  ],
  speedBumps: [],
  gravel: screeOf("selorejo", { start: 2820, end: 3120 }),
  wetZone: { start: 2820, end: 3120 },
  stops: [
    { s: 90, side: -1 }, { s: 103, side: -1 }, { s: 352, side: -1 },
    { s: 1180, side: -1 }, { s: 1192, side: -1 }, { s: 1204, side: -1 }, { s: 1216, side: 1 }, { s: 1228, side: 1 },
    { s: 1240, side: 1 },
    { s: 2100, side: 1 }, { s: 2930, side: -1 },
    { s: 3520, side: -1 }, { s: 3560, side: -1, stall: "lapak_sate" },
    { s: 3700, side: -1 }, { s: 3713, side: -1 },
    { s: 4200, side: -1 }, { s: 4213, side: -1, stall: "lapak_sate" },
    { s: 4448, side: 1 },
  ],
} satisfies RouteSpec;
