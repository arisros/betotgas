const SLIDE_PIXELS = 12;

/** Counts the touches that slid sideways, each of them once. */
export class SlideCount {
  slides = 0;
  private landedAt: number | null = null;

  land(x: number): void {
    this.landedAt = x;
  }

  moveTo(x: number): void {
    if (this.landedAt === null || Math.abs(x - this.landedAt) < SLIDE_PIXELS) return;
    this.landedAt = null;
    this.slides++;
  }

  lift(): void {
    this.landedAt = null;
  }
}
