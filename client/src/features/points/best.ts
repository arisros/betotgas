export type BestScores = Readonly<Record<string, number>>;

/** Reads what an older version, or another phone, may have saved. */
export function bestScoresFrom(saved: unknown): BestScores {
  const best = typeof saved === "object" && saved !== null ? (saved as { best?: unknown }).best : undefined;
  if (typeof best !== "object" || best === null) return {};
  return Object.fromEntries(Object.entries(best).filter(([, points]) => Number.isSafeInteger(points) && points > 0));
}

/** The new list when this ride beats the road's best, or null. */
export function improvedBy(best: BestScores, route: string, points: number): BestScores | null {
  return points > (best[route] ?? 0) ? { ...best, [route]: points } : null;
}
