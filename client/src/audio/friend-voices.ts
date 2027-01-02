import { motorLoudness, motorRate } from "./motor-voice";
import { freewheelRate, isRolling } from "./pedal-voice";
import { BIKES, type BikeSpec } from "../content/catalog";
import type { RideState } from "../sim/ride/bike";
import type { Road } from "../sim/road/road";
import { loadCrashRecording, type CrashRecording } from "./crash-recording";
import type { EngineLoop } from "./engine-recording";
import { FriendLoops } from "./friend-loop";
import { HORN_LEVEL, HornVoice } from "./horn-voice";

const ENGINE_LEVEL = 0.28;
const IMPACT_LEVEL = 0.5;
const SLIDE_LEVEL = 0.4;
const FULL_SLIDE_SPEED = 12;

const EARSHOT = 70;
/** Past earshot, so a friend at the edge does not start and stop. */
const RELEASE_DISTANCE = 80;
/** A horn and a crash are loud, so they carry further than an engine. */
const LOUD_EARSHOT = 150;
const RELEASE_SECONDS = 0.6;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** -1 is the left ear and 1 the right, for a bike so many metres ahead and to the right. */
export const panOf = (ahead: number, side: number) => side / (Math.hypot(ahead, side) + 0.4);

/** 1 beside the rider and 0 out of earshot. */
export const closenessOf = (distance: number) =>
  Math.max(1 - (distance / EARSHOT) ** 2, 0) / (1 + (distance / 8) ** 2);

/** The same for a horn or a crash. */
export const loudClosenessOf = (distance: number) =>
  Math.max(1 - (distance / LOUD_EARSHOT) ** 2, 0) / (1 + (distance / 25) ** 2);

/** Above 1 while a bike comes closer. Twice the real shift, since riders in a group pass each other slowly. */
export const passingPitch = (ahead: number, distance: number, speedAdvantage: number) =>
  clamp(1 - (2 * speedAdvantage * ahead) / (distance + 3) / 340, 0.88, 1.12);

/** What a friend's phone says about their bike. */
export interface FriendBike {
  /** Id of the kind of bike. */
  bike: string;
  s: number;
  d: number;
  speed: number;
  /** Engine speed from 0 to 1. */
  engine: number;
  isHonking: boolean;
  isDown: boolean;
}

export type FriendBikes = ReadonlyMap<number, FriendBike>;
export type Listener = Pick<RideState, "s" | "d" | "heading" | "speed">;

/** Where a sound comes from, in metres from the rider, and which ear hears it. */
export interface Heard {
  ahead: number;
  side: number;
  distance: number;
  pan: number;
}

/** Tells where the rider hears a place on the road. */
export function listenFrom(ride: Listener, road: Pick<Road, "at" | "toWorld">): (s: number, d: number) => Heard {
  const rider = road.toWorld(ride.s, ride.d);
  const facing = road.at(ride.s).heading + ride.heading;
  return (s, d) => {
    const place = road.toWorld(s, d);
    const [east, south] = [place.x - rider.x, place.z - rider.z];
    const ahead = east * Math.sin(facing) - south * Math.cos(facing);
    const side = east * Math.cos(facing) + south * Math.sin(facing);
    return { ahead, side, distance: Math.hypot(ahead, side), pan: panOf(ahead, side) };
  };
}

class PassingBike {
  private readonly source: AudioBufferSourceNode;
  private readonly muffler: BiquadFilterNode;
  private readonly volume: GainNode;
  private readonly panner: StereoPannerNode;
  /** Keeps two of the same engine from sounding like one. */
  private readonly ownPitch: number;

  constructor(
    private readonly context: BaseAudioContext, destination: AudioNode,
    readonly spec: BikeSpec, private readonly loop: EngineLoop, id: number, pan: number,
  ) {
    this.ownPitch = 0.94 + ((id * 0.37) % 1) * 0.12;
    this.source = new AudioBufferSourceNode(context, { buffer: loop.buffer, loop: true });
    this.source.start();
    this.muffler = new BiquadFilterNode(context, { type: "lowpass", frequency: 900 });
    this.volume = new GainNode(context, { gain: 0 });
    this.panner = new StereoPannerNode(context, { pan });
    this.source.connect(this.muffler).connect(this.volume).connect(this.panner).connect(destination);
  }

