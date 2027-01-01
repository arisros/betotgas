import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BIKES } from "../content/catalog";
import { FriendVoices } from "./friend-voices";
import { KnockVoice } from "./knock-voice";
import { PedalVoice } from "./pedal-voice";

const started: FakeNode[] = [];
class FakeParam {
  constructor(public value = 0) {}
  setTargetAtTime(value: number): void {
    this.value = value;
  }
}
class FakeNode {
  readonly gain: FakeParam;
  readonly playbackRate = new FakeParam();
  readonly frequency = new FakeParam();
  readonly pan = new FakeParam();
  target: FakeNode | null = null;
  constructor(_context?: unknown, readonly options: { gain?: number; loop?: boolean } = {}) {
    this.gain = new FakeParam(options.gain);
  }
  connect(target: FakeNode): FakeNode {
    return (this.target = target);
  }
  disconnect(): void {}
  start(): void {
    started.push(this);
  }
  stop(): void {}
}
const context = { currentTime: 0, sampleRate: 24000, createBuffer: () => ({ copyToChannel() {} }) } as never;
const speaker = () => new FakeNode() as never;
const oneShots = () => started.filter(({ options }) => !options.loop).length;

beforeEach(() => {
  started.length = 0;
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  for (const node of ["GainNode", "BiquadFilterNode", "AudioBufferSourceNode", "StereoPannerNode"]) vi.stubGlobal(node, FakeNode);
});
afterEach(() => vi.unstubAllGlobals());

test("the chain is heard while pedalling, the freewheel while rolling, and nothing at a stop", () => {
  const voice = new PedalVoice(context, speaker());
  const [chain, freewheel] = started.map(({ target }) => target!.gain);
  const isHeard = (speed: number, engineLoad: number) => {
    voice.update({ speed, engineLoad, engineSpeed: 0.5, gearPedal: 0 }, true);
    return [chain!.value > 0, freewheel!.value > 0];
  };
  expect(isHeard(8, 1)).toEqual([true, false]);
  expect(isHeard(8, 0)).toEqual([false, true]);
  expect(isHeard(0, 0)).toEqual([false, false]);
});

test("a change of gear is heard once, and without the knock of a gearbox", () => {
  const voice = new PedalVoice(context, speaker());
  const knocks = new KnockVoice(context, speaker(), speaker());
  const riding = { speed: 8, engineLoad: 1, engineSpeed: 0.5, clutch: 0, frontBrake: 0, rearBrake: 0, frontJolt: 0, rearJolt: 0 };
  for (const gearPedal of [0, 0.4, 1, 0.6, 0]) {
    voice.update({ ...riding, gearPedal }, true);
    knocks.update({ ...riding, gearPedal } as never, true, false);
  }
  expect(oneShots()).toBe(1);
});

test("a friend's bicycle ticks as it rolls by and is silent when it stops", () => {
  const voices = new FriendVoices(context, speaker());
  const road = { at: () => ({ heading: 0 }), toWorld: (s: number, d: number) => ({ x: d, y: 0, z: -s }) } as never;
  const levelAt = (speed: number) => {
    const friend = { s: 5, d: 0, speed, engine: 0.5, bike: BIKES.get("sepeda").id, isHonking: false, isDown: false };
    voices.update({ s: 0, d: 0, heading: 0, speed } as never, road, new Map([[1, friend]]) as never);
    return started[0]!.target!.target!.gain.value;
  };
  expect(levelAt(8)).toBeGreaterThan(0);
  expect(levelAt(0)).toBe(0);
});

test("a friend on an electric bike passes by without an engine", () => {
  const matic = BIKES.get("matic");
  const voices = new FriendVoices(context, speaker());
  const road = { at: () => ({ heading: 0 }), toWorld: (s: number, d: number) => ({ x: d, y: 0, z: -s }) } as never;
  const friend = { s: 5, d: 0, speed: 8, engine: 0.5, bike: matic.id, isHonking: false, isDown: false };
  const pass = () => voices.update({ s: 0, d: 0, heading: 0, speed: 8 } as never, road, new Map([[1, friend]]) as never);
  const find = vi.spyOn(BIKES, "get").mockReturnValue({ ...matic, sound: { ...matic.sound, isElectric: true } });
  pass();
  expect([started.length, voices.crowd]).toEqual([0, 0]);
  find.mockRestore();
  pass();
  expect(started.length).toBeGreaterThan(0);
});
