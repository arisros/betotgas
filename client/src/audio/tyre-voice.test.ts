import { expect, test } from "vitest";
import type { Telemetry } from "../sim/ride/telemetry";
import { squealSamples, tyreLevels } from "./tyre-voice";

const cruising: Telemetry = {
  speed: 15, engineSpeed: 0.4, engineLoad: 0.3, engineBraking: 0, clutch: 0, gearPedal: 0, frontBrake: 0, rearBrake: 0,
  frontSlip: 0, rearSlip: 0, frontLock: 0, rearLock: 0, gripUse: 0.4, pegScrape: 0, frontJolt: 0, rearJolt: 0, barrierScrape: 0, isDown: false,
  surface: "dry", frontBrakeHeat: 0, rearBrakeHeat: 0,
};
const levels = (change: Partial<Telemetry>) => tyreLevels({ ...cruising, ...change });

test("tyres are silent in an easy bend and while the bike stands still", () => {
  expect(levels({})).toMatchObject({ squeal: 0, hiss: 0, scrape: 0 });
  expect(levels({ speed: 0, gripUse: 1, frontSlip: 1, pegScrape: 1 })).toMatchObject({ squeal: 0, hiss: 0, scrape: 0 });
});

test("the squeal warns before the slide and grows with it", () => {
  const warning = levels({ gripUse: 0.95 });
  const sliding = levels({ gripUse: 1, frontSlip: 0.5 });
  const nearlyDown = levels({ gripUse: 1, frontSlip: 0.95 });
  expect(warning.squeal).toBeGreaterThan(0.05);
  expect(sliding.squeal).toBeGreaterThan(warning.squeal * 2);
  expect(nearlyDown.squeal).toBeGreaterThan(sliding.squeal);
  expect(nearlyDown.pitch).toBeLessThan(warning.pitch);
});

test("a wet road hisses and only a dry one squeals", () => {
  const wet = levels({ rearSlip: 0.6, gripUse: 1, surface: "wet" });
  const dry = levels({ rearSlip: 0.6, gripUse: 1 });
  expect(wet.squeal).toBe(0);
  expect(wet.hiss).toBeGreaterThan(dry.hiss);
});

test("gravel crunches under a tyre that grips, and never squeals", () => {
  const rolling = levels({ surface: "gravel" });
  expect(rolling.hiss).toBeGreaterThan(0.2);
  expect(levels({ surface: "gravel", rearSlip: 0.8, gripUse: 1 })).toMatchObject({ squeal: 0 });
  expect(levels({ surface: "gravel", speed: 0 }).hiss).toBe(0);
});

test("the squeal loops without a click", () => {
  const samples = squealSamples(24_000);
  const steps = Array.from(samples, (sample, index) => Math.abs(sample - samples.at(index - 1)!));
  expect(steps[0]).toBeLessThanOrEqual(Math.max(...steps.slice(1)));
  expect(Math.max(...samples)).toBeLessThanOrEqual(1);
});
