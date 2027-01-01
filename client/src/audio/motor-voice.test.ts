import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BIKES } from "../content/catalog";
import { powerOf } from "./friend-loop";
import { FriendVoices } from "./friend-voices";
import { motorRate, MotorVoice, passingMotorSamples } from "./motor-voice";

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
  constructor(_context?: unknown, options: { gain?: number } = {}) {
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

beforeEach(() => {
  started.length = 0;
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  for (const node of ["GainNode", "BiquadFilterNode", "AudioBufferSourceNode", "StereoPannerNode"]) vi.stubGlobal(node, FakeNode);
});
afterEach(() => vi.unstubAllGlobals());

function startMotor() {
  const voice = new MotorVoice(context, speaker());
  const [whine, bite, hum] = started.map(({ target }) => target!.gain) as [FakeParam, FakeParam, FakeParam];
  return (speed: number, engineLoad: number) => {
    voice.update({ speed, engineLoad }, true);
    return { rate: started[0]!.playbackRate.value, whine: whine.value, bite: bite.value, hum: hum.value };
  };
}

test("the motor is silent at a standstill, even with the throttle open", () => {
  expect(startMotor()(0, 1)).toMatchObject({ whine: 0, bite: 0, hum: 0 });
});

test("the whine grows out of silence and rises with speed in steps too small to hear", () => {
  const listenTo = startMotor();
  let last = listenTo(0, 1);
  for (let speed = 0.05; speed < 27; speed += 0.05) {
    const now = listenTo(speed, 1);
    expect(now.rate).toBeGreaterThanOrEqual(last.rate);
    expect(now.rate - last.rate).toBeLessThan(0.01);
    expect(now.whine - last.whine).toBeGreaterThanOrEqual(0);
    expect(now.whine - last.whine).toBeLessThan(0.003);
    last = now;
  }
});

test("the gears bite only under load, and the whine sinks when the throttle shuts", () => {
  const listenTo = startMotor();
  const [pulling, braking] = [listenTo(15, 1), listenTo(15, 0)];
  expect(pulling.bite).toBeGreaterThan(0);
  expect(braking.bite).toBe(0);
  expect(braking.whine).toBeLessThan(pulling.whine * 0.5);
  expect(braking.rate).toBeLessThan(pulling.rate);
  expect(braking.hum).toBeGreaterThan(braking.whine);
});

test("the loop repeats without a click and does not clip", () => {
  const samples = passingMotorSamples(24_000);
  const largestStep = samples.reduce((most, sample, at) => Math.max(most, at > 0 ? Math.abs(sample - samples[at - 1]!) : 0), 0);
  expect(Math.abs(samples[0]! - samples.at(-1)!)).toBeLessThanOrEqual(largestStep);
  expect(samples.every((sample) => Math.abs(sample) <= 0.8)).toBe(true);
  expect(powerOf(samples)).toBeGreaterThan(0.1);
});

test("a friend's electric bike is heard from its own side, and not when it stands still", () => {
  const voices = new FriendVoices(context, speaker());
  const road = { at: () => ({ heading: 0 }), toWorld: (s: number, d: number) => ({ x: d, y: 0, z: -s }) } as never;
  const hear = (speed: number, d: number, s = 2) => {
    const friend = { s, d, speed, engine: 0.3, bike: BIKES.get("kilat").id, isHonking: false, isDown: false };
    voices.update({ s: 0, d: 0, heading: 0, speed } as never, road, new Map([[1, friend]]) as never);
    const volume = started[0]!.target!.target!;
    return { level: volume.gain.value, pan: volume.target!.pan.value, rate: started[0]!.playbackRate.value };
  };
  expect(hear(8, 3)).toMatchObject({ pan: expect.closeTo(0.75, 1) });
  expect(hear(8, -3).pan).toBeLessThan(0);
  expect(hear(8, 3, 40).level).toBeLessThan(hear(8, 3).level);
  expect(hear(16, 3).rate / motorRate(16)).toBeCloseTo(hear(8, 3).rate / motorRate(8));
  expect(hear(0, 3).level).toBe(0);
});
