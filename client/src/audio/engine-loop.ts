import type { EngineSound } from "../content/catalog";

const TURNS_PER_LOOP = 48;
const LOAD_LEVEL = 0.2;
const COAST_LEVEL = 0.13;

function seededNoise(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
}

/** Hertz at which the engine fires: on every turn as a two stroke, and on every other one as a four stroke. */
export const firingRate = (rpm: number, { cylinders, strokes = 4 }: Pick<EngineSound, "cylinders" | "strokes">) => (rpm / (30 * strokes)) * cylinders;

/** How hard one firing hits while the throttle is shut. */
function coastingStrength(noise: () => number, strokes: EngineSound["strokes"]): number {
  // Burnt gas stays behind in a two stroke, so it often misses a turn and then fires hard, which is heard as ring-ding.
  if (strokes === 2) return noise() > 0 ? 0.12 : 0.85 + noise() * 0.15;
  // An engine that is held back by its own compression burns unevenly, which is heard as burble.
  return 0.55 + noise() * 0.4;
}

/**
 * One loop of an engine held at a steady speed. Each firing rings the exhaust, and whatever still rings at the end of
 * the loop is added to its start, so it repeats without a click.
 */
export function engineLoop(sound: EngineSound, rpm: number, isPulling: boolean, sampleRate: number): Float32Array<ArrayBuffer> {
  const interval = sampleRate / firingRate(rpm, sound);
  const firings = (TURNS_PER_LOOP * 2 * sound.cylinders) / (sound.strokes ?? 4);
  const secondFiringShift = (sound.secondFiringDegrees ?? 360) / 360 - 1;
  const loop = new Float32Array(Math.round(interval * firings));
  const noise = seededNoise(Math.round(rpm) * 2 + Number(isPulling) + 1);
  const record = (seconds: number, sampleAt: (time: number) => number) =>
    Float32Array.from({ length: Math.min(Math.round(seconds * sampleRate), loop.length) }, (_, index) => sampleAt(index / sampleRate));
  const add = (start: number, samples: Float32Array, strength: number) => {
    for (let index = 0, position = Math.round(start) % loop.length; index < samples.length; index++) {
      loop[position]! += samples[index]! * strength;
      if (++position === loop.length) position = 0;
    }
  };

  const decayStretch = isPulling ? 1 : 1.5;
  const pitch = isPulling ? 1 : 0.82;
  const exhaust = sound.exhaust.map(({ hertz, decaySeconds, gain }) => {
    const decay = decaySeconds * decayStretch;
    return record(decay * 7, (time) => Math.sin(2 * Math.PI * hertz * pitch * time) * Math.exp(-time / decay) * gain);
  });
  const valves = record(0.008, (time) => Math.sin(2 * Math.PI * 3100 * time) * Math.exp(-time / 0.0012) * sound.valves);

  for (let firing = 0; firing < firings; firing++) {
    const start = (firing + (firing % 2) * secondFiringShift) * interval;
    const strength = isPulling ? 1 + noise() * 0.08 : coastingStrength(noise, sound.strokes);
    for (const tone of exhaust) add(start, tone, strength);
    add(start, record(0.03, (time) => noise() * Math.exp(-time / 0.004) * sound.crackle), strength);
    if (isPulling) add(start + interval * 0.5, record(0.02, (time) => noise() * Math.sin((time / 0.02) * Math.PI) * sound.intake), 1);
    add(start + interval * 0.25, valves, 1);
  }

  const mean = loop.reduce((sum, sample) => sum + sample, 0) / loop.length;
  const power = Math.sqrt(loop.reduce((sum, sample) => sum + (sample - mean) ** 2, 0) / loop.length);
  const level = (isPulling ? LOAD_LEVEL : COAST_LEVEL) / power;
  return loop.map((sample) => Math.tanh((sample - mean) * level * 1.6) / 1.6);
}
