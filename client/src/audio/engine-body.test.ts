import { expect, test } from "vitest";
import { BIKES } from "../content/catalog";
import { ceilingCurve, overtoneCurve, pitchOfSize, playbackDepth } from "./engine-body";

test("a larger engine sounds deeper", () => {
  expect(pitchOfSize(150)).toBe(1);
  expect(pitchOfSize(1200)).toBeLessThan(0.65);
  expect(pitchOfSize(200)).toBeLessThan(pitchOfSize(135));
});

test("every bike with an engine has a size", () => {
  for (const { id, sound } of BIKES.all) {
    expect(sound.cubicCentimetres === undefined, id).toBe(Boolean(sound.isPedalled || sound.isElectric));
  }
});

test("the loudest roar stays below full scale", () => {
  const curve = ceilingCurve();
  expect(curve.at(-1)! * 3).toBeLessThan(1);
  expect(curve[(curve.length - 1) / 2]).toBeCloseTo(0, 6);
});

test("silence gains no overtones", () => {
  const curve = overtoneCurve();
  expect(curve[(curve.length - 1) / 2]).toBeCloseTo(0, 6);
});

test("only a four stroke is played deeper than its recording", () => {
  expect(playbackDepth({})).toBeLessThan(1);
  expect(playbackDepth({ strokes: 4 })).toBeLessThan(1);
  expect(playbackDepth({ strokes: 2 })).toBe(1);
});
