const SETTLE_SECONDS = 0.35;
const SURGE_SHARE = 0.5;

/** How much louder the exhaust is just after the throttle opens: 1 while it is held, up to 1.5 when it is snapped open. */
export class ThrottleSurge {
  private settledLoad = 0;
  private updatedAt = 0;

  update(load: number, now: number): number {
    const surge = Math.max(load - this.settledLoad, 0);
    this.settledLoad += (load - this.settledLoad) * (1 - Math.exp(-(now - this.updatedAt) / SETTLE_SECONDS));
    this.updatedAt = now;
    return 1 + surge * SURGE_SHARE;
  }
}
