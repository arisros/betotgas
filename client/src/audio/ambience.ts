import type { RideState } from "../sim/ride/bike";
import type { Road } from "../sim/road/road";
import type { RouteSpec } from "../sim/road/route";
import { addCrickets } from "./crickets";
import { FriendVoices, type FriendBikes, type Listener } from "./friend-voices";
import { output } from "./sound";

/** Enough for wind and rain, at half the work of the usual 44100 or 48000. */
const SAMPLE_RATE = 24_000;
const NOISE_SECONDS = 4;

const WIND_LEVEL = 0.175;
/** Share of the wind that a fallen rider still hears. */
const WIND_NEAR_GROUND = 0.2;
const HISS_LEVEL = 0.085;
const DROPS_LEVEL = 0.15;
const BIRDS_LEVEL = 0.2;

/** The same as the rain on screen. */
const RAIN_FADE_LENGTH = 40;
const FULL_WIND_SPEED = 30;
/** Metres per second of the wind that plays when its slider moves, since a parked bike has none. */
const SAMPLE_WIND_SPEED = 16;
const NATURE_FADE_START = 5;
const NATURE_FADE_END = 16;

type Random = () => number;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

function smoothstep(value: number, start: number, end: number): number {
  const share = clamp((value - start) / (end - start), 0, 1);
  return share * share * (3 - 2 * share);
}

export const windLevel = (speed: number) => clamp(speed / FULL_WIND_SPEED, 0, 1);
export const windHertz = (speed: number) => 320 + windLevel(speed) * 900;

/** Around 1. The waves never line up, so the gusts do not repeat. */
export const gustAt = (seconds: number) =>
  1 + 0.16 * Math.sin(seconds * 0.71) + 0.11 * Math.sin(seconds * 1.37 + 1) + 0.07 * Math.sin(seconds * 2.93 + 2);

export const rainLevel = (s: number, { start, end }: RouteSpec["wetZone"]) =>
  smoothstep(s, start - RAIN_FADE_LENGTH, start) * (1 - smoothstep(s, end, end + RAIN_FADE_LENGTH));

/** Wind covers the birds and crickets at speed, and they hide from the rain. */
export const natureLevel = (speed: number, rain: number) =>
  (1 - smoothstep(speed, NATURE_FADE_START, NATURE_FADE_END)) * (1 - rain) ** 2;

export interface Note {
  /** Seconds after the song starts. */
  start: number;
  seconds: number;
  fromHertz: number;
  toHertz: number;
  strength: number;
}

/** One short song. A bird repeats a theme with small changes, and the next song has another theme. */
export function birdSong(random: Random = Math.random): Note[] {
  const theme = Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
    const fromHertz = 2300 + random() * 1900;
    return { fromHertz, toHertz: fromHertz * (0.78 + random() * 0.5), seconds: 0.05 + random() * 0.13 };
  });
  const repeats = 1 + Math.floor(random() * 4);
  let start = 0;
  return Array.from({ length: repeats }, () => theme).flat().map(({ fromHertz, toHertz, seconds }) => {
    const drift = 0.97 + random() * 0.06;
    const note = { start, seconds, fromHertz: fromHertz * drift, toHertz: toHertz * drift, strength: 0.5 + random() * 0.5 };
    start += seconds + 0.03 + random() * 0.1;
    return note;
  });
}

function noise(seconds: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(seconds * SAMPLE_RATE);
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  return samples;
}

/** Adds a sound that may run past the end of the loop, where it carries on at the start. */
function addTo(loop: Float32Array, startSeconds: number, seconds: number, sampleAt: (time: number) => number): void {
  const first = Math.floor(startSeconds * SAMPLE_RATE);
  const length = Math.floor(seconds * SAMPLE_RATE);
  for (let index = 0; index < length; index++) loop[(first + index) % loop.length]! += sampleAt(index / SAMPLE_RATE);
}

/** Drops on the helmet and the road: many faint ones and a few heavy ones. */
export function dropsLoop(seconds: number, random: Random = Math.random): Float32Array<ArrayBuffer> {
  const loop = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  for (let drop = 0; drop < seconds * 55; drop++) {
    const strength = 0.08 + 0.6 * random() ** 5;
    const hertz = 700 + 2400 * random() * (1 - strength * 0.7);
    const decay = 0.003 + 0.007 * random();
    addTo(loop, random() * seconds, decay * 7, (time) =>
      Math.sin(2 * Math.PI * hertz * time * (1 + time * 9)) * Math.exp(-time / decay) * strength);
  }
  return loop.map((sample) => Math.tanh(sample));
}

function bufferOf(context: BaseAudioContext, ...channels: Float32Array<ArrayBuffer>[]): AudioBuffer {
  const buffer = context.createBuffer(channels.length, channels[0]!.length, SAMPLE_RATE);
  channels.forEach((samples, channel) => buffer.copyToChannel(samples, channel));
  return buffer;
}

function playLoop(context: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const source = new AudioBufferSourceNode(context, { buffer, loop: true });
  source.start();
  return source;
}

/** One tone for all its songs, so a song adds no nodes. */
class Bird {
  private readonly tone: OscillatorNode;
  private readonly volume: GainNode;
  private readonly panner: StereoPannerNode;
  private singsAt = 0;

