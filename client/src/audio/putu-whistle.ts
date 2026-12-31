import { panOf } from "./friend-voices";
import { output } from "./sound";

/** Characteristic high bamboo-kettle steam whistle of an Indonesian kue putu cart. */
const BASE_HERTZ = 1660;
const OVERTONE_HERTZ = 3320;
const VIBRATO_HERTZ = 6.2;
const VIBRATO_DEPTH = 24;
const STEAM_BAND_HERTZ = 2700;
const LEVEL = 0.12;
const STEAM_SHARE = 0.24;
/** Metres at which the whistle is half as loud. */
const HALF_LEVEL_AT = 28;
/** Steam pulse cycle: steady whistle followed by a brief kettle breath. */
const CYCLE_SECONDS = 3.1;
const BREATH_START = 2.45;
const GLIDE_SECONDS = 0.05;

/** Synthesized stereo steam-whistle voice for the crossing kue putu pushcart. */
export class PutuWhistle {
  private voice: {
    context: AudioContext;
    panner: StereoPannerNode;
    master: GainNode;
    tone: OscillatorNode;
    overtone: OscillatorNode;
    vibrato: OscillatorNode;
    steamGain: GainNode;
  } | null = null;
  private cycleSeconds = 0;

  /** `ahead` and `side` are metres from the rider to the cart. */
  update(isWhistling: boolean, ahead: number, side: number, dt = 1 / 60): void {
    if (!this.voice) {
      if (!isWhistling || !output) return;
      this.voice = createVoice(output.context, output.groups.others);
    }
    const { context, panner, master, tone, overtone, steamGain } = this.voice;
    const now = context.currentTime;
    if (!isWhistling) {
      master.gain.setTargetAtTime(0, now, GLIDE_SECONDS);
      return;
    }
    this.cycleSeconds = (this.cycleSeconds + dt) % CYCLE_SECONDS;
    const inBreath = this.cycleSeconds > BREATH_START;
    const breathPhase = inBreath ? (this.cycleSeconds - BREATH_START) / (CYCLE_SECONDS - BREATH_START) : 0;
    const pulse = inBreath ? 0.18 + 0.82 * Math.abs(Math.cos(breathPhase * Math.PI)) : 1;
    const pitchDrift = inBreath ? -38 * Math.sin(breathPhase * Math.PI) : 14 * Math.sin(this.cycleSeconds * 2.1);

    const distance = Math.hypot(ahead, side);
    const attenuation = 1 / (1 + (distance / HALF_LEVEL_AT) ** 2);
    const targetLevel = LEVEL * attenuation * pulse;

    panner.pan.setTargetAtTime(panOf(ahead, side), now, 0.05);
    tone.frequency.setTargetAtTime(BASE_HERTZ + pitchDrift, now, 0.04);
    overtone.frequency.setTargetAtTime(OVERTONE_HERTZ + pitchDrift * 2, now, 0.04);
    master.gain.setTargetAtTime(targetLevel, now, GLIDE_SECONDS);
    steamGain.gain.setTargetAtTime(STEAM_SHARE * (inBreath ? 1.25 : 0.9), now, 0.05);
  }

  /** Plays a short pitch-drop cut-off and kettle clatter when the cart is knocked over. */
  playCrash(ahead: number, side: number): void {
    if (!output) return;
    const { context, groups } = output;
    const now = context.currentTime;
    if (this.voice) {
      this.voice.tone.frequency.setTargetAtTime(BASE_HERTZ * 0.55, now, 0.05);
      this.voice.master.gain.setTargetAtTime(0, now, 0.04);
    }

    const panner = new StereoPannerNode(context, { pan: panOf(ahead, side) });
    panner.connect(groups.others);

    // Metallic dandang / kettle clatter
    const clatterGain = new GainNode(context, { gain: 0.22 });
    clatterGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    clatterGain.connect(panner);
    for (const freq of [430, 715, 1180]) {
      const osc = new OscillatorNode(context, { type: "triangle", frequency: freq });
      osc.frequency.exponentialRampToValueAtTime(freq * 0.78, now + 0.35);
      osc.connect(clatterGain);
      osc.start(now);
      osc.stop(now + 0.45);
    }

    // Brief dying steam burst
    const steamBuf = context.createBuffer(1, Math.floor(context.sampleRate * 0.35), context.sampleRate);
    const samples = steamBuf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const hiss = new AudioBufferSourceNode(context, { buffer: steamBuf });
    const filter = new BiquadFilterNode(context, { type: "bandpass", frequency: 1900, Q: 1.6 });
    const hissGain = new GainNode(context, { gain: 0.16 });
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    hiss.connect(filter);
    filter.connect(hissGain);
    hissGain.connect(panner);
    hiss.start(now);
    hiss.stop(now + 0.35);
  }
}

function createVoice(context: AudioContext, destination: AudioNode) {
  const panner = new StereoPannerNode(context);
  panner.connect(destination);

  const master = new GainNode(context, { gain: 0 });
  master.connect(panner);

  const tone = new OscillatorNode(context, { type: "sine", frequency: BASE_HERTZ });
  const toneGain = new GainNode(context, { gain: 0.72 });
  tone.connect(toneGain);
  toneGain.connect(master);

  const overtone = new OscillatorNode(context, { type: "triangle", frequency: OVERTONE_HERTZ });
  const overtoneGain = new GainNode(context, { gain: 0.16 });
  overtone.connect(overtoneGain);
  overtoneGain.connect(master);

  const vibrato = new OscillatorNode(context, { type: "sine", frequency: VIBRATO_HERTZ });
  const vibratoGain = new GainNode(context, { gain: VIBRATO_DEPTH });
  vibrato.connect(vibratoGain);
  vibratoGain.connect(tone.frequency);

  // Looping filtered white noise for the kettle steam hiss
  const noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = new AudioBufferSourceNode(context, { buffer: noiseBuffer, loop: true });
  const band = new BiquadFilterNode(context, { type: "bandpass", frequency: STEAM_BAND_HERTZ, Q: 2.4 });
  const steamGain = new GainNode(context, { gain: STEAM_SHARE });
  noise.connect(band);
  band.connect(steamGain);
  steamGain.connect(master);

  tone.start();
  overtone.start();
  vibrato.start();
  noise.start();
  return { context, panner, master, tone, overtone, vibrato, steamGain };
}
