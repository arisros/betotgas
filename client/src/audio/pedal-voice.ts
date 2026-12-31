import type { Telemetry } from "../sim/ride/telemetry";

const SAMPLE_RATE = 24_000;
/** Clicks of the freewheel in one loop, and how many it makes for every metre that rolls by. */
const CLICKS_PER_LOOP = 16;
const CLICKS_PER_METRE = 6;
/** Clicks each second at which the loop was made. */
const LOOP_CLICKS_PER_SECOND = 40;
/** The chain runs over this many teeth in one loop, made for a cadence in the middle of the range. */
const TEETH_PER_LOOP = 64;
const LOOP_TEETH_PER_SECOND = 70;
const FREEWHEEL_LEVEL = 0.5;
const CHAIN_LEVEL = 0.22;
const SHIFT_LEVEL = 0.75;
const PEDALLING = 0.03;
const ROLLING_SPEED = 0.4;
const GLIDE_SECONDS = 0.04;
/** What a volume slider plays, because a bicycle that stands still is silent. */
export const PEDALLING_SAMPLE = { speed: 6, engineSpeed: 0.5, engineLoad: 0.6, gearPedal: 0 };

type Random = () => number;

export const isRolling = (speed: number) => speed > ROLLING_SPEED;

/** How fast the loop of the freewheel plays, so that it ticks with the wheel. */
export const freewheelRate = (speed: number) => Math.max((speed * CLICKS_PER_METRE) / LOOP_CLICKS_PER_SECOND, 0.05);

