import { Knocks, type KnockKind } from "../sim/ride/knocks";
import type { Telemetry } from "../sim/ride/telemetry";

const SAMPLE_RATE = 24_000;
const GLIDE_SECONDS = 0.05;

interface Ring {
  hertz: number;
  decaySeconds: number;
  gain: number;
}

interface Shape {
  seconds: number;
  noise: number;
  noiseDecay: number;
  rings: readonly Ring[];
  volume: number;
  /** When it hits again, and how hard. */
  bounces?: readonly { after: number; strength: number }[];
}

/** What each knock is made of: a burst of noise and the parts that ring after it. */
const SHAPES: Record<KnockKind, Shape> = {
  gear: {
    seconds: 0.14, noise: 0.5, noiseDecay: 0.006, volume: 0.3,
    rings: [{ hertz: 190, decaySeconds: 0.03, gain: 1 }, { hertz: 730, decaySeconds: 0.014, gain: 0.6 }, { hertz: 1850, decaySeconds: 0.007, gain: 0.35 }],
  },
  lever: {
    seconds: 0.05, noise: 0.35, noiseDecay: 0.002, volume: 0.07,
    rings: [{ hertz: 1500, decaySeconds: 0.005, gain: 1 }, { hertz: 3400, decaySeconds: 0.003, gain: 0.5 }],
  },
  bump: {
    seconds: 0.3, noise: 0.45, noiseDecay: 0.02, volume: 0.55,
    rings: [{ hertz: 62, decaySeconds: 0.07, gain: 1 }, { hertz: 118, decaySeconds: 0.045, gain: 0.7 }, { hertz: 410, decaySeconds: 0.016, gain: 0.25 }],
  },
  crash: {
    seconds: 0.7, noise: 0.9, noiseDecay: 0.008, volume: 0.62,
    rings: [
      { hertz: 78, decaySeconds: 0.06, gain: 1 }, { hertz: 215, decaySeconds: 0.035, gain: 0.8 }, { hertz: 540, decaySeconds: 0.025, gain: 0.5 },
      { hertz: 1270, decaySeconds: 0.045, gain: 0.25 }, { hertz: 2890, decaySeconds: 0.03, gain: 0.15 },
    ],
    bounces: [{ after: 0.11, strength: 0.55 }, { after: 0.19, strength: 0.3 }, { after: 0.34, strength: 0.4 }, { after: 0.47, strength: 0.15 }],
  },
};

/** One knock, as loud as it gets at 1. */
export function knockSamples(kind: KnockKind, sampleRate: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const { seconds, noise, noiseDecay, rings, bounces = [] } = SHAPES[kind];
  const hits = [{ after: 0, strength: 1 }, ...bounces];
  const samples = new Float32Array(Math.round(sampleRate * seconds));
  let peak = 0;
  for (let index = 0; index < samples.length; index++) {
    let sample = 0;
    for (const { after, strength } of hits) {
      const time = index / sampleRate - after;
      if (time < 0) continue;
      sample += (random() * 2 - 1) * noise * Math.exp(-time / noiseDecay) * strength;
      for (const { hertz, decaySeconds, gain } of rings) sample += Math.sin(2 * Math.PI * hertz * time) * Math.exp(-time / decaySeconds) * gain * strength;
    }
    samples[index] = sample * Math.min((samples.length - index) / (sampleRate * 0.01), 1);
    peak = Math.max(peak, Math.abs(samples[index]!));
  }
  return samples.map((sample) => sample / peak);
}

/** How loud the pads rub on the discs. It is a low whisper at speed and a groan just before the bike stops. */
export function brakeRub({ speed, frontBrake, rearBrake, isDown }: Telemetry): number {
  if (isDown) return 0;
  return Math.max(frontBrake, rearBrake * 0.7) * Math.min(speed / 3, 1) * (0.5 + 0.5 / (1 + speed / 5));
}

/** Gears, levers, bumps and falls, and the brake pads. */
export class KnockVoice {
  private readonly knocks = new Knocks();
  /** One of the takes plays each time. */
  private readonly takes: Record<KnockKind, AudioBuffer[]>;
  private readonly padGain: GainNode;

  constructor(private readonly context: BaseAudioContext, private readonly destination: AudioNode, noise: AudioNode) {
    const bufferOf = (kind: KnockKind) => {
      const samples = knockSamples(kind, SAMPLE_RATE);
      const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.copyToChannel(samples, 0);
      return [buffer];
    };
    this.takes = { gear: bufferOf("gear"), lever: bufferOf("lever"), bump: bufferOf("bump"), crash: bufferOf("crash") };
    this.padGain = new GainNode(context, { gain: 0 });
    this.padGain.connect(destination);
    noise.connect(new BiquadFilterNode(context, { type: "bandpass", frequency: 640, Q: 1.6 })).connect(this.padGain);
  }

  replaceCrashes(takes: AudioBuffer[]): void {
    this.takes.crash = takes;
  }

  /** A bicycle has no gearbox to knock, since its chain is heard instead. */
  update(telemetry: Telemetry, isRiding: boolean, hasGearbox = true): void {
    this.padGain.gain.setTargetAtTime(isRiding ? brakeRub(telemetry) * 0.12 : 0, this.context.currentTime, GLIDE_SECONDS);
    const knocks = this.knocks.read(telemetry);
    if (!isRiding) return;
    for (const { kind, strength } of knocks) {
      if (kind === "gear" && !hasGearbox) continue;
      const takes = this.takes[kind];
      const buffer = takes[Math.floor(Math.random() * takes.length)]!;
      const source = new AudioBufferSourceNode(this.context, { buffer, playbackRate: 0.94 + Math.random() * 0.12 });
      source.connect(new GainNode(this.context, { gain: strength * SHAPES[kind].volume })).connect(this.destination);
      source.start();
    }
  }
}
