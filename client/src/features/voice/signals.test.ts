import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createToken, DescriptionReader, type Description, PART_LENGTH, readPresence, SEND_GAP_MS, SlowSender, splitDescription } from "./signals";

const offer: Description = { me: "a", to: "b", kind: "offer", call: 1, sdp: "a=line:1 \"x\"\r\n".repeat(150) };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("a description comes back whole, even when its parts change places", () => {
  const reader = new DescriptionReader("b");
  const parts = splitDescription(offer).reverse();
  expect(parts.length).toBeGreaterThan(2);
  const results = parts.map((part) => reader.read(JSON.parse(JSON.stringify(part))));
  expect(results.slice(0, -1).every((result) => result === null)).toBe(true);
  expect(results.at(-1)).toEqual(offer);
});

test("every part fits in a frame of the server", () => {
  for (const data of splitDescription({ ...offer, me: "a".repeat(16), to: "b".repeat(16), call: 99999 })) {
    expect(JSON.stringify({ type: "message", name: "voice.line", data }).length).toBeLessThanOrEqual(1024);
  }
  expect(PART_LENGTH).toBeLessThan(1024);
});

test("a description for someone else, a lost part and nonsense give nothing", () => {
  const reader = new DescriptionReader("b");
  const parts = splitDescription(offer);
  expect(splitDescription({ ...offer, to: "c" }).map((part) => reader.read(part))).toEqual(parts.map(() => null));
  expect(parts.slice(1).map((part) => reader.read(part))).toEqual(parts.slice(1).map(() => null));
  for (const nonsense of [null, 7, "offer", {}, { ...parts[0], parts: 1e9 }, { ...parts[0], part: -1 }, { ...parts[0], sdp: 4 }]) {
    expect(reader.read(nonsense)).toBeNull();
  }
});

test("presence from another phone is checked", () => {
  const presence = { me: createToken(), name: "Radit", isTalking: true, isListening: true };
  expect(readPresence(presence)).toEqual(presence);
  expect(readPresence({ ...presence, name: "x".repeat(500) })?.name.length).toBeLessThan(30);
  for (const nonsense of [null, {}, { ...presence, me: "<b>" }, { ...presence, name: 3 }]) expect(readPresence(nonsense)).toBeNull();
});

test("messages leave one at a time", () => {
  const sent: number[] = [];
  const sender = new SlowSender();
  sender.push(...[1, 2, 3].map((number) => () => void sent.push(number)));
  expect(sent).toEqual([1]);
  vi.advanceTimersByTime(SEND_GAP_MS);
  expect(sent).toEqual([1, 2]);
  sender.clear();
  vi.advanceTimersByTime(SEND_GAP_MS * 5);
  expect(sent).toEqual([1, 2]);
  sender.push(() => void sent.push(4));
  expect(sent).toEqual([1, 2, 4]);
});
