import type { BikeSpec, EngineSound } from "../content/catalog";
import { engineBodyInto } from "./engine-body";
import { engineLoop } from "./engine-loop";
import { loadRecording, type EngineLoop } from "./engine-recording";
import { mufflerInto } from "./muffler";
import { passingMotorSamples } from "./motor-voice";
import { freewheelSamples } from "./pedal-voice";

/** At half the work of the usual 44100 or 48000. */
const SAMPLE_RATE = 24_000;
/** Friends on an engine are heard at one loop, close to the middle of the range of every bike. */
const LOOP_RPM = 4500;
const MIDDLE_LAYER = 2;
/** A friend on a bicycle is only heard from close by. */
const FREEWHEEL_LEVEL = 0.35;

export const powerOf = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);

/** The recording as it leaves this bike's exhaust, as loud as the synthesized loop. Filtered once, so seven friends need no filters. */
async function recordedLoop(context: BaseAudioContext, sound: EngineSound, power: number): Promise<EngineLoop | null> {
  const loops = await loadRecording(context, sound);
  const layer = loops?.pulling[MIDDLE_LAYER];
  if (!layer) return null;
  const { length, sampleRate } = layer.buffer;
  const workshop = new OfflineAudioContext(1, length * 2, sampleRate);
  const source = new AudioBufferSourceNode(workshop, { buffer: layer.buffer, loop: true });
  source.connect(mufflerInto(workshop, engineBodyInto(workshop, workshop.destination, sound), sound));
  source.start();
  const rendered = await workshop.startRendering();
  // The filters have settled in the second round, so it repeats without a click.
  const samples = rendered.getChannelData(0).slice(length);
  const gain = power / powerOf(samples);
  const buffer = context.createBuffer(1, length, sampleRate);
  buffer.copyToChannel(samples.map((sample) => sample * gain), 0);
  return { rpm: layer.rpm, buffer };
}

/** One engine loop for each kind of bike that comes near, made when it is first heard. */
export class FriendLoops {
  private readonly loops = new Map<string, EngineLoop>();

  constructor(private readonly context: BaseAudioContext, private readonly onReplaced: (bikeId: string) => void) {}

  get({ id, sound }: BikeSpec): EngineLoop {
    const known = this.loops.get(id);
    if (known) return known;
    const samples = sound.isPedalled
      ? freewheelSamples(SAMPLE_RATE).map((sample) => sample * FREEWHEEL_LEVEL)
      : sound.isElectric ? passingMotorSamples(SAMPLE_RATE) : engineLoop(sound, LOOP_RPM, true, SAMPLE_RATE);
    const buffer = this.context.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    const loop = { rpm: LOOP_RPM, buffer };
    this.loops.set(id, loop);
    if (!sound.isPedalled && !sound.isElectric) void this.replaceWithRecording(id, sound, powerOf(samples));
    return loop;
  }

  private async replaceWithRecording(id: string, sound: EngineSound, power: number): Promise<void> {
    try {
      const loop = await recordedLoop(this.context, sound, power);
      if (!loop) return;
      this.loops.set(id, loop);
      this.onReplaced(id);
    } catch (error) {
      console.warn("A friend keeps the synthesized engine", error);
    }
  }
}