function seeded(seed: number): Random {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Adds one short hit of metal. Whatever still rings at the end of a loop carries on at its start. */
function strike(samples: Float32Array, sampleRate: number, at: number, hertz: number, decay: number, strength: number, grit: number, random: Random): void {
  const start = Math.round(at * sampleRate);
  const length = Math.round(decay * 7 * sampleRate);
  for (let index = 0; index < length; index++) {
    const time = index / sampleRate;
    const ring = Math.sin(2 * Math.PI * hertz * time) + 0.6 * Math.sin(2 * Math.PI * hertz * 1.73 * time);
    const noise = (random() * 2 - 1) * grit * Math.exp(-time / (decay * 0.3));
    samples[(start + index) % samples.length]! += (ring * 0.6 + noise) * Math.exp(-time / decay) * Math.min(time / 0.0002, 1) * strength;
  }
}

/** Brings the loudest sample to 0.8, so nothing clips. */
function levelled(samples: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  return samples.map((sample) => (sample / peak) * 0.8);
}

/** The ticking of a wheel that rolls while the pedals rest. */
export function freewheelSamples(sampleRate: number): Float32Array<ArrayBuffer> {
  const random = seeded(11);
  const samples = new Float32Array(Math.round((CLICKS_PER_LOOP / LOOP_CLICKS_PER_SECOND) * sampleRate));
  for (let click = 0; click < CLICKS_PER_LOOP; click++) {
    strike(samples, sampleRate, click / LOOP_CLICKS_PER_SECOND, 2900 + random() * 260, 0.0021, 0.8 + random() * 0.2, 0.8, random);
  }
  return levelled(samples);
}

/** The soft purr of a chain under load. */
function chainSamples(sampleRate: number): Float32Array<ArrayBuffer> {
  const random = seeded(23);
  const samples = new Float32Array(Math.round((TEETH_PER_LOOP / LOOP_TEETH_PER_SECOND) * sampleRate));
  for (let tooth = 0; tooth < TEETH_PER_LOOP; tooth++) {
    strike(samples, sampleRate, tooth / LOOP_TEETH_PER_SECOND, 1500 + random() * 500, 0.0035, 0.35 + random() * 0.4, 1.6, random);
  }
  return levelled(samples);
}

/** The click of the lever, the chain that rattles across, and the clack as it lands. It climbs to a larger sprocket with more noise. */
function shiftSamples(isLowerGear: boolean, sampleRate: number): Float32Array<ArrayBuffer> {
  const random = seeded(isLowerGear ? 41 : 37);
  const samples = new Float32Array(Math.round(0.42 * sampleRate));
  strike(samples, sampleRate, 0.002, 3400, 0.004, 0.55, 0.9, random);
  strike(samples, sampleRate, 0.03, 2600, 0.004, 0.3, 0.9, random);
  const rattles = isLowerGear ? 7 : 4;
  for (let rattle = 0; rattle < rattles; rattle++) {
    strike(samples, sampleRate, 0.09 + rattle * 0.017, 1900 + random() * 900, 0.005, 0.25 + random() * 0.25, 1.2, random);
  }
  const lands = 0.09 + rattles * 0.017 + 0.012;
  strike(samples, sampleRate, lands, isLowerGear ? 1150 : 1420, 0.012, 1, 0.9, random);
  strike(samples, sampleRate, lands + 0.022, 2300, 0.006, 0.4, 0.8, random);
  return levelled(samples);
}

/** What a bicycle sounds like instead of an engine: the chain while pedalling, the freewheel while rolling, and the gears. */
export class PedalVoice {
  private readonly output: GainNode;
  private readonly chain: { source: AudioBufferSourceNode; gain: GainNode };
  private readonly freewheel: { source: AudioBufferSourceNode; gain: GainNode };
  private readonly shifts: { up: AudioBuffer; down: AudioBuffer };
  private lastShift = 0;

  constructor(private readonly context: BaseAudioContext, destination: AudioNode) {
    this.output = new GainNode(context, { gain: 0 });
    this.output.connect(destination);
    this.chain = this.playLoop(chainSamples(SAMPLE_RATE));
    this.freewheel = this.playLoop(freewheelSamples(SAMPLE_RATE));
    this.shifts = { up: this.bufferOf(shiftSamples(false, SAMPLE_RATE)), down: this.bufferOf(shiftSamples(true, SAMPLE_RATE)) };
  }

  update({ speed, engineSpeed, engineLoad, gearPedal }: Pick<Telemetry, "speed" | "engineSpeed" | "engineLoad" | "gearPedal">, isRunning: boolean): void {
    const isPedalling = engineLoad > PEDALLING;
    this.glide(this.chain.source.playbackRate, 0.55 + engineSpeed * 0.8);
    this.glide(this.chain.gain.gain, isRolling(speed) && isPedalling ? CHAIN_LEVEL * (0.5 + 0.5 * engineLoad) : 0);
    this.glide(this.freewheel.source.playbackRate, freewheelRate(speed));
    this.glide(this.freewheel.gain.gain, isRolling(speed) && !isPedalling ? FREEWHEEL_LEVEL : 0);
    this.glide(this.output.gain, isRunning ? 1 : 0);

    const shift = Math.sign(gearPedal);
    if (shift !== 0 && shift !== this.lastShift && isRunning) this.play(shift > 0 ? this.shifts.up : this.shifts.down);
    this.lastShift = shift;
  }

  stop(): void {
    this.chain.source.stop();
    this.freewheel.source.stop();
    this.output.disconnect();
  }

  private play(buffer: AudioBuffer): void {
    const source = new AudioBufferSourceNode(this.context, { buffer, playbackRate: 0.96 + Math.random() * 0.08 });
    source.connect(new GainNode(this.context, { gain: SHIFT_LEVEL })).connect(this.output);
    source.start();
  }

  private playLoop(samples: Float32Array<ArrayBuffer>): { source: AudioBufferSourceNode; gain: GainNode } {
    const source = new AudioBufferSourceNode(this.context, { buffer: this.bufferOf(samples), loop: true });
    const gain = new GainNode(this.context, { gain: 0 });
    source.connect(gain).connect(this.output);
    source.start();
    return { source, gain };
  }

  private bufferOf(samples: Float32Array<ArrayBuffer>): AudioBuffer {
    const buffer = this.context.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    return buffer;
  }

  private glide(parameter: AudioParam, value: number): void {
    parameter.setTargetAtTime(value, this.context.currentTime, GLIDE_SECONDS);
  }
}
