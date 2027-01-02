/** Seconds the foot stays on the pedal and off it again. Longer than a frame, so no physics step misses a quick tap. */
const PRESS_SECONDS = 0.05;
const MOST_WAITING = 3;

/** Turns taps into presses of the gear pedal, one after the other. */
export class GearPedal {
  private waiting: (-1 | 1)[] = [];
  private lever: -1 | 0 | 1 = 0;
  private secondsLeft = 0;

  press(way: -1 | 1): void {
    if (this.waiting.length < MOST_WAITING) this.waiting.push(way);
  }

  release(): void {
    this.waiting = [];
    this.lever = 0;
  }

  read(seconds: number): -1 | 0 | 1 {
    this.secondsLeft -= seconds;
    if (this.secondsLeft > 0) return this.lever;
    this.lever = this.lever === 0 ? (this.waiting.shift() ?? 0) : 0;
    this.secondsLeft = PRESS_SECONDS;
    return this.lever;
  }
}