  constructor(private readonly context: BaseAudioContext, destination: AudioNode, private readonly pitch: number) {
    this.tone = new OscillatorNode(context, { frequency: 3000 });
    this.volume = new GainNode(context, { gain: 0 });
    this.panner = new StereoPannerNode(context);
    this.tone.connect(this.volume).connect(this.panner).connect(destination);
    this.tone.start();
  }

  update(isQuiet: boolean): void {
    const now = this.context.currentTime;
    if (isQuiet) this.singsAt = now + 0.5 + Math.random() * 4;
    if (now < this.singsAt) return;
    this.panner.pan.setValueAtTime(Math.random() * 1.6 - 0.8, now);
    const loudness = 0.4 + Math.random() * 0.6;
    let end = now;
    for (const { start, seconds, fromHertz, toHertz, strength } of birdSong()) {
      const from = now + 0.02 + start;
      end = from + seconds;
      this.tone.frequency.setValueAtTime(fromHertz * this.pitch, from);
      this.tone.frequency.exponentialRampToValueAtTime(toHertz * this.pitch, end);
      this.volume.gain.setValueAtTime(0, from);
      this.volume.gain.linearRampToValueAtTime(strength * loudness, from + seconds * 0.3);
      this.volume.gain.linearRampToValueAtTime(0, end);
    }
    this.singsAt = end + 1.2 + Math.random() * 5;
  }
}

export interface Surroundings {
  ride: Listener & Pick<RideState, "crashSecondsLeft">;
  road: Pick<Road, "route" | "at" | "toWorld">;
  /** By player id. */
  friends: FriendBikes;
}

interface Layers {
  context: BaseAudioContext;
  natureVolume: GainNode;
  friendVolume: GainNode;
  windTone: BiquadFilterNode;
  wind: GainNode;
  rain: GainNode;
  nature: GainNode;
  birds: Bird[];
  friendVoices: FriendVoices;
}

/** Everything the rider hears besides their own bike. */
export class Ambience {
  private layers: Layers | null = null;

  update({ ride, road, friends }: Surroundings, isRiding: boolean): void {
    if (!output) return;
    this.layers ??= createLayers(output.context, output.groups);
    const { context, natureVolume, friendVolume, windTone, wind, rain, nature, birds, friendVoices } = this.layers;
    const now = context.currentTime;
    const isSampling = !isRiding && output.isSampling("nature");
    const { s, crashSecondsLeft } = ride;
    const speed = isSampling ? SAMPLE_WIND_SPEED : ride.speed;
    const shelter = crashSecondsLeft > 0 ? WIND_NEAR_GROUND : 1;
    const gust = gustAt(now);
    const wetness = rainLevel(s, road.route.wetZone);
    const liveliness = natureLevel(speed, wetness);
    // Wind, rain and friends at once give way to each other, which keeps the full mix from clipping.
    const busyness = windLevel(speed) ** 2 + wetness ** 2 + Math.min(friendVoices.crowd, 1);
    const share = 1 / Math.max(busyness - 0.25, 1);
    natureVolume.gain.setTargetAtTime(isRiding || isSampling ? share : 0, now, 0.1);
    friendVolume.gain.setTargetAtTime(isRiding ? share : 0, now, 0.1);
    windTone.frequency.setTargetAtTime(windHertz(speed) * (0.6 + gust * 0.4), now, 0.2);
    wind.gain.setTargetAtTime(windLevel(speed) * gust * WIND_LEVEL * shelter, now, 0.15);
    rain.gain.setTargetAtTime(wetness, now, 0.15);
    nature.gain.setTargetAtTime(liveliness, now, 0.4);
    for (const bird of birds) bird.update(!isRiding || liveliness < 0.1);
    friendVoices.update(ride, road, friends);
  }
}

function createLayers(context: BaseAudioContext, groups: Record<"nature" | "others", AudioNode>): Layers {
  const silentInto = (destination: AudioNode) => {
    const gain = new GainNode(context, { gain: 0 });
    gain.connect(destination);
    return gain;
  };
  const [natureVolume, friendVolume] = [silentInto(groups.nature), silentInto(groups.others)];
  const [wind, rain, nature] = [silentInto(natureVolume), silentInto(natureVolume), silentInto(natureVolume)];

  const air = playLoop(context, bufferOf(context, noise(NOISE_SECONDS), noise(NOISE_SECONDS)));
  const windTone = new BiquadFilterNode(context, { type: "bandpass", frequency: windHertz(0), Q: 0.6 });
  air.connect(windTone).connect(wind);

  air.connect(new BiquadFilterNode(context, { type: "bandpass", frequency: 2600, Q: 0.4 }))
    .connect(new GainNode(context, { gain: HISS_LEVEL })).connect(rain);
  const drops = dropsLoop(6);
  const middle = drops.length / 2;
  const otherEar = new Float32Array(drops.length);
  otherEar.set(drops.subarray(middle));
  otherEar.set(drops.subarray(0, middle), middle);
  playLoop(context, bufferOf(context, drops, otherEar))
    .connect(new GainNode(context, { gain: DROPS_LEVEL })).connect(rain);

  void addCrickets(context, nature);
  const songs = new GainNode(context, { gain: BIRDS_LEVEL });
  songs.connect(nature);
  const birds = [1, 1.25].map((pitch) => new Bird(context, songs, pitch));

  return { context, natureVolume, friendVolume, windTone, wind, rain, nature, birds, friendVoices: new FriendVoices(context, friendVolume) };
}
