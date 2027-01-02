import { panOf } from "./friend-voices";
import { oncePerContext } from "./once-per-context";
import callUrl from "./recordings/tahu-bulat.mp3?url";
import { output } from "./sound";

const LEVEL = 0.75;
/** Metres at which the loudspeaker is half as loud. */
const HALF_LEVEL_AT = 24;
/** Metres at which it can no longer be heard. */
export const TOFU_CALL_REACH = 130;
const GLIDE_SECONDS = 0.08;

const loadCall = oncePerContext(async (context): Promise<AudioBuffer> => {
  const response = await fetch(callUrl);
  if (!response.ok) throw new Error(`Tahu bulat call answered ${response.status}`);
  return context.decodeAudioData(await response.arrayBuffer());
});

/** How loud the loudspeaker is from so many metres away. */
export const callLoudness = (distance: number) =>
  LEVEL * Math.max(1 - (distance / TOFU_CALL_REACH) ** 2, 0) / (1 + (distance / HALF_LEVEL_AT) ** 2);

/** The loudspeaker of the nearest tahu bulat pickup. It repeats its call for as long as it can be heard. */
export class TofuCall {
  private voice: { source: AudioBufferSourceNode; volume: GainNode; panner: StereoPannerNode } | null = null;
  private call: AudioBuffer | null = null;
  private isLoading = false;

  /** `ahead` and `side` are metres from the rider to the pickup, or null when there is none to hear. */
  update(from: { ahead: number; side: number } | null): void {
    if (!output) return;
    const { context, groups } = output;
    const loudness = from ? callLoudness(Math.hypot(from.ahead, from.side)) : 0;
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
    loadCall(context).then((call) => (this.call = call), (error: unknown) => console.warn("Tahu bulat call did not load", error))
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
