import { expect, test } from "vitest";
import { callLoudness, PUTU_CALL, TOFU_CALL } from "./seller-call";

test.each([["tahu bulat", TOFU_CALL], ["kue putu", PUTU_CALL]])("the %s call gets louder as the rider comes closer and is silent out of reach", (_, call) => {
  const levels = [call.reach + 50, call.reach, 80, 40, 10, 0].map((distance) => callLoudness(call, distance));
  expect(levels.slice(0, 2)).toEqual([0, 0]);
  expect(levels[2]).toBeGreaterThan(0);
  expect(levels).toEqual([...levels].sort((a, b) => a - b));
});
