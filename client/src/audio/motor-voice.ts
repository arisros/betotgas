import type { Telemetry } from "../sim/ride/telemetry";

const SAMPLE_RATE = 24_000;
/** Road speed at which the loops play as they were made, and how often the motor turns in one second of them. */
const LOOP_SPEED = 12;
const TURNS_PER_LOOP = 50;
/** Teeth on the small gear, which set the pitch of the whine. */
const TEETH = 11;
const WHINE_LEVEL = 0.1;
const BITE_LEVEL = 0.13;
const HUM_LEVEL = 0.24;
/** What is left of the whine with the throttle shut. */
const SHUT_SHARE = 0.3;
/** Full sound from this speed, so it grows out of silence. */
const FULL_SOUND_SPEED = 5;
/** The pitch sinks a little as the throttle shuts, so the rider hears it at once. */
const SHUT_DROP = 0.03;
const GLIDE_SECONDS = 0.05;
/** What a volume slider plays, because a motor that stands still is silent. */
export const DRIVING_SAMPLE = { speed: 9, engineLoad: 0.7 };

/** How fast the loops play, so that the pitch follows the wheel without a step. */
export const motorRate = (speed: number) => Math.max(speed / LOOP_SPEED, 0.01);

/** 0 at a standstill and 1 once the motor is well on its way. */
export function motorLoudness(speed: number): number {
  const share = Math.min(Math.max(speed / FULL_SOUND_SPEED, 0), 1);
  return share * share * (3 - 2 * share);
}

/** A tone that turns a whole number of times in the loop, so it repeats without a click. */
interface Tone {
  turns: number;
  strength: number;
}

/** Each tone swells slowly and out of step with the others. A level tone tires the ear. */
function toneLoop(tones: readonly Tone[], sampleRate: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(sampleRate);
  tones.forEach(({ turns, strength }, index) => {
    const swells = 1 + (index % 4);
    for (let at = 0; at < samples.length; at++) {
      const phase = (2 * Math.PI * at) / samples.length;
      const swell = 1 + 0.18 * Math.sin(swells * phase + index * 2.4);
      samples[at]! += strength * swell * Math.sin(turns * phase + index * 1.7);
    }
  });
  const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  return samples.map((sample) => (sample / peak) * 0.8);
}

/** A tone with a softer one on each side, which is how a gear that is not perfectly round sings. */
const geared = (order: number, strength: number): Tone[] => [
  { turns: order * TURNS_PER_LOOP, strength },
  { turns: (order - 1) * TURNS_PER_LOOP, strength: strength * 0.22 },
  { turns: (order + 1) * TURNS_PER_LOOP, strength: strength * 0.16 },
];

const WHINE = [...geared(TEETH, 1), ...geared(TEETH * 1.5 + 0.5, 0.34), ...geared(TEETH * 2, 0.3), ...geared(TEETH * 3, 0.08)];
/** Half a turn apart, so the teeth growl against each other. */
const BITE = [5, 5.5, 8, 11, 11.5, 16, 16.5, 22, 27.5].map((order, index) => ({ turns: order * TURNS_PER_LOOP, strength: 1 / (1 + index * 0.35) }));
const HUM = [1, 2, 3, 4, 6].map((order, index) => ({ turns: order * TURNS_PER_LOOP, strength: [0.7, 1, 0.55, 0.4, 0.2][index]! }));

/** Everything in one loop, for a friend's bike that passes by. */
export function passingMotorSamples(sampleRate: number): Float32Array<ArrayBuffer> {
  const [whine, bite, hum] = [WHINE, BITE, HUM].map((tones) => toneLoop(tones, sampleRate)) as [Float32Array, Float32Array, Float32Array];
  return Float32Array.from(whine, (sample, at) => sample * 0.45 + bite[at]! * 0.2 + hum[at]! * 0.35);
}

interface Layer {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/** An electric motor as a toy race car the size of a scooter: a whine, gears that bite under load, and a low hum. */
export class MotorVoice {
  private readonly output: GainNode;
  private readonly whine: Layer;
  private readonly bite: Layer;
  private readonly hum: Layer;

  constructor(private readonly context: BaseAudioContext, destination: AudioNode) {
    this.output = new GainNode(context, { gain: 0 });
    // Takes the edge off at full speed, where the whine is highest.
    this.output.connect(new BiquadFilterNode(context, { type: "lowpass", frequency: 2600, Q: 0.5 })).connect(destination);
    this.whine = this.playLoop(WHINE);
    this.bite = this.playLoop(BITE);
    this.hum = this.playLoop(HUM);
  }

  update({ speed, engineLoad }: Pick<Telemetry, "speed" | "engineLoad">, isRunning: boolean): void {
    const loudness = motorLoudness(speed);
    const rate = motorRate(speed) * (1 - SHUT_DROP * (1 - engineLoad));
    for (const { source } of [this.whine, this.bite, this.hum]) this.glide(source.playbackRate, rate);
    this.glide(this.whine.gain.gain, WHINE_LEVEL * loudness * (SHUT_SHARE + (1 - SHUT_SHARE) * engineLoad));
    this.glide(this.bite.gain.gain, BITE_LEVEL * loudness * engineLoad);
    this.glide(this.hum.gain.gain, HUM_LEVEL * loudness * (0.5 + 0.5 * engineLoad));
    this.glide(this.output.gain, isRunning ? 1 : 0);
  }

  stop(): void {
    for (const { source } of [this.whine, this.bite, this.hum]) source.stop();
    this.output.disconnect();
  }

  private playLoop(tones: readonly Tone[]): Layer {
    const samples = toneLoop(tones, SAMPLE_RATE);
    const buffer = this.context.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    const source = new AudioBufferSourceNode(this.context, { buffer, loop: true });
    const gain = new GainNode(this.context, { gain: 0 });
    source.connect(gain).connect(this.output);
    source.start();
    return { source, gain };
  }

  private glide(parameter: AudioParam, value: number): void {
    parameter.setTargetAtTime(value, this.context.currentTime, GLIDE_SECONDS);
  }
}
