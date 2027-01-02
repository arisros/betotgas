import { expect, test } from "vitest";
import { callLoudness, TOFU_CALL_REACH } from "./tofu-call";

test("the loudspeaker gets louder as the rider comes closer and is silent out of reach", () => {
  const levels = [TOFU_CALL_REACH + 50, TOFU_CALL_REACH, 80, 40, 10, 0].map(callLoudness);
  expect(levels.slice(0, 2)).toEqual([0, 0]);
  expect(levels[2]).toBeGreaterThan(0);
  expect(levels).toEqual([...levels].sort((a, b) => a - b));
});
