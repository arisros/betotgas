/** The police region of each route. A route over a border has both. */
const REGIONS: Record<string, readonly string[]> = {
  puncak: ["F"], lawu: ["AD", "AE"], batu: ["N"], pujon: ["N"], selorejo: ["N"], baduy: ["A"], mandalika: ["DR"],
};
const ELSEWHERE = ["D"];
/** Without I, O and Q, which read as digits on a small screen. */
const LETTERS = "ABCDEFGHJKLMNPRSTUVWXYZ";

/** FNV-1a, so that every phone makes up the same plate from the same name. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) value = Math.imul(value ^ text.charCodeAt(at), 0x01000193) >>> 0;
  return value;
}

/** The number a rider chose, or a made up one, and under it the month and year it is valid until. */
export function plateText(chosen: string, name: string, route: string): { number: string; validUntil: string } {
  const seed = hash(name);
  const regions = REGIONS[route] ?? ELSEWHERE;
  const region = regions[seed % regions.length]!;
  // The range for motorbikes outside the Jakarta police region.
  const digits = 2000 + ((seed >>> 3) % 5000);
  const series = LETTERS[(seed >>> 16) % LETTERS.length]! + LETTERS[(seed >>> 24) % LETTERS.length]!;
  const month = String(1 + ((seed >>> 8) % 12)).padStart(2, "0");
  return { number: chosen || `${region} ${digits} ${series}`, validUntil: `${month}·${28 + ((seed >>> 12) % 4)}` };
}
