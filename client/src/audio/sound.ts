import type { BikeSpec, EngineSound } from "../content/catalog";
import type { Telemetry } from "../sim/ride/telemetry";
import { loadCrashRecording } from "./crash-recording";
import { loadRecording } from "./engine-recording";
import { EngineVoice } from "./engine-voice";
import { PEDALLING_SAMPLE, PedalVoice } from "./pedal-voice";
import { HORN_LEVEL, HornVoice } from "./horn-voice";
import { KnockVoice } from "./knock-voice";
import { MenuMusic } from "./menu-music";
import { DRIVING_SAMPLE, MotorVoice } from "./motor-voice";
import { SlideVoice } from "./slide-voice";
import { TyreVoice } from "./tyre-voice";

export interface SoundState {
  telemetry: Telemetry;
  isHonking: boolean;
  isRiding: boolean;
  /** Off while the bike stands by itself. */
  isEngineOn: boolean;
}

/** What a rider can turn up or down on its own: their engine, their tyres and brakes, the weather and animals, everybody else, and the menu. */
export const SOUND_GROUPS = ["engine", "road", "nature", "others", "music"] as const;
export type SoundGroup = (typeof SOUND_GROUPS)[number];

const MASTER_LEVEL = 0.8;
/** How loud the game stays while a friend talks. */
const UNDER_VOICES = 0.4;
const DUCK_SECONDS = 0.12;
const SAMPLE_SECONDS = 1.2;
/** A tyre that slides at speed, because a parked bike has nothing to hear. */
const SLIDING = { speed: 14, gripUse: 1, rearSlip: 0.5, surface: "dry", isDown: false } as const satisfies Partial<Telemetry>;

/** Loudness grows with the square, so half a slider sounds like half. */
export const gainOf = (volume: number) => volume ** 2;

interface Output {
  context: AudioContext;
  /** Each leads to the master volume. */
  groups: Record<SoundGroup, GainNode>;
  /** Whether a slider was just moved and its sound plays, even with the ride paused. */
  isSampling(group: SoundGroup): boolean;
}

/** Other sounds connect to one of its groups, so volume, mute, suspend and resume reach them too. Null until the first ride starts. */
export let output: Output | null = null;

interface Voices extends Output {
  master: GainNode;
  /** After the master volume, so it needs no volume of its own. */
  ducking: GainNode;
  tyres: TyreVoice;
  knocks: KnockVoice;
  slide: SlideVoice;
  menuMusic: MenuMusic;
}

/** Every sound is synthesized, except the menu music, the crickets, cars and trucks, and an exhaust and a crash once their recordings have loaded. */
export class Sound {
  private voices: Voices | null = null;
  private engine: EngineVoice | PedalVoice | MotorVoice | null = null;
  private horn: HornVoice | null = null;
  private engineSound: EngineSound | null = null;
  private isMuted = false;
  private isDucked = false;
  private masterVolume = 1;
  private readonly volumes: Record<SoundGroup, number> = { engine: 1, road: 1, nature: 1, others: 1, music: 1 };
  private sample: { group: SoundGroup; until: number } | null = null;

  /** Browsers only allow audio after a tap. */
  private open(): Voices {
    if (!this.voices) {
      ignoreSilentSwitch();
      this.voices = createVoices((group) => this.isSampling(group));
      this.applyVolumes();
      this.applyDucking();
    }
    return this.voices;
  }

  /** Call it in a tap. */
  playMenuMusic(): void {
    this.open().menuMusic.play();
    this.resume();
  }

  stopMenuMusic(): void {
    this.voices?.menuMusic.stop();
  }

  /** Call it in a tap. */
  start({ sound: engineSound, horn }: Pick<BikeSpec, "sound" | "horn">): void {
    const voices = this.open();
    if (output !== voices) {
      output = voices;
      void this.addCrashRecording(voices);
    }
    if (engineSound !== this.engineSound) {
      this.engine?.stop();
      const { context, groups } = voices;
      this.engine = createEngine(context, groups.engine, engineSound);
      this.horn?.stop();
      this.horn = new HornVoice(context, groups.others, horn);
      this.engineSound = engineSound;
      if (this.engine instanceof EngineVoice) void this.addRecording(this.engine, context, engineSound);
    }
    this.resume();
  }

  private async addCrashRecording({ context, knocks, slide }: Voices): Promise<void> {
    try {
      const recording = await loadCrashRecording(context);
      knocks.replaceCrashes(recording.impacts);
      slide.replaceLoop(recording.slide);
    } catch (error) {
      console.warn("Falling on with the synthesized crash", error);
    }
  }

