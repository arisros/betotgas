import { SHOP_FRONT } from "../sim/road/roadside";
import type { Building } from "../sim/road/route";


/** `depth` is metres from the front of the model to its back. */
const SHOPS = {
  pecel: { model: "toko_pecel", depth: 4, radius: 6 },
  padang: { model: "toko_padang", depth: 15.6, radius: 9 },
  indomart: { model: "toko_indomart", depth: 14.6, radius: 9 },
  mbg: { model: "toko_mbg", depth: 10.4, radius: 14 },
} as const;

/** A shop beside the road, facing it, with a paved lot before it. A side of 1 is right. */
export function shop(kind: keyof typeof SHOPS, s: number, side: -1 | 1): Building {
  const { model, depth, radius } = SHOPS[kind];
  return { model, s, d: side * (SHOP_FRONT + depth / 2), turn: 0, height: 0, radius, plot: true };
}
