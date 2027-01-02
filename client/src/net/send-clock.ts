/** How often a phone sends its ride. Friends date each state by counting these. */
export const SEND_INTERVAL_MS = 100;
/** Share of the difference with the real timer that is taken over at each send. */
const FOLLOW_SHARE = 0.1;
/** A longer break starts the clock again, so the sequence does not wrap past what friends take for newer. */
const LONGEST_BREAK_MS = 60_000;

export interface Tick {
  /** In milliseconds. */
  moment: number;
  /** Whole send intervals since the last tick, which is more than one after a stall. */
  intervals: number;
}

/** The even moments at which states count as sent, though a busy phone runs its timers late. */
export class SendClock {
  private moment = -Infinity;

  next(now: number): Tick {
    const passed = now - this.moment;
    if (passed > LONGEST_BREAK_MS) {
      this.moment = now;
      return { moment: now, intervals: 1 };
    }
    const intervals = Math.max(Math.round(passed / SEND_INTERVAL_MS), 1);
    const expected = this.moment + intervals * SEND_INTERVAL_MS;
    this.moment = expected + (now - expected) * FOLLOW_SHARE;
    return { moment: this.moment, intervals };
  }
}

/** From a frame to the moment of a send, and at most one interval, since a hidden page draws no frames. */
export function secondsSince(frameAt: number, moment: number): number {
  return Math.min(Math.max(moment - frameAt, -SEND_INTERVAL_MS), SEND_INTERVAL_MS) / 1000;
}
