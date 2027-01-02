import type { EngineSound } from "../content/catalog";

/** The engine that the frequencies below are meant for. Another size moves them all. */
const SMALL_ENGINE_CC = 150;
const BASS_HERTZ = 260;
const BASS_DECIBELS = 4;
const TREBLE_HERTZ = 1800;
const SILENCED_TREBLE_DECIBELS = -6;
/** Gives back the loudness that the bass adds, so an engine does not drown the road. */
const BODY_LEVEL = 0.72;
/** The lowest tone that a phone speaker plays well. */
const PHONE_SPEAKER_HERTZ = 300;
const OVERTONE_DRIVE = 4;
const OVERTONE_LEVEL = 0.8;
const CEILING = 0.95;
/** A curve only covers -1 to 1, so louder peaks are turned down before it and up after it. */
const CEILING_HEADROOM = 3;
const CURVE_POINTS = 1025;
/** A four stroke thumps, so it gets more of the low and middle tones and less of the thin ones. */
const FOUR_STROKE = { level: 0.55, bassDecibels: 7, overtoneLevel: 1.4, chestDecibels: 4, harshDecibels: -6 };
/** A phone speaker hears the chest of an engine here, and hears it as tinny when the harsh tones stand above it. */
const CHEST_HERTZ = 420;
const HARSH_HERTZ = 2600;
/** Four strokes play below the speed of their recording, which sounds like a heavier piston. */
const FOUR_STROKE_PITCH = 0.84;

export const playbackDepth = ({ strokes }: Pick<EngineSound, "strokes">) => (strokes === 2 ? 1 : FOUR_STROKE_PITCH);

/** How far the tone of an engine sits above that of a small one: 1 at 150 cc and about 0.6 at 1200 cc. */
export const pitchOfSize = (cubicCentimetres = SMALL_ENGINE_CC) => (SMALL_ENGINE_CC / cubicCentimetres) ** 0.25;

/** Bends one half of the wave more than the other, which adds even and odd overtones. */
export function overtoneCurve(): Float32Array<ArrayBuffer> {
  const bend = (sample: number) => Math.tanh(sample * OVERTONE_DRIVE + 0.5) - Math.tanh(0.5);
  return Float32Array.from({ length: CURVE_POINTS }, (_, index) => bend((index / (CURVE_POINTS - 1)) * 2 - 1));
}

/** Leaves quiet sound alone and rounds off peaks below full scale, so a roar growls instead of clipping. */
export function ceilingCurve(): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: CURVE_POINTS }, (_, index) => {
    const sample = ((index / (CURVE_POINTS - 1)) * 2 - 1) * CEILING_HEADROOM;
    return (Math.tanh(sample / CEILING) * CEILING) / CEILING_HEADROOM;
  });
}

/** The way in to the bass and the soft treble of an engine of this size. */
export function engineBodyInto(context: BaseAudioContext, destination: AudioNode, { cubicCentimetres, strokes, trebleDecibels = SILENCED_TREBLE_DECIBELS }: EngineSound): AudioNode {
  const deep = strokes === 2 ? null : FOUR_STROKE;
  const pitch = pitchOfSize(cubicCentimetres);
  const entrance = new GainNode(context, { gain: deep?.level ?? BODY_LEVEL });
  const bass = new BiquadFilterNode(context, { type: "lowshelf", frequency: BASS_HERTZ * pitch, gain: deep?.bassDecibels ?? BASS_DECIBELS });
  const treble = new BiquadFilterNode(context, { type: "highshelf", frequency: TREBLE_HERTZ * pitch, gain: trebleDecibels });
  const exit = new WaveShaperNode(context, { curve: ceilingCurve() });
  exit.connect(new GainNode(context, { gain: CEILING_HEADROOM })).connect(destination);
  const intoCeiling = new GainNode(context, { gain: 1 / CEILING_HEADROOM });
  intoCeiling.connect(exit);
  const shaped = entrance.connect(bass).connect(treble);
  if (deep) {
    const chest = new BiquadFilterNode(context, { type: "peaking", frequency: CHEST_HERTZ * pitch, Q: 0.9, gain: deep.chestDecibels });
    const harsh = new BiquadFilterNode(context, { type: "peaking", frequency: HARSH_HERTZ * pitch, Q: 0.8, gain: deep.harshDecibels });
    shaped.connect(chest).connect(harsh).connect(intoCeiling);
  } else shaped.connect(intoCeiling);

  // A phone speaker cannot play the deep tones, but the ear fills them in when it hears their overtones.
  const deepTones = new BiquadFilterNode(context, { type: "lowpass", frequency: BASS_HERTZ * pitch * 0.7 });
  const overtones = new WaveShaperNode(context, { curve: overtoneCurve() });
  const audibleOnPhones = new BiquadFilterNode(context, { type: "highpass", frequency: PHONE_SPEAKER_HERTZ });
  const overtoneLevel = new GainNode(context, { gain: deep?.overtoneLevel ?? OVERTONE_LEVEL });
  entrance.connect(deepTones).connect(overtones).connect(audibleOnPhones).connect(overtoneLevel).connect(intoCeiling);
  return entrance;
}
