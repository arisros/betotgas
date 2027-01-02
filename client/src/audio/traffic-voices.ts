import { BIKES } from "../content/catalog";
import type { Road } from "../sim/road/road";
import type { Vehicle, VehicleKind } from "../sim/traffic/fleet";
import { FriendLoops } from "./friend-loop";
import { listenFrom, passingPitch, type Heard, type Listener } from "./friend-voices";
import { output } from "./sound";
import { loadTrafficRecording, type TrafficLoop } from "./traffic-recording";

/** Each voice costs four audio nodes, and more than this cannot be told apart. */
export const MOST_VOICES = 6;
/** A vehicle that is already heard keeps its voice until another is this much louder. */
const HOLD = 1.3;
const RELEASE_SECONDS = 0.6;
/** Share of the driving pitch while it stands with a running engine. */
const IDLE_PITCH = 0.6;

interface KindSound {
  source: { loop: TrafficLoop } | { bike: string; rpm: number };
  level: number;
  /** Metres at which it is half as loud. */
  halfLevelAt: number;
  /** Metres at which it can no longer be heard. */
  earshot: number;
  pitch: number;
}

const TRUCK: KindSound = { source: { loop: "truck" }, level: 1.4, halfLevelAt: 24, earshot: 150, pitch: 1 };

export const KIND_SOUNDS: Record<VehicleKind, KindSound> = {
  truck: TRUCK,
  boxTruck: { ...TRUCK, pitch: 1.07 },
  chickenTruck: { ...TRUCK, pitch: 0.94 },
  pigPickup: { source: { loop: "pickup" }, level: 1.2, halfLevelAt: 18, earshot: 120, pitch: 1 },
  tofuPickup: { source: { loop: "pickup" }, level: 1.1, halfLevelAt: 17, earshot: 115, pitch: 1.05 },
  angkot: { source: { loop: "angkot" }, level: 1.15, halfLevelAt: 17, earshot: 115, pitch: 1 },
  bus: { source: { loop: "bus" }, level: 1.35, halfLevelAt: 26, earshot: 160, pitch: 1.1 },
  suv: { source: { loop: "pickup" }, level: 1.3, halfLevelAt: 22, earshot: 140, pitch: 1.3 },
  motorbike: { source: { bike: "ayam-jago", rpm: 5200 }, level: 0.75, halfLevelAt: 14, earshot: 90, pitch: 1 },
  scooter: { source: { bike: "matic", rpm: 5000 }, level: 0.65, halfLevelAt: 13, earshot: 85, pitch: 1 },
};

/** How loud a kind of vehicle is from so many metres away. */
export function vehicleLoudness(kind: VehicleKind, distance: number): number {
  const { level, halfLevelAt, earshot } = KIND_SOUNDS[kind];
  return level * Math.max(1 - (distance / earshot) ** 2, 0) / (1 + (distance / halfLevelAt) ** 2);
}

/** Engine pitch at a speed, a little different for each vehicle. */
export const enginePitch = ({ speed, cruise, look }: Pick<Vehicle, "speed" | "cruise" | "look">) =>
  (IDLE_PITCH + (1 - IDLE_PITCH) * Math.min(speed / cruise, 1.25)) * (0.94 + look * 0.12);

export interface HeardVehicle extends Heard {
  vehicle: Vehicle;
  loudness: number;
}

/** The loudest vehicles for the rider. `places` holds where each one is along the road. */
export function audibleVehicles(
  vehicles: readonly Vehicle[], places: readonly number[], ride: Listener,
  road: Pick<Road, "at" | "toWorld" | "progress">, isPlaying: (vehicle: Vehicle) => boolean,
): HeardVehicle[] {
  const hear = listenFrom(ride, road);
  const riderPlace = road.progress(ride.s);
  const heard: HeardVehicle[] = [];
  vehicles.forEach((vehicle, index) => {
    const place = places[index]!;
    // Skips the sums for most of the fleet. A bend only brings a vehicle nearer than its distance along the road.
    if (!vehicle.isOnRoad || Math.abs(place - riderPlace) > 3 * KIND_SOUNDS[vehicle.kind].earshot) return;
    const from = hear(place, vehicle.d);
    const loudness = vehicleLoudness(vehicle.kind, from.distance);
    if (loudness > 0) heard.push({ ...from, vehicle, loudness });
  });
  const rank = ({ vehicle, loudness }: HeardVehicle) => loudness * (isPlaying(vehicle) ? HOLD : 1);
  return heard.sort((a, b) => rank(b) - rank(a)).slice(0, MOST_VOICES);
}

