import { TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";

const views = new WeakMap<Road, Road>();

/**
 * A circuit for everything that draws a road of the usual width. Offsets on its tarmac are stretched to the real width,
 * and what lies beside the tarmac moves out by the difference. Any other road is returned as it is.
 */
export function circuitView(road: Road): Road {
  const { circuit } = road.route;
  if (!circuit) return road;
  const known = views.get(road);
  if (known) return known;
  const across = (d: number) => {
    const distance = Math.abs(d);
    if (distance <= TARMAC_HALF_WIDTH) return (d * circuit.halfWidth) / TARMAC_HALF_WIDTH;
    return Math.sign(d) * (distance + circuit.halfWidth - TARMAC_HALF_WIDTH);
  };
  const view: Road = {
    ...road,
    toWorld: (s, d) => road.toWorld(s, across(d)),
    surfaceAt: (s, d) => road.surfaceAt(s, across(d)),
    bumpHeight: (s, d) => road.bumpHeight(s, across(d)),
    halfWidthAt: () => TARMAC_HALF_WIDTH,
  };
  views.set(road, view);
  return view;
}
