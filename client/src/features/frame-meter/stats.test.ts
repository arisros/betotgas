import { describe, expect, it } from "vitest";
import { summarise, type Frame } from "./stats";

const frame = (ms: number, extra: Partial<Frame> = {}): Frame =>
  ({ ms, s: 0, programs: 0, textures: 0, geometries: 0, hasNewQuality: false, ...extra });

describe("summarise", () => {
  it("gives the typical frame, the slow ones and how many stopped the picture", () => {
    const frames = [...Array.from({ length: 97 }, () => frame(16)), frame(34), frame(60), frame(200, { s: 12, programs: 2 })];
    const summary = summarise(frames);
    expect(summary).toMatchObject({ frames: 100, typical: 16, p95: 16, p99: 60, late: 3, long: 2, programs: 2 });
    expect(summary.worst[0]).toMatchObject({ ms: 200, s: 12 });
  });

  it("answers zero for a ride without frames", () => {
    expect(summarise([])).toMatchObject({ frames: 0, typical: 0, p99: 0, long: 0 });
  });
});