class VehicleVoice {
  private readonly source: AudioBufferSourceNode;
  private readonly muffler: BiquadFilterNode;
  private readonly volume: GainNode;
  private readonly panner: StereoPannerNode;

  constructor(private readonly context: BaseAudioContext, destination: AudioNode, readonly buffer: AudioBuffer, private readonly basePitch: number, pan: number) {
    this.source = new AudioBufferSourceNode(context, { buffer, loop: true });
    // Two trucks that start together would otherwise sound like one.
    this.source.start(0, Math.random() * buffer.duration);
    this.muffler = new BiquadFilterNode(context, { type: "lowpass", frequency: 700 });
    this.volume = new GainNode(context, { gain: 0 });
    this.panner = new StereoPannerNode(context, { pan });
    this.source.connect(this.muffler).connect(this.volume).connect(this.panner).connect(destination);
  }

  update({ vehicle, pan, distance, loudness }: HeardVehicle, share: number, doppler: number): void {
    const now = this.context.currentTime;
    this.source.playbackRate.setTargetAtTime(this.basePitch * enginePitch(vehicle) * doppler, now, 0.08);
    this.muffler.frequency.setTargetAtTime(700 + 6300 / (1 + (distance / 18) ** 2), now, 0.08);
    this.volume.gain.setTargetAtTime(loudness * share, now, 0.08);
    this.panner.pan.setTargetAtTime(pan, now, 0.05);
  }

  release(): void {
    this.volume.gain.setTargetAtTime(0, this.context.currentTime, RELEASE_SECONDS / 8);
    this.source.onended = () => this.panner.disconnect();
    this.source.stop(this.context.currentTime + RELEASE_SECONDS);
  }
}

/** The engines of the traffic, each from where the vehicle is. */
export class TrafficVoices {
  private readonly voices = new Map<Vehicle, VehicleVoice>();
  private bikeLoops: FriendLoops | null = null;
  private recording: Record<TrafficLoop, AudioBuffer> | null = null;

  update(vehicles: readonly Vehicle[], places: readonly number[], ride: Listener, road: Pick<Road, "at" | "toWorld" | "progress">): void {
    if (!output) return;
    const { context, groups } = output;
    const bikeLoops = (this.bikeLoops ??= this.load(context));
    const heard = audibleVehicles(vehicles, places, ride, road, (vehicle) => this.voices.has(vehicle));
    const stillHeard = new Set(heard.map(({ vehicle }) => vehicle));
    for (const vehicle of this.voices.keys()) if (!stillHeard.has(vehicle)) this.release(vehicle);

    const loudest = heard[0]?.loudness ?? 0;
    const crowd = heard.reduce((sum, { loudness }) => sum + (loudness / loudest) ** 2, 0);
    for (const sound of heard) {
      const { vehicle, ahead, distance, pan } = sound;
      const { source, pitch } = KIND_SOUNDS[vehicle.kind];
      const bikeLoop = "bike" in source ? bikeLoops.get(BIKES.get(source.bike)) : null;
      const buffer = "loop" in source ? this.recording?.[source.loop] : bikeLoop?.buffer;
      if (!buffer) continue;
      let voice = this.voices.get(vehicle);
      // A bike moves on to its recording once that has loaded.
      if (voice && voice.buffer !== buffer) {
        this.release(vehicle);
        voice = undefined;
      }
      if (!voice) {
        const basePitch = "rpm" in source ? (source.rpm / bikeLoop!.rpm) * pitch : pitch;
        voice = new VehicleVoice(context, groups.others, buffer, basePitch, pan);
        this.voices.set(vehicle, voice);
      }
      voice.update(sound, 1 / Math.sqrt(crowd), passingPitch(ahead, distance, vehicle.direction * vehicle.speed - ride.speed));
    }
  }

  silence(): void {
    for (const vehicle of this.voices.keys()) this.release(vehicle);
  }

  private load(context: BaseAudioContext): FriendLoops {
    loadTrafficRecording(context).then(
      (recording) => (this.recording = recording),
      (error: unknown) => console.warn("Cars and trucks stay silent", error),
    );
    return new FriendLoops(context, () => {});
  }

  private release(vehicle: Vehicle): void {
    this.voices.get(vehicle)?.release();
    this.voices.delete(vehicle);
  }
}
