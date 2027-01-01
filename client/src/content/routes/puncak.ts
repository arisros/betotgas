import type { RouteSpec, Stop } from "../../sim/road/route";
import shape from "./shapes/puncak";
import { shop } from "../shops";

const warungs = (side: Stop["side"], from: number, count: number, stall?: string): Stop[] =>
  Array.from({ length: count }, (_, index) => ({ s: from + index * 13, side, ...(stall && { stall }) }));

const house = (s: number, d: number, turn = 0) => ({ model: "rumah", s, d, turn, height: 0.4, radius: 6 });

export default {
  id: "puncak",
  name: "Puncak",
  credit: "© OpenStreetMap contributors",
  startHeight: 60,
  ...shape,
  climate: "highland",
  skies: [
    { s: 0, sky: "sunrise" }, { s: 1400, sky: "morning" }, { s: 3800, sky: "bright" }, { s: 6000, sky: "bright" },
    { s: 7600, sky: "cloudy" }, { s: 9000, sky: "cloudy" }, { s: 10100, sky: "overcast" }, { s: 10720, sky: "overcast" },
    { s: 11200, sky: "dusk" }, { s: 11600, sky: "sunset" },
  ],
  tea: [{ start: 4860, end: 9890 }, { start: 11010, end: 11610 }],
  mist: [{ start: 9680, end: 10510 }, { start: 10510, end: 11080 }],
  landmarks: [
    { s: 165, name: "Taman Safari" }, { s: 4972, name: "Gunung Mas" }, { s: 7042, name: "Riung Gunung" },
    { s: 7855, name: "Letter S" }, { s: 8149, name: "Bukit Paralayang" }, { s: 8413, name: "Masjid Atta'awun" },
    { s: 8735, name: "Huruf Puncak" }, { s: 9394, name: "Letter U" }, { s: 10418, name: "Rindu Alam" },
    { s: 10590, name: "Warpat" }, { s: 10719, name: "Telaga Warna" },
    { s: 10851, name: "Puncak Pass" }, { s: 11260, name: "Tugu Kecap" },
  ],
  buildings: [
    { model: "gerbang_taman_safari", s: 165, d: 28, turn: 0.5, height: 0.2, radius: 11 },
    house(420, -25, 0.2), house(500, -26, -0.1), house(780, -24), house(835, -26, 0.2), house(1010, -25, -0.2),
    house(1345, -25, 0.1), house(1480, 25), house(1700, 25, -0.2), house(1790, -24), house(1960, -26, 0.2),
    house(2215, -25, 0.1), house(2400, -24), house(2570, 26, 0.2), house(2660, 25), house(2890, 26, 0.2),
    house(3040, 24), house(3330, -24, -0.1), house(3560, -26, 0.1), house(4060, -25),
    house(4270, -25, -0.2), house(4400, -24, 0.2),
    { model: "gerbang_gunung_mas", s: 4972, d: 27, turn: 0.5, height: 0.2, radius: 10 },
    { model: "jembatan_riung_gunung", s: 7056, d: 30, turn: 0, height: 5.8, radius: 8 },
    { model: "bukit_paralayang", s: 8149, d: 40, turn: 0.5, height: -2, radius: 13 },
    {
      model: "masjid_attaawun", s: 8413, d: 45, turn: -0.35, height: 4.5, radius: 28,
      sign: ["MASJID ATTA'AWUN", "Cisarua, Puncak"],
    },
    { model: "huruf_puncak", s: 8740, d: -42, turn: -0.7, height: 6, radius: 14 },
    { model: "pos_polisi", s: 10295, d: 23, turn: 0.3, height: 0, radius: 6 },
    { model: "resto_rindu_alam", s: 10418, d: 44, turn: 0, height: 0, radius: 24 },
    { model: "warpat", s: 10590, d: 33, turn: 0, height: 0, radius: 15 },
    { model: "gerbang_telaga_warna", s: 10719, d: -28, turn: -0.3, height: 0.5, radius: 12 },
    { model: "tugu_puncak_pass", s: 10856, d: 26, turn: 0.6, height: 0.5, radius: 10 },
    { model: "pos_polisi", s: 10920, d: -23, turn: -0.3, height: 0, radius: 6 },
    { model: "tugu_kecap", s: 11260, d: 21, turn: 0.5, height: 1, radius: 4 },
    // Shops of the roadside.
    shop("indomart", 114, 1), shop("mbg", 846, 1), shop("pecel", 1809, 1),
    shop("padang", 2541, -1), shop("indomart", 3312, 1), shop("indomart", 4077, 1),
    shop("pecel", 4815, -1), shop("padang", 5547, 1), shop("indomart", 6291, 1),
    shop("mbg", 7155, 1), shop("pecel", 7911, -1), shop("padang", 8691, 1),
    shop("indomart", 9468, 1), shop("mbg", 10221, -1), shop("pecel", 10977, -1),
  ],
  speedBumps: [],
  gravel: [
    { s: 7736, d: -2.6, length: 14, width: 1.2 }, { s: 8163, d: -2.5, length: 8, width: 1.3 },
    { s: 8466, d: 2.4, length: 7, width: 1.4 }, { s: 9026, d: -2.5, length: 8, width: 1.3 },
    { s: 9120, d: -2.6, length: 14, width: 1.2 }, { s: 9517, d: 2.4, length: 7, width: 1.4 },
    { s: 9800, d: -2.6, length: 9, width: 1.2 }, { s: 10859, d: -2.5, length: 8, width: 1.3 },
    { s: 11137, d: -2.6, length: 14, width: 1.2 }, { s: 11490, d: 2.4, length: 8, width: 1.4 },
  ],
  wetZone: { start: 10270, end: 10690 },
  stops: [
    { s: 90, side: -1, stall: "lapak_calo" }, ...warungs(-1, 215, 2), { s: 285, side: -1, stall: "lapak_jagung" },
    ...warungs(-1, 600, 4, "lapak_buah"), ...warungs(1, 652, 3), { s: 700, side: -1, stall: "lapak_asongan" },
    ...warungs(1, 940, 3), { s: 1080, side: -1, stall: "lapak_calo" }, { s: 1150, side: -1, stall: "lapak_mochi" },
    { s: 1290, side: -1 },
    // Three or more this close together make rice terraces, then a tea field, then a village.
    ...[1590, 1601, 1612, 1623].map((s) => ({ s, side: -1 }) as const), ...[1595, 1606, 1617].map((s) => ({ s, side: 1 }) as const),
    { s: 1880, side: -1, stall: "lapak_gemblong" }, ...warungs(-1, 2080, 4), ...warungs(1, 2132, 3),
    { s: 2310, side: -1, stall: "lapak_calo" }, { s: 2480, side: -1, stall: "lapak_jagung" },
    ...warungs(-1, 2700, 2), { s: 2800, side: -1, stall: "lapak_asongan" },
    ...warungs(-1, 3130, 4, "lapak_buah"), ...warungs(1, 3182, 3), { s: 3240, side: -1, stall: "lapak_calo" },
    { s: 3450, side: -1, stall: "lapak_mochi" }, ...warungs(-1, 3650, 3), { s: 3800, side: -1, stall: "lapak_jagung" },
    ...warungs(1, 4040, 2), { s: 4190, side: -1, stall: "lapak_gemblong" }, { s: 4320, side: -1, stall: "lapak_calo" },
    { s: 4910, side: -1, stall: "lapak_buah" }, { s: 4923, side: -1, stall: "lapak_asongan" },
    { s: 5420, side: -1, stall: "lapak_jagung" },
    ...[5680, 5691, 5702].map((s) => ({ s, side: 1 }) as const),
    { s: 5900, side: -1, stall: "lapak_calo" }, { s: 6090, side: -1, stall: "lapak_asongan" },
    { s: 6500, side: -1, stall: "lapak_gemblong" },
    ...[6800, 6811, 6822, 6833].map((s) => ({ s, side: -1 }) as const),
    { s: 7210, side: -1, stall: "lapak_mochi" }, { s: 7470, side: -1, stall: "lapak_buah" },
    { s: 7483, side: -1, stall: "lapak_buah" },
    ...warungs(-1, 7730, 2), { s: 7940, side: 1 }, { s: 8070, side: -1, stall: "lapak_gemblong" },
    { s: 8215, side: -1, stall: "lapak_asongan" }, ...warungs(-1, 8334, 4), { s: 8386, side: -1, stall: "lapak_jagung" },
    { s: 8600, side: -1, stall: "lapak_calo" }, { s: 8820, side: 1 }, { s: 8960, side: -1, stall: "lapak_mochi" },
    ...warungs(-1, 9114, 2), { s: 9640, side: -1, stall: "lapak_mochi" }, { s: 9800, side: -1 },
    { s: 10050, side: -1, stall: "lapak_jagung" }, { s: 10190, side: -1, stall: "lapak_gemblong" },
    ...warungs(1, 10452, 5), { s: 10565, side: -1, stall: "lapak_asongan" }, { s: 11050, side: -1, stall: "lapak_gemblong" },
    ...warungs(-1, 11130, 2), { s: 11195, side: -1, stall: "lapak_buah" }, { s: 11350, side: -1, stall: "lapak_mochi" },
    { s: 11415, side: -1 },
  ],
} satisfies RouteSpec;