  update({ engine, speed }: FriendBike, pan: number, closeness: number, level: number, pitch: number): void {
    const { idleRpm, limiterRpm, isPedalled, isElectric } = this.spec.sound;
    // A friend who pauses or drops out keeps the last engine speed they sent.
    const rpm = idleRpm + (speed < 1 ? 0 : engine) * (limiterRpm - idleRpm);
    const now = this.context.currentTime;
    const rate = isPedalled ? freewheelRate(speed) : isElectric ? motorRate(speed) : rpm / this.loop.rpm;
    const loudness = isPedalled ? Number(isRolling(speed)) : isElectric ? motorLoudness(speed) : 1;
    this.source.playbackRate.setTargetAtTime(rate * this.ownPitch * pitch, now, 0.08);
    this.muffler.frequency.setTargetAtTime(900 + closeness * 5000, now, 0.08);
    this.volume.gain.setTargetAtTime(level * loudness, now, 0.08);
    this.panner.pan.setTargetAtTime(pan, now, 0.05);
  }

  release(): void {
    this.volume.gain.setTargetAtTime(0, this.context.currentTime, RELEASE_SECONDS / 8);
    this.source.onended = () => this.panner.disconnect();
    this.source.stop(this.context.currentTime + RELEASE_SECONDS);
  }
}

/** A friend's horn while they hold it. */
class FriendHorn {
  private readonly panner: StereoPannerNode;
  private readonly horn: HornVoice;

  constructor(private readonly context: BaseAudioContext, destination: AudioNode, spec: BikeSpec, pan: number) {
    this.panner = new StereoPannerNode(context, { pan });
    this.panner.connect(destination);
    this.horn = new HornVoice(context, this.panner, spec.horn);
  }

  update(pan: number, level: number): void {
    this.panner.pan.setTargetAtTime(pan, this.context.currentTime, 0.05);
    this.horn.update(level);
  }

  release(): void {
    this.horn.stop(() => this.panner.disconnect());
  }
}

/** One fall: the hit, then the bike that slides on until it lies still. */
class FriendCrash {
  private readonly panner: StereoPannerNode;
  private readonly slide: AudioBufferSourceNode;
  private readonly slideVolume: GainNode;

  constructor(private readonly context: BaseAudioContext, destination: AudioNode, { impacts, slide }: CrashRecording, pan: number, closeness: number) {
    this.panner = new StereoPannerNode(context, { pan });
    this.panner.connect(destination);
    const impact = new AudioBufferSourceNode(context, { buffer: impacts[Math.floor(Math.random() * impacts.length)]! });
    impact.connect(new GainNode(context, { gain: closeness * IMPACT_LEVEL })).connect(this.panner);
    impact.start();
    this.slide = new AudioBufferSourceNode(context, { buffer: slide, loop: true });
    this.slideVolume = new GainNode(context, { gain: 0 });
    this.slide.connect(this.slideVolume).connect(this.panner);
    this.slide.start();
  }

  update(speed: number, pan: number, closeness: number): void {
    const now = this.context.currentTime;
    this.panner.pan.setTargetAtTime(pan, now, 0.05);
    this.slideVolume.gain.setTargetAtTime(closeness * Math.min(speed / FULL_SLIDE_SPEED, 1) ** 0.7 * SLIDE_LEVEL, now, 0.05);
  }

  /** Waits for the hit to ring out, in case the friend is up again at once. */
  release(): void {
    this.slideVolume.gain.setTargetAtTime(0, this.context.currentTime, 0.05);
    this.slide.onended = () => this.panner.disconnect();
    this.slide.stop(this.context.currentTime + 1.2);
  }
}

interface Released {
  release(): void;
}

