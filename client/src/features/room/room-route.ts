import { ROUTES } from "../../content/catalog";
import type { RouteSpec } from "../../sim/road/route";

const REJOIN_KEY = "betotgas-rejoin";

export type RouteCheck = "same" | "follow" | "moved" | "unknown";

/** What to do with the route of the room. It can change during a lost connection, and then a ride is not replaced. */
export function checkRoute(roomRoute: string | undefined, open: RouteSpec, isBackOnTheRoad: boolean): RouteCheck {
  if (!roomRoute || roomRoute === open.id) return "same";
  if (!ROUTES.all.some(({ id }) => id === roomRoute)) return "unknown";
  return isBackOnTheRoad ? "moved" : "follow";
}

/** Joins this room again by itself once the page has loaded. */
export function rejoinAfterLoading(code: string): void {
  try {
    sessionStorage.setItem(REJOIN_KEY, code);
  } catch {
    // Without storage the menu still shows the code, so one tap joins.
  }
}

/** The room to join now, once. */
export function takeRejoin(): string | null {
  try {
    const code = sessionStorage.getItem(REJOIN_KEY);
    sessionStorage.removeItem(REJOIN_KEY);
    return code;
  } catch {
    return null;
  }
}
