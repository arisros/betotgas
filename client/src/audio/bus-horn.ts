import { panOf } from "./friend-voices";
import { HornVoice } from "./horn-voice";
import { output } from "./sound";

/** Three notes, so it cannot be taken for a bike. */
const BUS_HORN = { hertz: [277, 349, 415], brightness: 2400 };
const LEVEL = 0.2;
/** Metres at which it is half as loud. A warning has to carry from far behind. */
const HALF_LEVEL_AT = 60;

/** The long horn of the bus, from where the bus is. */
export class BusHorn {
  private voice: { horn: HornVoice; panner: StereoPannerNode; context: AudioContext } | null = null;

  /** `ahead` and `side` are metres from the rider to the bus. */
  update(isHonking: boolean, ahead: number, side: number): void {
    if (!this.voice) {
      if (!isHonking || !output) return;
      const { context, master } = output;
      const panner = new StereoPannerNode(context);
      panner.connect(master);
      this.voice = { horn: new HornVoice(context, panner, BUS_HORN), panner, context };
    }
    const { horn, panner, context } = this.voice;
    panner.pan.setTargetAtTime(panOf(ahead, side), context.currentTime, 0.05);
    horn.update(isHonking ? LEVEL / (1 + (Math.hypot(ahead, side) / HALF_LEVEL_AT) ** 2) : 0);
  }
}
