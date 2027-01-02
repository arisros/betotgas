import type { Building } from "../sim/road/route";

/** The name of a home among the buildings of a route. `world/homes.ts` draws it from code, so it has no model file. */
export const HOME = "rumah";

/** A home beside the road. `d` is the middle of its plot, positive to the right. */
export const home = (s: number, d: number, turn = 0, height = 0): Building => ({ model: HOME, s, d, turn, height, radius: 6 });
