import { panOf } from "./friend-voices";
import { oncePerContext } from "./once-per-context";
import putuUrl from "./recordings/kue-putu.mp3?url";
import tofuUrl from "./recordings/tahu-bulat.mp3?url";
import { output } from "./sound";

const GLIDE_SECONDS = 0.08;

export interface SellerSound {
  load: (context: BaseAudioContext) => Promise<AudioBuffer>;
  level: number;
  /** Metres at which the call is half as loud. */
  halfLevelAt: number;
  /** Metres at which it can no longer be heard. */
  reach: number;
}

const recording = (url: string) => oncePerContext(async (context) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return context.decodeAudioData(await response.arrayBuffer());
});

/** A Sundanese speaker over the loudspeaker of a pickup. */
export const TOFU_CALL: SellerSound = { load: recording(tofuUrl), level: 0.75, halfLevelAt: 24, reach: 130 };
/** A Javanese speaker who shouts beside his cart. */
export const PUTU_CALL: SellerSound = { load: recording(putuUrl), level: 0.8, halfLevelAt: 18, reach: 90 };

/** How loud a call is from so many metres away. */
export const callLoudness = ({ level, halfLevelAt, reach }: SellerSound, distance: number) =>
  level * Math.max(1 - (distance / reach) ** 2, 0) / (1 + (distance / halfLevelAt) ** 2);

/** The voice of the nearest street seller. It repeats the call for as long as it can be heard. */
export class SellerCall {
  private voice: { source: AudioBufferSourceNode; volume: GainNode; panner: StereoPannerNode } | null = null;
  private call: AudioBuffer | null = null;
  private isLoading = false;

  constructor(private readonly sound: SellerSound) {}

  /** `ahead` and `side` are metres from the rider to the seller, or null when there is none to hear. */
  update(from: { ahead: number; side: number } | null): void {
    if (!output) return;
    const { context, groups } = output;
    const loudness = from ? callLoudness(this.sound, Math.hypot(from.ahead, from.side)) : 0;
    if (!from || loudness <= 0) return this.stop(context);
    if (!this.call) return this.load(context);
    if (!this.voice) {
      const source = new AudioBufferSourceNode(context, { buffer: this.call, loop: true });
      const volume = new GainNode(context, { gain: 0 });
      const panner = new StereoPannerNode(context);
      source.connect(volume).connect(panner).connect(groups.others);
      source.start();
      this.voice = { source, volume, panner };
    }
    this.voice.volume.gain.setTargetAtTime(loudness, context.currentTime, GLIDE_SECONDS);
    this.voice.panner.pan.setTargetAtTime(panOf(from.ahead, from.side), context.currentTime, GLIDE_SECONDS);
  }

  private load(context: AudioContext): void {
    if (this.isLoading) return;
    this.isLoading = true;
    this.sound.load(context).then((call) => (this.call = call), (error: unknown) => console.warn("The call of a street seller did not load", error))
      .finally(() => (this.isLoading = false));
  }

  private stop(context: AudioContext): void {
    if (!this.voice) return;
    const { source, volume, panner } = this.voice;
    volume.gain.setTargetAtTime(0, context.currentTime, GLIDE_SECONDS);
    source.onended = () => panner.disconnect();
    source.stop(context.currentTime + GLIDE_SECONDS * 6);
    this.voice = null;
  }
}