function releaseFrom(voices: Map<number, Released>, id: number): void {
  voices.get(id)?.release();
  voices.delete(id);
}

/** The other riders in the room: each engine, horn and fall, from where it happens. */
export class FriendVoices {
  /** How much friends sound together, so seven bikes are not seven times as loud. */
  crowd = 0;
  private readonly loops: FriendLoops;
  private crashRecording: CrashRecording | null = null;
  private readonly engines = new Map<number, PassingBike>();
  private readonly horns = new Map<number, FriendHorn>();
  private readonly crashes = new Map<number, FriendCrash>();
  /** Riders seen upright, so one who already lies there when they join does not fall again. */
  private readonly upright = new Set<number>();

  constructor(private readonly context: BaseAudioContext, private readonly destination: AudioNode) {
    this.loops = new FriendLoops(context, (bikeId) => {
      for (const [id, { spec }] of this.engines) if (spec.id === bikeId) releaseFrom(this.engines, id);
    });
    loadCrashRecording(context).then((recording) => (this.crashRecording = recording), () => {});
  }

  update(ride: Listener, road: Pick<Road, "at" | "toWorld">, friends: FriendBikes): void {
    for (const voices of [this.engines, this.horns, this.crashes]) {
      for (const id of voices.keys()) if (!friends.has(id)) releaseFrom(voices, id);
    }
    for (const id of this.upright) if (!friends.has(id)) this.upright.delete(id);
    const engineShare = 1 / Math.sqrt(Math.max(this.crowd, 1));
    const loudShare = 1 / Math.sqrt(Math.max(this.horns.size + this.crashes.size, 1));
    this.crowd = 0;
    if (friends.size === 0) return;

    const hear = listenFrom(ride, road);
    for (const [id, friend] of friends) {
      const { ahead, distance, pan } = hear(friend.s, friend.d);
      const spec = BIKES.get(friend.bike);
      this.playHorn(id, friend, spec, pan, distance, loudShare);
      this.playCrash(id, friend, pan, loudClosenessOf(distance));
      this.playEngine(id, friend, spec, pan, distance, engineShare, passingPitch(ahead, distance, friend.speed - ride.speed));
    }
  }

  private playEngine(id: number, friend: FriendBike, spec: BikeSpec, pan: number, distance: number, share: number, pitch: number): void {
    let engine = this.engines.get(id);
    if (distance > (engine ? RELEASE_DISTANCE : EARSHOT) || (engine && engine.spec !== spec)) return releaseFrom(this.engines, id);
    const closeness = closenessOf(distance);
    this.crowd += closeness ** 2;
    if (!engine) {
      engine = new PassingBike(this.context, this.destination, spec, this.loops.get(spec), id, pan);
      this.engines.set(id, engine);
    }
    engine.update(friend, pan, closeness, closeness * share * ENGINE_LEVEL, pitch);
  }

  private playHorn(id: number, { isHonking }: FriendBike, spec: BikeSpec, pan: number, distance: number, share: number): void {
    if (!isHonking || distance > LOUD_EARSHOT) return releaseFrom(this.horns, id);
    let horn = this.horns.get(id);
    if (!horn) this.horns.set(id, (horn = new FriendHorn(this.context, this.destination, spec, pan)));
    horn.update(pan, loudClosenessOf(distance) * share * HORN_LEVEL);
  }

  private playCrash(id: number, { isDown, speed }: FriendBike, pan: number, closeness: number): void {
    if (!isDown) {
      this.upright.add(id);
      return releaseFrom(this.crashes, id);
    }
    // Counted after each fall, so a pile-up does not clip.
    const levelOf = (crashes: number) => closeness / Math.sqrt(Math.max(crashes, 1));
    if (this.upright.delete(id) && this.crashRecording && closeness > 0) {
      const level = levelOf(this.crashes.size + 1);
      this.crashes.set(id, new FriendCrash(this.context, this.destination, this.crashRecording, pan, level));
    }
    this.crashes.get(id)?.update(speed, pan, levelOf(this.crashes.size));
  }
}
