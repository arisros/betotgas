import { expect, test } from "vitest";
import { BIKES, type EngineSound } from "../content/catalog";
import { engineLoop, firingRate } from "./engine-loop";
import { loadRecording } from "./engine-recording";
import { layerGains } from "./engine-voice";

const SAMPLE_RATE = 24_000;
const { sound } = BIKES.get("matic");
const twoStroke: EngineSound = { ...sound, strokes: 2 };
const levelOf = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);
/** How fast the wave moves compared with its size, which rises with the share of high tones. */
const brightnessOf = (samples: Float32Array) =>
  levelOf(samples.map((sample, index) => sample - samples.at(index - 1)!)) / levelOf(samples);

function strengthAt(samples: Float32Array, hertz: number): number {
  let real = 0;
  let imaginary = 0;
  samples.forEach((sample, index) => {
    const angle = (2 * Math.PI * hertz * index) / SAMPLE_RATE;
    real += sample * Math.cos(angle);
    imaginary += sample * Math.sin(angle);
  });
  return Math.hypot(real, imaginary) / samples.length;
}

test.each([["four", sound], ["two", twoStroke]])("every loop of a %s stroke is loud enough, never clips and repeats without a click", (_strokes, sound) => {
  for (const rpm of [sound.idleRpm, 4500, sound.limiterRpm]) {
    for (const isPulling of [true, false]) {
      const loop = engineLoop(sound, rpm, isPulling, SAMPLE_RATE);
      expect(levelOf(loop)).toBeGreaterThan(0.08);
      expect(Math.max(...loop.map(Math.abs))).toBeLessThan(0.8);
      const jumps = loop.map((sample, index) => Math.abs(sample - loop.at(index - 1)!));
      expect(jumps[0]!).toBeLessThanOrEqual(Math.max(...jumps.slice(1)));
    }
  }
});

test("the engine is heard at its firing rate", () => {
  const rpm = 6000;
  const loop = engineLoop(sound, rpm, true, SAMPLE_RATE);
  const rate = firingRate(rpm, sound);
  expect(rate).toBe(50);
  const harmonics = (base: number) => [4, 5, 6, 7, 8].reduce((sum, multiple) => sum + strengthAt(loop, base * multiple), 0);
  expect(harmonics(rate)).toBeGreaterThan(harmonics(rate * 1.07) * 4);
});

test("a two stroke fires on every turn", () => {
  expect(firingRate(6000, twoStroke)).toBe(100);
  const loop = engineLoop(twoStroke, 6000, true, SAMPLE_RATE);
  const harmonics = (base: number) => [2, 3, 4, 5].reduce((sum, multiple) => sum + strengthAt(loop, base * multiple), 0);
  expect(harmonics(100)).toBeGreaterThan(harmonics(107) * 4);
});

test("the uneven firings of a V-twin are heard at half the firing rate", () => {
  const { sound: vTwin } = BIKES.get("chopper");
  const halfRate = firingRate(3000, vTwin) / 2;
  const limp = (twin: EngineSound) => [3, 5, 7].reduce((sum, multiple) => sum + strengthAt(engineLoop(twin, 3000, true, SAMPLE_RATE), halfRate * multiple), 0);
  expect(limp(vTwin)).toBeGreaterThan(limp({ ...vTwin, secondFiringDegrees: 360 }) * 4);
});

test("a two stroke keeps its own sound instead of the four stroke recording", async () => {
  expect(await loadRecording({} as BaseAudioContext, twoStroke)).toBeNull();
});

test("pulling is louder and brighter than a closed throttle", () => {
  const pulling = engineLoop(sound, 5000, true, SAMPLE_RATE);
  const coasting = engineLoop(sound, 5000, false, SAMPLE_RATE);
  expect(levelOf(pulling)).toBeGreaterThan(levelOf(coasting) * 1.2);
  expect(brightnessOf(pulling)).toBeGreaterThan(brightnessOf(coasting) * 1.1);
});

test("one loop hands over to the next at an even loudness", () => {
  for (let engineSpeed = 0; engineSpeed <= 1; engineSpeed += 0.05) {
    const power = layerGains(engineSpeed).reduce((sum, gain) => sum + gain ** 2, 0);
    expect(power).toBeCloseTo(1, 5);
  }
});
