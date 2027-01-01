import type { Building } from "../sim/road/route";

const SHOPS = {
  pecel: { model: "toko_pecel", distance: 15.5, radius: 6 },
  padang: { model: "toko_padang", distance: 18.5, radius: 9 },
  indomart: { model: "toko_indomart", distance: 18.5, radius: 9 },
  mbg: { model: "toko_mbg", distance: 23.5, radius: 14 },
} as const;

/** A shop of the roadside, facing the road. A side of 1 is right. */
export function shop(kind: keyof typeof SHOPS, s: number, side: -1 | 1): Building {
  const { model, distance, radius } = SHOPS[kind];
  return { model, s, d: side * distance, turn: 0, height: 0.2, radius, plot: true };
}
