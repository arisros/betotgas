import guitarUrl from "./recordings/campfire-guitar.mp3?url";

/** Runs on for 0.1 s at both ends, like the engine loops. */
const LOOP = { start: 0.1, seconds: 64 };
const LEVEL = 0.8;
/** A tap that starts a ride at once should not download the music first. */
const WAIT_BEFORE_DOWNLOAD_MS = 800;
const FADE_IN_SECONDS = 5;
const FADE_OUT_SECONDS = 1.2;

interface Playing {
  source: AudioBufferSourceNode;
  ending: GainNode;
}

/** A guitar that comes up slowly while the rider looks around the menu. */
export class MenuMusic {
  private wait: ReturnType<typeof setTimeout> | undefined;
  private isWanted = false;
  private isDownloading = false;
  private playing: Playing | null = null;

  constructor(private readonly context: AudioContext, private readonly destination: AudioNode) {}

  play(): void {
    if (this.isWanted) return;
    this.isWanted = true;
    this.wait = setTimeout(() => void this.download(), WAIT_BEFORE_DOWNLOAD_MS);
  }

  stop(): void {
    this.isWanted = false;
    clearTimeout(this.wait);
    if (!this.playing) return;
    const { source, ending } = this.playing;
    const now = this.context.currentTime;
    ending.gain.setValueAtTime(1, now);
    ending.gain.linearRampToValueAtTime(0, now + FADE_OUT_SECONDS);
    source.stop(now + FADE_OUT_SECONDS);
    source.onended = () => ending.disconnect();
    // Decoded it takes 12 MB, which the ride needs more.
    this.playing = null;
  }

  private async download(): Promise<void> {
    if (this.isDownloading) return;
    this.isDownloading = true;
    try {
      const response = await fetch(guitarUrl);
      if (!response.ok) throw new Error(`Menu music answered ${response.status}`);
      const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
      if (this.isWanted && !this.playing) this.playing = this.start(buffer);
    } catch (error) {
      console.warn("The menu stays quiet", error);
    } finally {
      this.isDownloading = false;
    }
  }

  private start(buffer: AudioBuffer): Playing {
    const { context } = this;
    const source = new AudioBufferSourceNode(context, {
      buffer, loop: true, loopStart: LOOP.start, loopEnd: LOOP.start + LOOP.seconds,
    });
    const beginning = new GainNode(context, { gain: 0 });
    const ending = new GainNode(context);
    beginning.gain.setValueAtTime(0, context.currentTime);
    beginning.gain.linearRampToValueAtTime(LEVEL, context.currentTime + FADE_IN_SECONDS);
    source.connect(beginning).connect(ending).connect(this.destination);
    source.start(0, LOOP.start);
    return { source, ending };
  }
}
