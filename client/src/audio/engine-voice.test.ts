import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BIKES } from "../content/catalog";
import { EngineVoice, throttleMix } from "./engine-voice";

const LOOP_COUNT = 5;

class FakeNode {
  readonly gain = { value: 0, setTargetAtTime() {} };
  readonly targets: FakeNode[] = [];
  constructor(_context?: unknown, readonly options: { type?: string; frequency?: number } = {}) {}
  connect(target: FakeNode): FakeNode {
    this.targets.push(target);
    return target;
  }
  start(): void {}
  stop(): void {}
}

beforeEach(() => {
  for (const node of ["GainNode", "OscillatorNode", "BiquadFilterNode", "AudioBufferSourceNode", "WaveShaperNode"]) vi.stubGlobal(node, FakeNode);
});
afterEach(() => vi.unstubAllGlobals());

/** The frequency of every filter that one recorded loop passes on its way out. */
function filtersPassed(bikeId: string): number[] {
  const context = { currentTime: 0, createBuffer: () => ({ copyToChannel() {} }) };
  const speaker = new FakeNode();
  const voice = new EngineVoice(context as never, speaker as never, BIKES.get(bikeId).sound);
  const loops = Array.from({ length: LOOP_COUNT }, () => ({ rpm: 1000, buffer: {} as AudioBuffer }));
  voice.replaceLoops({ pulling: loops, coasting: loops });

  const { gain } = (voice as unknown as { pulling: { gain: FakeNode }[] }).pulling[0]!;
  const frequencies: number[] = [];
  let node = gain;
  while (node !== speaker) {
    node = node.targets[0]!;
    if (node.options.type === "peaking") frequencies.push(node.options.frequency!);
  }
  return frequencies;
}

test("a recording without a tone only passes the body of the engine", () => {
  // The two are the chest and the harsh filter of a four stroke body. A two stroke has none.
  expect(filtersPassed("matic")).toHaveLength(2);
  expect(filtersPassed("tawon")).toHaveLength(BIKES.get("tawon").sound.tone.length);
});

test("a recording passes every part of the bike's tone", () => {
  const { tone } = BIKES.get("matic-sport").sound;
  expect(tone.length).toBeGreaterThan(0);
  expect(filtersPassed("matic-sport").slice(0, tone.length)).toEqual(tone.map(({ hertz }) => hertz));
});

test("a shut, a half open and a full throttle sound clearly apart at the same engine speed", () => {
  const decibels = (load: number) => 20 * Math.log10(throttleMix(load, 0.4).level);
  expect(decibels(0.5) - decibels(0)).toBeGreaterThan(3);
  expect(decibels(1) - decibels(0.5)).toBeGreaterThan(2);
});

test("an idling engine keeps its loudness", () => {
  expect(throttleMix(0, 0).level).toBe(throttleMix(1, 0).level);
});
