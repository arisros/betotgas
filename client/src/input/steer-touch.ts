const FULL_STEER_PIXELS = 70;
/** A thumb cannot slide much closer to the side of the screen than this. */
const SCREEN_EDGE_PIXELS = 12;
const SMALLEST_REACH_PIXELS = 24;
/** An arrow is all or nothing, so it eases in for a tap to make a small correction, then hurries to full. */
const ARROW_EASE_IN = { upTo: 0.35, perSecond: 2 };
const ARROW_STEER_PER_SECOND = 6;
const DRAG_STEER_PER_SECOND = 12;

/** One finger on the steering pad. It steers by its distance from where it landed, or from the middle of the arrows. */
export class SteerTouch {
  origin: number;
  steer = 0;
  isArrowPress = false;
  private readonly landedAt: number;
  private readonly leftReach: number;

  /** `arrowsMiddle` is set when the finger landed on the arrows. All of these are pixels from the left of the screen. */
  constructor(readonly pointerId: number, x: number, arrowsMiddle: number | null) {
    this.landedAt = x;
    this.origin = arrowsMiddle ?? x;
    this.leftReach = Math.min(Math.max(this.origin - SCREEN_EDGE_PIXELS, SMALLEST_REACH_PIXELS), FULL_STEER_PIXELS);
    this.isArrowPress = arrowsMiddle !== null;
    this.moveTo(x);
  }

  /** How fast the steering may follow this finger, from where it is now. */
  steerPerSecond(steer: number): number {
    if (!this.isArrowPress) return DRAG_STEER_PER_SECOND;
    return Math.abs(steer) < ARROW_EASE_IN.upTo ? ARROW_EASE_IN.perSecond : ARROW_STEER_PER_SECOND;
  }

  moveTo(x: number): void {
    if (Math.abs(x - this.landedAt) > SCREEN_EDGE_PIXELS) this.isArrowPress = false;
    // The middle follows a finger that goes too far, so turning back answers at once.
    this.origin = Math.min(Math.max(this.origin, x - FULL_STEER_PIXELS), x + this.leftReach);
    const moved = x - this.origin;
    this.steer = moved / (moved < 0 ? this.leftReach : FULL_STEER_PIXELS);
  }
}
