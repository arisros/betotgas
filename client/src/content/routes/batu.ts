import type { RouteSpec } from "../../sim/road/route";
import shape from "./shapes/batu";
import { shop } from "../shops";
import klemuk from "./shapes/batu_klemuk";
import skyline from "./shapes/batu_skyline";
import { screeOf } from "./hazards/landslides";

const route: RouteSpec = {
  id: "batu",
  name: "Pujon–Batu",
  credit: "© OpenStreetMap contributors",
  startHeight: 60,
  ...shape,
  // As imported up to the edge of town: the cut slope on the right and the drop to Songgoriti on the left.
  // In town the import sees the cut terraces as cliffs, so the land is flat there.
  banks: [
    { start: 0, left: "valley", right: "cliff" },
    { start: 100, left: "cliff", right: "cliff" },
    { start: 200, left: "cliff", right: "valley" },
    { start: 800, left: "valley", right: "cliff" },
    { start: 4650, left: "flat", right: "flat" },
  ],
  climate: "highland",
  air: "morning",
  skyline,
  guidePosts: true,
  skies: [
    { s: 0, sky: "morning" }, { s: 900, sky: "bright" }, { s: 1900, sky: "cloudy" }, { s: 2450, sky: "overcast" },
    { s: 2830, sky: "overcast" }, { s: 3700, sky: "cloudy" }, { s: 4700, sky: "bright" }, { s: 6000, sky: "bright" },
    { s: 7200, sky: "dusk" }, { s: 8200, sky: "sunset" },
  ],
  mist: [{ start: 1200, end: 1800 }],
  // Rice terraces below a forested hill, the view the road to Malang is known for.
  paddies: [
    { start: 200, end: 740, side: 1 },
    { start: 2000, end: 2840, side: -1 },
  ],
  speedBumps: [],
  // The shortcut down through Songgoriti: narrow, and steep enough to cook the brakes.
  fork: {
    ...klemuk,
    name: "Klemuk",
    at: 99,
    rejoin: 4841,
    side: -1,
    halfWidth: 2.4,
    // Level ground under the villages at the top and the bottom, and the slopes between them as they are.
    banks: [{ start: 0, left: "flat", right: "flat" }, { start: 900, left: "cliff", right: "valley" }, { start: 1800, left: "flat", right: "flat" }],
    // A warung to let the brakes cool, halfway down.
    stops: [{ s: 1450, side: -1, stall: "lapak_susu" }],
  },
  gravel: screeOf("batu", { start: 2500, end: 2800 }),
  wetZone: { start: 2500, end: 2800 },
  forest: [{ start: 900, end: 1150 }],
  landmarks: [
    { s: 99, name: "Simpang Klemuk" },
    { s: 824, name: "Patung Sapi" },
    { s: 1339, name: "Payung" },
    { s: 1858, name: "Batas Kota Batu" },
    { s: 3644, name: "Songgoriti" },
    { s: 4841, name: "Arumdalu" },
    { s: 5346, name: "Pesanggrahan" },
    { s: 6500, name: "Jalan Sudirman" },
    { s: 8046, name: "Tugu Apel" },
    { s: 8125, name: "Masjid An-Nur" },
    { s: 8215, name: "Alun-Alun Batu" },
    { s: 8310, name: "Bianglala" },
  ],
  photoSpots: [
    { name: "Sawah Pandesari", s: 450, side: 1 },
    { name: "Patung Sapi", s: 796, side: 1, sight: { s: 817, d: 28, height: 2 } },
    { name: "Payung", s: 1364, side: -1 },
    { name: "Sawah Songgoriti", s: 2250, side: -1, sight: { s: 2250, d: -60, height: -14 } },
    { name: "Lembah Songgoriti", s: 3300, side: -1 },
    { name: "Lembah Batu", s: 3960, side: -1 },
    { name: "Alun-Alun Batu", s: 8246, side: -1, sight: { s: 8328, d: -24, height: 8 } },
  ],
  buildings: [
    // The cow statue at the turning to Coban Rondo, where part 2 ends.
    { model: "gerbang_coban_rondo", s: 824, d: 24, turn: 1.0, height: 0, radius: 14 },
    // The gate is 18 m from its own origin, so that it spans the road at the city limit.
    { model: "gerbang_batu", s: 1858, d: 18, turn: 0, height: 0, radius: 6 },
    { model: "rumah_oleholeh", s: 5340, d: -25, turn: -0.4, height: 0, radius: 9 },
    // Shops of the roadside.
    shop("pecel", 4962, -1), shop("padang", 5487, 1), shop("indomart", 6012, -1),
    shop("mbg", 6537, 1), shop("pecel", 7062, -1), shop("padang", 7587, 1),
  ],
  stops: [
    { s: 420, side: -1, stall: "lapak_sayur" },
    { s: 760, side: -1, stall: "lapak_susu" },
    // Payung: the row of warungs on the edge above Batu.
    { s: 1270, side: -1 },
    { s: 1283, side: -1, stall: "lapak_jagung" },
    { s: 1296, side: -1 },
    { s: 1309, side: -1, stall: "lapak_susu" },
    { s: 1322, side: -1 },
    { s: 1378, side: -1 },
    { s: 1420, side: -1, stall: "lapak_sate" },
    { s: 1433, side: -1 },
    { s: 1446, side: -1, stall: "lapak_jagung" },
    // More roofed warungs on the edge of the valley.
    { s: 1940, side: -1 },
    { s: 1953, side: -1, stall: "lapak_jagung" },
    { s: 2890, side: -1, stall: "lapak_susu" },
    { s: 2903, side: -1 },
    { s: 3160, side: -1 },
    { s: 3173, side: -1, stall: "lapak_sate" },
    { s: 3400, side: -1, stall: "lapak_jagung" },
    { s: 3413, side: -1 },
    { s: 3718, side: -1, stall: "lapak_jagung" },
    { s: 3752, side: -1 },
    { s: 4200, side: -1, stall: "lapak_ruko" },
    { s: 4420, side: -1, stall: "lapak_apel" },
    { s: 4700, side: 1, stall: "lapak_keripik" },
    // The gift shops, one after another on the way into town.
    { s: 5060, side: -1, stall: "lapak_apel" },
    { s: 5073, side: -1, stall: "lapak_keripik" },
    { s: 5086, side: -1, stall: "lapak_oleholeh" },
    { s: 5200, side: 1, stall: "lapak_oleholeh" },
    { s: 5213, side: 1, stall: "lapak_apel" },
  ],
};

export default route;
