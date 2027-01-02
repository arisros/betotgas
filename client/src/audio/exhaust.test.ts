import { expect, test } from "vitest";
import { BIKES } from "../content/catalog";
import {
  COMMUTER_SINGLE, INLINE_FOUR, SCOOTER_TWO_STROKE, SINGLE_CYLINDER, SPORT_SINGLE, SPORT_TWO_STROKE, TRAIL_SINGLE, V_TWIN, cutLoop,
} from "./engine-recording";
import { PopTrigger, popSamples } from "./exhaust-pops";

const { sound } = BIKES.get("matic");
const RECORDINGS = [
  { name: "four stroke", strokes: 4, spans: [...SINGLE_CYLINDER.pulling, ...SINGLE_CYLINDER.coasting] },
  { name: "two stroke", strokes: 2, spans: [...SCOOTER_TWO_STROKE.pulling, ...SCOOTER_TWO_STROKE.coasting] },
  { name: "sport two stroke", strokes: 2, spans: [...SPORT_TWO_STROKE.pulling, ...SPORT_TWO_STROKE.coasting] },
  { name: "sport single", strokes: 4, spans: [...SPORT_SINGLE.pulling, ...SPORT_SINGLE.coasting] },
  { name: "commuter single", strokes: 4, spans: [...COMMUTER_SINGLE.pulling, ...COMMUTER_SINGLE.coasting] },
  { name: "trail single", strokes: 4, spans: [...TRAIL_SINGLE.pulling, ...TRAIL_SINGLE.coasting] },
  { name: "inline four", strokes: 4, spans: [...INLINE_FOUR.pulling, ...INLINE_FOUR.coasting] },
  { name: "V-twin", strokes: 4, spans: [...V_TWIN.pulling, ...V_TWIN.coasting] },
];

test.each(RECORDINGS)("recorded $name loops hold whole samples and whole firings, so they repeat without a click", ({ strokes, spans }) => {
  for (const sampleRate of [44_100, 48_000]) {
    const samples = new Float32Array(25 * sampleRate);
    for (const span of spans) {
      const exactLength = span.seconds * sampleRate;
      expect(Math.abs(exactLength - Math.round(exactLength))).toBeLessThan(1e-6);
      expect(cutLoop(samples, sampleRate, span)).toHaveLength(Math.round(exactLength));
      const firings = (span.rpm / (30 * strokes)) * span.seconds;
      expect(Math.abs(firings - Math.round(firings))).toBeLessThan(0.01);
    }
  }
});

test.each(RECORDINGS)("recorded $name loops never overlap in the file", ({ spans }) => {
  spans.slice(1).forEach((span, index) => {
    const previous = spans[index]!;
    expect(span.start - 0.1).toBeGreaterThanOrEqual(previous.start + previous.seconds + 0.1 - 1e-9);
  });
});

test("closing the throttle at high engine speed pops once", () => {
  const trigger = new PopTrigger(() => 0.5);
  expect(trigger.update({ engineSpeed: 0.8, engineLoad: 1 }, 10)).toEqual([]);
  const pops = trigger.update({ engineSpeed: 0.8, engineLoad: 0 }, 10.1);
  expect(pops.length).toBeGreaterThanOrEqual(2);
  expect(pops.every(({ delaySeconds, strength }) => delaySeconds > 0 && strength > 0 && strength <= 1)).toBe(true);
  expect(trigger.update({ engineSpeed: 0.8, engineLoad: 0 }, 10.2)).toEqual([]);
});

test("a low engine speed, a slow hand or a second blip does not pop", () => {
  const popsAfter = (engineSpeed: number, seconds: number) => {
    const trigger = new PopTrigger(() => 0.5);
    trigger.update({ engineSpeed, engineLoad: 1 }, 10);
    return trigger.update({ engineSpeed, engineLoad: 0 }, 10 + seconds).length;
  };
  expect(popsAfter(0.8, 0.1)).toBeGreaterThan(0);
  expect(popsAfter(0.3, 0.1)).toBe(0);
  expect(popsAfter(0.8, 1)).toBe(0);

  const trigger = new PopTrigger(() => 0.5);
  trigger.update({ engineSpeed: 0.8, engineLoad: 1 }, 10);
  trigger.update({ engineSpeed: 0.8, engineLoad: 0 }, 10.1);
  trigger.update({ engineSpeed: 0.8, engineLoad: 1 }, 10.5);
  expect(trigger.update({ engineSpeed: 0.8, engineLoad: 0 }, 10.6)).toEqual([]);
});

test("a pop starts softly, stays in range and dies away", () => {
  const samples = popSamples(sound, 24_000);
  expect(Math.abs(samples[0]!)).toBeLessThan(0.01);
  expect(Math.max(...samples.map(Math.abs))).toBeCloseTo(1, 5);
  expect(Math.max(...samples.slice(-200).map(Math.abs))).toBeLessThan(0.05);
});
