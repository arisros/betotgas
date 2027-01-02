import { expect, test } from "vitest";
import type { Telemetry } from "../sim/ride/telemetry";
import { brakeRub, knockSamples } from "./knock-voice";
import { slideLevel, slideSamples } from "./slide-voice";
import { tyreLevels } from "./tyre-voice";

const riding: Telemetry = {
  speed: 12, engineSpeed: 0.4, engineLoad: 0, engineBraking: 0, clutch: 0, gearPedal: 0, frontBrake: 0, rearBrake: 0,
  frontSlip: 0, rearSlip: 0, frontLock: 0, rearLock: 0, gripUse: 0.3, pegScrape: 0, frontJolt: 0, rearJolt: 0, barrierScrape: 0, isDown: false,
  surface: "dry", frontBrakeHeat: 0, rearBrakeHeat: 0,
};

test("every knock starts loud, fades out and never clips", () => {
  for (const kind of ["gear", "lever", "bump", "crash"] as const) {
    const samples = knockSamples(kind, 24_000, () => 0.8);
    const loudest = (part: Float32Array) => Math.max(...part.map(Math.abs));
    expect(loudest(samples), kind).toBeCloseTo(1);
    expect(loudest(samples.slice(-samples.length / 10)), kind).toBeLessThan(0.1);
    expect(Math.abs(samples.at(-1)!), kind).toBeLessThan(0.01);
  }
});

test("the pads rub while the bike brakes, and not at a standstill or on the ground", () => {
  expect(brakeRub(riding)).toBe(0);
  expect(brakeRub({ ...riding, frontBrake: 1 })).toBeGreaterThan(0.4);
  expect(brakeRub({ ...riding, frontBrake: 1, speed: 0 })).toBe(0);
  expect(brakeRub({ ...riding, frontBrake: 1, isDown: true })).toBe(0);
});

test("a bike clatters along the barrier and on its side", () => {
  expect(slideLevel(riding)).toBe(0);
  expect(slideLevel({ ...riding, barrierScrape: 0.8 })).toBeGreaterThan(0.5);
  const sliding = slideLevel({ ...riding, isDown: true });
  expect(sliding).toBeGreaterThan(0.5);
  expect(slideLevel({ ...riding, isDown: true, surface: "verge" })).toBeLessThan(sliding);
  expect(slideLevel({ ...riding, isDown: true, speed: 0 })).toBe(0);
});

test("tyres are silent once the bike is on its side", () => {
  const down = { ...riding, isDown: true, frontSlip: 1, gripUse: 1 };
  expect(tyreLevels(down)).toMatchObject({ squeal: 0, hiss: 0, scrape: 0 });
});

test("a sliding bike rattles in separate hits, unlike the even hiss of wind", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** Loud moments compared with quiet ones, in steps of 10 ms. */
  const unevenness = (samples: Float32Array) => {
    const levels = Array.from({ length: Math.floor(samples.length / 240) }, (_, step) =>
      Math.hypot(...samples.subarray(step * 240, (step + 1) * 240))).sort((a, b) => a - b);
    return levels[Math.floor(levels.length * 0.95)]! / levels[Math.floor(levels.length * 0.25)]!;
  };
  expect(unevenness(Float32Array.from({ length: 72_000 }, () => random() * 2 - 1))).toBeLessThan(1.5);
  expect(unevenness(slideSamples(24_000, random))).toBeGreaterThan(6);
});
