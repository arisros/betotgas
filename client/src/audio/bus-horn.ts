import { panOf } from "./friend-voices";
import { HornVoice } from "./horn-voice";
import { output } from "./sound";

/** Three notes, so it cannot be taken for a bike. */
const BUS_HORN = { hertz: [277, 349, 415], brightness: 2400 };
/** Two high notes, so it cannot be taken for the bus. */
const SUV_HORN = { hertz: [440, 554], brightness: 3200 };
const LEVEL = 0.2;
/** Metres at which it is half as loud. A warning has to carry from far behind. */
const HALF_LEVEL_AT = 60;

/** The horn of a big vehicle, from where it is. */
class FarHorn {
  constructor(private readonly notes: typeof BUS_HORN) {}

  private voice: { horn: HornVoice; panner: StereoPannerNode; context: AudioContext } | null = null;

  /** `ahead` and `side` are metres from the rider to the vehicle. */
  update(isHonking: boolean, ahead: number, side: number): void {
    if (!this.voice) {
      if (!isHonking || !output) return;
      const { context, groups } = output;
      const panner = new StereoPannerNode(context);
      panner.connect(groups.others);
      this.voice = { horn: new HornVoice(context, panner, this.notes), panner, context };
    }
    const { horn, panner, context } = this.voice;
    panner.pan.setTargetAtTime(panOf(ahead, side), context.currentTime, 0.05);
    horn.update(isHonking ? LEVEL / (1 + (Math.hypot(ahead, side) / HALF_LEVEL_AT) ** 2) : 0);
  }
}

/** The long horn of the bus. */
export class BusHorn extends FarHorn {
  constructor() {
    super(BUS_HORN);
  }
}

/** The short double horn of an SUV. */
export class SuvHorn extends FarHorn {
  constructor() {
    super(SUV_HORN);
  }
}
