import type { HelmetView } from "../../content/helmet-views";

/** Red, green, blue and alpha, from 0 to 255. */
export type Pixel = readonly [number, number, number, number];

const LINING = { atEdge: 54, inside: 10 } as const;
const PEAK = { atEdge: 34, inside: 16 } as const;
const PORT_SOFTNESS = 0.13;
/** The peak is further from the eyes, so its edge is sharper. */
const PEAK_SOFTNESS = 0.05;
/** How far in from its edge a helmet gets as dark as it is. */
const SHADE_DEPTH = 0.2;
const DARKEST = 0.96;
/** 2 is an ellipse, and higher numbers come closer to a rectangle. */
const PORT_SQUARENESS = 3.6;
const TINT = 0.05;
const SHIELD_EDGE = { color: [236, 240, 242], strength: 0.24, width: 0.012 } as const;

function smooth(value: number): number {
  const share = Math.min(Math.max(value, 0), 1);
  return share * share * (3 - 2 * share);
}

function helmetPixel(depth: number, softness: number, { atEdge, inside }: { atEdge: number; inside: number }): Pixel {
  const shade = atEdge + (inside - atEdge) * smooth(depth / SHADE_DEPTH);
  return [shade, shade, shade * 1.04, smooth(depth / softness + 0.5) * DARKEST * 255];
}

/** `across` and `up` run from -1 to 1 over the screen, and `width` and `height` are its size in any unit. */
export function pixelAt(view: HelmetView, shieldColor: readonly [number, number, number], across: number, up: number, width: number, height: number): Pixel {
  const shortSide = Math.min(width, height);
  const [halfWidth, halfHeight] = [width / shortSide, height / shortSide];
  const [x, y] = [Math.abs(across) * halfWidth, up * halfHeight];
  const parts: Pixel[] = [];
  if (view.port) {
    const reach = halfHeight - (y > 0 ? view.port.top : view.port.bottom);
    const outward = ((x / (halfWidth - view.port.sides)) ** PORT_SQUARENESS + (Math.abs(y) / reach) ** PORT_SQUARENESS) ** (1 / PORT_SQUARENESS);
    parts.push(helmetPixel(outward - 1, PORT_SOFTNESS, LINING));
  }
  if (view.peak) parts.push(helmetPixel(y - halfHeight + view.peak.size + view.peak.bend * across ** 2, PEAK_SOFTNESS, PEAK));
  const helmet = parts.reduce<Pixel>((most, part) => (part[3] > most[3] ? part : most), [0, 0, 0, 0]);
  if (!view.shield || helmet[3] > TINT * 255) return helmet;
  const { edge } = view.shield;
  if (edge === null) return [...shieldColor, TINT * 255];
  const fromEnd = y + halfHeight - edge * (1 - across ** 2 * 0.9);
  const shine = SHIELD_EDGE.strength * Math.exp(-((fromEnd / SHIELD_EDGE.width) ** 2));
  if (shine > TINT) return [...SHIELD_EDGE.color, shine * 255];
  return [...shieldColor, fromEnd > 0 ? TINT * 255 : 0];
}
