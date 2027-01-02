import type { RideState } from "../../sim/ride/bike";
import { TARMAC_HALF_WIDTH, type Road } from "../../sim/road/road";

const TIGHT_BEND = 0.013;
const SHORTEST_GAP = 150;
/** Behind the barrier, where the ground is still flat. */
const STAND_OFFSET = 2.2;
const SHOT_DISTANCE = 10;
const WATCHED_METRES = 35;
/** How far on either side of the photographer a crash still makes a good picture. */
const CRASH_REACH = 50;
/** Once this much of the crash is left, the bike lies flat. */
const LYING_SECONDS_LEFT = 1.5;
const SLOWEST_SPEED = 9;
const VISIBLE_SLIDE = 0.6;
const LONGEST_FRAME_METRES = 10;

export interface Spot {
  /** Where the photographer stands. */
  s: number;
  d: number;
  /** Where the bike is when the picture is taken. */
  shotAt: number;
}

export type Verdict = "clean" | "slid" | "crashed" | "slow" | "off-road";

export const isWorthAPhoto = (verdict: Verdict) => verdict !== "slow" && verdict !== "off-road";

/** The outside of tight and dry bends, where a leaning bike comes straight at the lens. */
export function spotsOn(road: Road): Spot[] {
  const spots: Spot[] = [];
  let bendStart: number | null = null;
  for (let s = 0; s < road.length; s++) {
    const isTight = Math.abs(road.at(s).curvature) >= TIGHT_BEND;
    if (isTight) bendStart ??= s;
    if (isTight || bendStart === null) continue;
    const middle = Math.round((bendStart + s) / 2);
    bendStart = null;
    if (road.surfaceAt(middle, 0) !== "dry" || middle - (spots.at(-1)?.shotAt ?? -Infinity) < SHORTEST_GAP) continue;
    const outside = road.at(middle).curvature > 0 ? -1 : 1;
    spots.push({ s: middle + SHOT_DISTANCE, d: outside * (road.halfWidthAt(middle) + STAND_OFFSET), shotAt: middle });
  }
  return spots;
}

export function nearestSpot(spots: readonly Spot[], s: number): Spot | undefined {
  return spots.reduce<Spot | undefined>((best, spot) => (!best || Math.abs(spot.s - s) < Math.abs(best.s - s) ? spot : best), undefined);
}

/** Watches the bike near each spot and says when to take a picture, or why there is none. */
export class Judge {
  private lastS = Infinity;
  private hasSlid = false;
  private wasOffRoad = false;
  /** Riding on after a fall is slow, which is not worth a remark. */
  private crashSpot: Spot | null = null;

  constructor(private readonly spots: readonly Spot[], private readonly halfWidth = TARMAC_HALF_WIDTH) {}

  watch({ s, d, speed, crashSecondsLeft, frontSlide, rearSlide }: RideState): Verdict | null {
    const before = this.lastS;
    this.lastS = s;
    if (s < before || s - before > LONGEST_FRAME_METRES) {
      this.crashSpot = null;
      this.forget();
      return null;
    }
    const spot = nearestSpot(this.spots, s);
    if (!spot || spot === this.crashSpot) return null;
    if (crashSecondsLeft > 0) {
      if (crashSecondsLeft > LYING_SECONDS_LEFT || Math.abs(s - spot.s) > CRASH_REACH) return null;
      this.crashSpot = spot;
      this.forget();
      return "crashed";
    }
    if (s < spot.shotAt - WATCHED_METRES || before >= spot.shotAt) {
      this.forget();
      return null;
    }
    this.hasSlid ||= Math.max(frontSlide, rearSlide) > VISIBLE_SLIDE;
    this.wasOffRoad ||= Math.abs(d) > this.halfWidth;
    if (s < spot.shotAt) return null;
    const verdict = this.wasOffRoad ? "off-road" : speed < SLOWEST_SPEED ? "slow" : this.hasSlid ? "slid" : "clean";
    this.forget();
    return verdict;
  }

  private forget(): void {
    this.hasSlid = this.wasOffRoad = false;
  }
}