  private async addRecording(engine: EngineVoice, context: AudioContext, engineSound: EngineSound): Promise<void> {
    const loops = await loadRecording(context, engineSound).catch((error: unknown) => {
      console.warn("Riding on with the synthesized engine", error);
      return null;
    });
    if (loops && engine === this.engine) engine.replaceLoops(loops);
  }

  suspend(): void {
    void this.voices?.context.suspend();
  }

  resume(): void {
    if (this.voices?.context.state !== "running") this.voices?.context.resume().catch(() => {});
  }

  update({ telemetry, isHonking, isRiding, isEngineOn }: SoundState): void {
    if (!this.voices) return;
    const { tyres, knocks, slide } = this.voices;
    const isSliding = !isRiding && this.isSampling("road");
    const isSamplingEngine = !isRiding && this.isSampling("engine");
    const isPedalled = this.engine instanceof PedalVoice;
    const sample = isPedalled ? PEDALLING_SAMPLE : this.engine instanceof MotorVoice ? DRIVING_SAMPLE : {};
    this.engine?.update(isSamplingEngine ? { ...telemetry, ...sample } : telemetry, (isRiding && isEngineOn) || isSamplingEngine);
    tyres.update(isSliding ? { ...telemetry, ...SLIDING } : telemetry, isRiding || isSliding);
    knocks.update(telemetry, isRiding, !isPedalled);
    slide.update(telemetry, isRiding);
    this.horn?.update(isHonking || this.isSampling("others") ? HORN_LEVEL : 0);
  }

  setMuted(isMuted: boolean): void {
    this.isMuted = isMuted;
    this.applyVolumes();
  }

  /** From 0 to 1, for one group or for everything. */
  setVolume(group: SoundGroup | "all", volume: number): void {
    if (group === "all") this.masterVolume = volume;
    else this.volumes[group] = volume;
    this.applyVolumes();
  }

  /** Makes room for the voices of friends, which do not pass through here. */
  setDucked(isDucked: boolean): void {
    this.isDucked = isDucked;
    this.applyDucking();
  }

  /** Lets the rider hear a group for a moment, after `start`. */
  playSample(group: SoundGroup): void {
    if (this.voices) this.sample = { group, until: this.voices.context.currentTime + SAMPLE_SECONDS };
  }

  private isSampling(group: SoundGroup): boolean {
    return this.sample?.group === group && this.voices!.context.currentTime < this.sample.until;
  }

  private applyDucking(): void {
    if (!this.voices) return;
    const { ducking, context } = this.voices;
    ducking.gain.setTargetAtTime(this.isDucked ? UNDER_VOICES : 1, context.currentTime, DUCK_SECONDS);
  }

  private applyVolumes(): void {
    if (!this.voices) return;
    const { master, groups } = this.voices;
    master.gain.value = this.isMuted ? 0 : MASTER_LEVEL * gainOf(this.masterVolume);
    for (const group of SOUND_GROUPS) groups[group].gain.value = gainOf(this.volumes[group]);
  }
}

function createEngine(context: AudioContext, destination: AudioNode, sound: EngineSound): EngineVoice | PedalVoice | MotorVoice {
  if (sound.isElectric) return new MotorVoice(context, destination);
  return sound.isPedalled ? new PedalVoice(context, destination) : new EngineVoice(context, destination, sound);
}

/** An iPhone on silent mutes web audio unless the page says it plays media. */
function ignoreSilentSwitch(): void {
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
  if (audioSession) audioSession.type = "playback";
}

function createVoices(isSampling: Output["isSampling"]): Voices {
  const context = new AudioContext();
  const master = new GainNode(context);
  const ducking = new GainNode(context);
  master.connect(ducking).connect(context.destination);
  const createGroup = () => {
    const group = new GainNode(context);
    group.connect(master);
    return group;
  };
  const groups = { engine: createGroup(), road: createGroup(), nature: createGroup(), others: createGroup(), music: createGroup() };

  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  const noise = new AudioBufferSourceNode(context, { buffer, loop: true });
  const tyres = new TyreVoice(context, groups.road, noise);
  const knocks = new KnockVoice(context, groups.road, noise);
  const slide = new SlideVoice(context, groups.road);
  noise.start();
  const menuMusic = new MenuMusic(context, groups.music);
  return { context, master, ducking, groups, isSampling, tyres, knocks, slide, menuMusic };
}
