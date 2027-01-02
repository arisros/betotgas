import type { EngineSound } from "../content/catalog";
import type { Telemetry } from "../sim/ride/telemetry";
import { engineBodyInto, playbackDepth } from "./engine-body";
import { engineLoop } from "./engine-loop";
import type { EngineLoop, EngineLoops } from "./engine-recording";
import { PopTrigger, popSamples } from "./exhaust-pops";
import { mufflerInto } from "./muffler";
import { ThrottleSurge } from "./throttle-surge";

/** Share of the way from idle to the limiter at which each loop was made. */
const LAYERS = [0, 0.18, 0.4, 0.68, 1];
const GLIDE_SECONDS = 0.05;
/** Share of the loudness that is left when the throttle shuts on an engine that turns faster than this. An idle keeps its own. */
const SHUT_LEVEL = 0.45;
const SHUTS_ABOVE = 0.2;
const POP_LEVEL = 0.45;
const OPEN_PIPE_POP_LEVEL = 0.9;
/** Enough for every tone of an engine, at half the work of the usual 44100 or 48000. */
const LOOP_SAMPLE_RATE = 24_000;

/** Equal power, so the loudness holds while one loop hands over to the next. */
export function layerGains(engineSpeed: number): number[] {
  return LAYERS.map((layer, index) => {
    const below = LAYERS[index - 1] ?? layer - 1;
    const above = LAYERS[index + 1] ?? layer + 1;
    const nearness = engineSpeed < layer ? (engineSpeed - below) / (layer - below) : (above - engineSpeed) / (above - layer);
    return Math.sin((Math.min(Math.max(nearness, 0), 1) * Math.PI) / 2);
  });
}

/** How much of the pulling and of the coasting loops is heard, and how loud the engine is, for a throttle from 0 to 1. */
export function throttleMix(load: number, engineSpeed: number): { pull: number; coast: number; level: number } {
  const quieter = (1 - SHUT_LEVEL) * Math.min(engineSpeed / SHUTS_ABOVE, 1);
  return { pull: load, coast: Math.sqrt(1 - load ** 2), level: (0.75 + engineSpeed * 0.35) * (1 - (1 - load) * quieter) };
}

interface Layer {
  rpm: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class EngineVoice {
  private pulling: Layer[];
  private coasting: Layer[];
  private readonly output: GainNode;
  private readonly whine: OscillatorNode;
  private readonly whineGain: GainNode;
  private readonly pop: AudioBuffer;
  private readonly popGain: GainNode;
  private readonly popTrigger = new PopTrigger();
  private readonly throttleSurge = new ThrottleSurge();

  constructor(private readonly context: BaseAudioContext, destination: AudioNode, private readonly sound: EngineSound) {
    this.output = new GainNode(context, { gain: 0 });
    this.output.connect(engineBodyInto(context, destination, sound));
    this.pulling = LAYERS.map((share) => this.synthesizeLayer(share, true));
    this.coasting = LAYERS.map((share) => this.synthesizeLayer(share, false));
    this.pop = this.bufferOf(popSamples(sound, LOOP_SAMPLE_RATE));
    this.popGain = new GainNode(context, { gain: 0 });
    this.popGain.connect(this.output);
    this.whine = new OscillatorNode(context, { type: "triangle", frequency: 200 });
    this.whineGain = new GainNode(context, { gain: 0 });
    this.whine.connect(this.whineGain).connect(this.output);
    this.whine.start();
  }

  /** Fades from the synthesized loops to recorded ones, which arrive after the ride has started. */
  replaceLoops({ pulling, coasting }: EngineLoops): void {
    for (const { source, gain } of [...this.pulling, ...this.coasting]) {
      this.glide(gain.gain, 0);
      source.stop(this.context.currentTime + GLIDE_SECONDS * 8);
    }
    const muffler = mufflerInto(this.context, this.output, this.sound);
    this.pulling = pulling.map((loop) => this.playLoop(loop, muffler));
    this.coasting = coasting.map((loop) => this.playLoop(loop, muffler));
  }

  update(telemetry: Telemetry, isRunning: boolean): void {
    const { engineSpeed, engineLoad, engineBraking, speed } = telemetry;
    const rpm = this.rpmAt(engineSpeed);
    const gains = layerGains(engineSpeed);
    const { pull, coast, level } = throttleMix(engineLoad, engineSpeed);
    const surge = this.throttleSurge.update(engineLoad, this.context.currentTime);
    gains.forEach((gain, index) => {
      for (const [layers, share] of [[this.pulling, pull], [this.coasting, coast]] as const) {
        const layer = layers[index]!;
        this.glide(layer.source.playbackRate, (rpm / layer.rpm) * playbackDepth(this.sound));
        this.glide(layer.gain.gain, gain * share);
      }
    });
    const isOpenPipe = (this.sound.trebleDecibels ?? 0) > 0;
    this.glide(this.popGain.gain, (coast * (isOpenPipe ? OPEN_PIPE_POP_LEVEL : POP_LEVEL)) / SHUT_LEVEL);
    const pops = this.sound.strokes === 2 ? [] : this.popTrigger.update(telemetry, this.context.currentTime);
    for (const { delaySeconds, strength } of pops) {
      const source = new AudioBufferSourceNode(this.context, { buffer: this.pop, playbackRate: 0.85 + strength * 0.3 });
      source.connect(new GainNode(this.context, { gain: strength })).connect(this.popGain);
      source.start(this.context.currentTime + delaySeconds);
    }
    this.glide(this.whine.frequency, 160 + speed * 38);
    this.glide(this.whineGain.gain, Math.min(speed / 12, 1) * (0.006 + engineBraking * 0.05) * this.sound.beltWhine);
    this.glide(this.output.gain, isRunning ? level * surge : 0);
  }

  stop(): void {
    for (const { source } of [...this.pulling, ...this.coasting]) source.stop();
    this.whine.stop();
    this.output.disconnect();
  }

  private rpmAt(engineSpeed: number): number {
    return this.sound.idleRpm + engineSpeed * (this.sound.limiterRpm - this.sound.idleRpm);
  }

  private synthesizeLayer(share: number, isPulling: boolean): Layer {
    const rpm = this.rpmAt(share);
    return this.playLoop({ rpm, buffer: this.bufferOf(engineLoop(this.sound, rpm, isPulling, LOOP_SAMPLE_RATE)) });
  }

  private bufferOf(samples: Float32Array<ArrayBuffer>): AudioBuffer {
    const buffer = this.context.createBuffer(1, samples.length, LOOP_SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    return buffer;
  }

  private playLoop({ rpm, buffer }: EngineLoop, destination: AudioNode = this.output): Layer {
    const { context } = this;
    const source = new AudioBufferSourceNode(context, { buffer, loop: true });
    const gain = new GainNode(context, { gain: 0 });
    source.connect(gain).connect(destination);
    source.start();
    return { rpm, source, gain };
  }

  private glide(parameter: AudioParam, value: number): void {
    parameter.setTargetAtTime(value, this.context.currentTime, GLIDE_SECONDS);
  }
}
