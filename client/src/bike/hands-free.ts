export interface HandsFreeRide {
  speed: number;
  steer: number;
  lean: number;
  isBraking: boolean;
  isFallen: boolean;
}

const SLOWEST = 2;
const STRAIGHT_STEER = 0.08;
const STRAIGHT_LEAN = 0.1;
/** The road has to stay straight this long, so the hands do not flap between two bends. */
const CALM_SECONDS = 0.35;
const LET_GO_SECONDS = 0.35;
const GRAB_SECONDS = 0.12;

/** How far the hands are off the bars, from 0 to 1. They leave them on a straight and are back as soon as the rider steers or brakes. */
export class HandsFree {
  share = 0;
  private calmSeconds = 0;

  update({ speed, steer, lean, isBraking, isFallen }: HandsFreeRide, seconds: number): void {
    const isStraight = speed > SLOWEST && Math.abs(steer) < STRAIGHT_STEER && Math.abs(lean) < STRAIGHT_LEAN && !isBraking && !isFallen;
    this.calmSeconds = isStraight ? this.calmSeconds + seconds : 0;
    if (!isStraight) this.share = Math.max(this.share - seconds / GRAB_SECONDS, 0);
    else if (this.calmSeconds > CALM_SECONDS) this.share = Math.min(this.share + seconds / LET_GO_SECONDS, 1);
  }
}
