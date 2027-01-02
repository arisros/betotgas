import { afterEach, expect, test, vi } from "vitest";
import { BIKES, ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { Ambience, birdSong, dropsLoop, gustAt, natureLevel, rainLevel, windHertz, windLevel } from "./ambience";
import { closenessOf, loudClosenessOf, panOf, passingPitch, type FriendBike } from "./friend-voices";
import { Sound } from "./sound";

const KMH = 1 / 3.6;
const wetZone = { start: 690, end: 830 };

/** Repeatable numbers from 0 to 1. */
function seeded(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

class FakeParam {
  constructor(public value = 0) {}
  setTargetAtTime(value: number): void {
    this.value = value;
  }
  setValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  exponentialRampToValueAtTime(): void {}
}

class FakeNode {
  static live = new Set<FakeNode>();
  readonly gain: FakeParam;
  readonly pan: FakeParam;
  readonly frequency = new FakeParam();
  readonly playbackRate = new FakeParam(1);
  onended: (() => void) | null = null;
  isStopped = false;
  isConnected = false;
  constructor(_context?: unknown, readonly options: { gain?: number; pan?: number; type?: string; frequency?: number; loop?: boolean } = {}) {
    this.gain = new FakeParam(options.gain ?? 1);
    this.pan = new FakeParam(options.pan);
    FakeNode.live.add(this);
  }
  connect<T>(target: T): T {
    this.isConnected = true;
    return target;
  }
  disconnect(): void {
    this.isConnected = false;
  }
  start(): void {}
  stop(): void {
    this.isStopped = true;
    this.onended?.();
  }
}
class FakePanner extends FakeNode {}

class FakeContext {
  currentTime = 0;
  state = "running";
  sampleRate = 8000;
  destination = new FakeNode();
  createBuffer = () => ({ getChannelData: () => new Float32Array(200), copyToChannel() {} });
  decodeAudioData = async () => ({ ...this.createBuffer(), sampleRate: 8000 });
}

afterEach(() => vi.unstubAllGlobals());

const road = createRoad(ROUTES.get(undefined));
const straight = { s: 30, d: -1.6, heading: 0, speed: 10, crashSecondsLeft: 0 };
const friendAt = (s: number, d: number, speed = 12): FriendBike =>
  ({ bike: "matic", s, d, speed, engine: 0.5, isHonking: false, isDown: false });
const crashFile = { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };

function startAmbience() {
  FakeNode.live.clear();
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("fetch", (url: string) => (url.includes("crash") ? Promise.resolve(crashFile) : new Promise(() => {})));
  for (const node of ["GainNode", "OscillatorNode", "BiquadFilterNode", "AudioBufferSourceNode", "WaveShaperNode"]) vi.stubGlobal(node, FakeNode);
  vi.stubGlobal("StereoPannerNode", FakePanner);
  new Sound().start(BIKES.get(undefined));
  const ambience = new Ambience();
  const friends = new Map<number, FriendBike>();
  const hear = (ride = straight, isRiding = true) => ambience.update({ ride, road, friends }, isRiding);
  hear();
  const quietNodes = FakeNode.live.size;
  const friendNodes = () => [...FakeNode.live].slice(quietNodes);
  return { friends, hear, friendNodes };
}

test("wind is silent at a stop, then grows and brightens with speed", () => {
  expect(windLevel(0)).toBe(0);
  const speeds = [10, 20, 40, 60, 80, 100].map((kmh) => kmh * KMH);
  speeds.slice(1).forEach((speed, index) => {
    expect(windLevel(speed)).toBeGreaterThan(windLevel(speeds[index]!));
    expect(windHertz(speed)).toBeGreaterThan(windHertz(speeds[index]!));
  });
  expect(windLevel(60)).toBe(1);
});

test("gusts stay mild and slow", () => {
  for (let time = 0; time < 300; time += 0.25) {
    expect(Math.abs(gustAt(time) - 1)).toBeLessThan(0.35);
    expect(Math.abs(gustAt(time + 0.1) - gustAt(time))).toBeLessThan(0.06);
  }
});

test("rain fades over 40 m on both sides of the wet zone", () => {
  expect([0, 650, 690, 760, 830, 870, 1000].map((s) => rainLevel(s, wetZone))).toEqual([0, 0, 1, 1, 1, 0, 0]);
  expect(rainLevel(670, wetZone)).toBeCloseTo(0.5);
  expect(rainLevel(850, wetZone)).toBeCloseTo(0.5);
  expect(rainLevel(660, wetZone)).toBeLessThan(rainLevel(680, wetZone));
});

test("birds and crickets are heard at low speed, and not at high speed or in the rain", () => {
  expect(natureLevel(0, 0)).toBe(1);
  expect(natureLevel(10 * KMH, 0)).toBe(1);
  expect(natureLevel(35 * KMH, 0)).toBeLessThan(natureLevel(25 * KMH, 0));
  expect(natureLevel(60 * KMH, 0)).toBe(0);
  expect(natureLevel(0, 1)).toBe(0);
});

test("a bird sings short notes in its own range, and never the same song twice", () => {
  const random = seeded(7);
  const songs = Array.from({ length: 50 }, () => birdSong(random));
  for (const song of songs) {
    song.forEach(({ start, fromHertz, toHertz }, index) => {
      expect(start).toBeGreaterThanOrEqual(index === 0 ? 0 : song[index - 1]!.start + song[index - 1]!.seconds);
      for (const hertz of [fromHertz, toHertz]) expect(hertz > 1500 && hertz < 6000).toBe(true);
    });
    expect(song.at(-1)!.start).toBeLessThan(4);
  }
  expect(new Set(songs.map((song) => JSON.stringify(song))).size).toBe(songs.length);
});

test("the rain loop stays in range and repeats without a click", () => {
  const loop = dropsLoop(6, seeded(3));
  const loudest = loop.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  expect(loudest).toBeGreaterThan(0.3);
  expect(loudest).toBeLessThanOrEqual(1);
  const jumps = loop.map((sample, index) => Math.abs(sample - loop.at(index - 1)!));
  expect(jumps[0]!).toBeLessThanOrEqual(jumps.subarray(1).reduce((most, jump) => Math.max(most, jump), 0));
});

test("a friend on the left is in the left ear and one on the right in the right ear", () => {
  expect(panOf(0, -2)).toBeLessThan(-0.8);
  expect(panOf(0, 2)).toBeGreaterThan(0.8);
  expect(Math.abs(panOf(30, 2))).toBeLessThan(0.1);
  expect(panOf(0, 0)).toBe(0);
});

test("a friend is loudest beside the rider and silent out of earshot", () => {
  expect(closenessOf(0)).toBe(1);
  expect(closenessOf(20)).toBeLessThan(closenessOf(5));
  expect(closenessOf(70)).toBe(0);
  expect(closenessOf(500)).toBe(0);
});

test("a passing friend drops a little in pitch", () => {
  const coming = passingPitch(-20, 20, 6);
  const going = passingPitch(20, 20, 6);
  expect(coming).toBeGreaterThan(1);
  expect(going).toBeLessThan(1);
  expect(coming - going).toBeLessThan(0.1);
  expect(passingPitch(0, 1, 6)).toBe(1);
});

test("a friend who cuts across while passing moves from the left ear to the right", () => {
  const { friends, hear, friendNodes } = startAmbience();
  const panAt = (s: number, d: number) => {
    friends.set(1, friendAt(s, d));
    hear();
    return friendNodes().find((node) => node instanceof FakePanner)!.pan.value;
  };
  expect(panAt(27, -4)).toBeLessThan(-0.5);
  expect(panAt(33, 1)).toBeGreaterThan(0.5);
});

test("a friend who leaves or rides away gives their nodes back", () => {
  const { friends, hear, friendNodes } = startAmbience();
  hear();
  expect(friendNodes()).toHaveLength(0);

  for (let id = 1; id <= 7; id++) friends.set(id, friendAt(30 + id, 1));
  for (let frame = 0; frame < 100; frame++) hear();
  const nodes = friendNodes();
  expect(nodes).toHaveLength(7 * 4);

  friends.delete(1);
  hear();
  expect(nodes.filter(({ isStopped }) => isStopped)).toHaveLength(1);
  expect(nodes.filter((node) => node instanceof FakePanner && !node.isConnected)).toHaveLength(1);

  for (const [id] of friends) friends.set(id, friendAt(400, 1));
  hear();
  expect(nodes.filter(({ isStopped }) => isStopped)).toHaveLength(7);

  friends.set(2, friendAt(31, 1));
  hear();
  expect(friendNodes()).toHaveLength(8 * 4);
});

test("a friend whose phone went quiet idles instead of revving", () => {
  const { friends, hear, friendNodes } = startAmbience();
  const rateAt = (speed: number) => {
    friends.set(1, friendAt(32, 1, speed));
    hear();
    return friendNodes()[0]!.playbackRate.value;
  };
  expect(rateAt(0)).toBeLessThan(rateAt(10) * 0.6);
});

test("a horn carries further than an engine, and fades with distance", () => {
  for (const distance of [10, 40, 69]) expect(loudClosenessOf(distance)).toBeGreaterThan(closenessOf(distance));
  expect(loudClosenessOf(60)).toBeLessThan(loudClosenessOf(20));
  expect(loudClosenessOf(150)).toBe(0);
});

test("a friend's horn sounds from their side with the notes of their bike, until they let go", () => {
  const { friends, hear, friendNodes } = startAmbience();
  friends.set(1, { ...friendAt(110, 1), bike: "adventure", isHonking: true });
  hear();
  const nodes = friendNodes();
  expect(nodes.filter(({ options }) => options.type === "square").map(({ options }) => options.frequency))
    .toEqual(BIKES.get("adventure").horn.hertz);

  friends.set(1, { ...friendAt(30, -5), isHonking: true });
  hear();
  expect(nodes.find((node) => node instanceof FakePanner)!.pan.value).toBeLessThan(-0.8);

  friends.set(1, friendAt(400, 1));
  hear();
  expect(nodes.filter(({ options }) => options.type === "square").every(({ isStopped }) => isStopped)).toBe(true);
  expect(nodes.find((node) => node instanceof FakePanner)!.isConnected).toBe(false);
});

test("a friend's fall is heard once, and not when they already lay there", async () => {
  const { friends, hear, friendNodes } = startAmbience();
  await new Promise((resolve) => setTimeout(resolve));
  const fallen = { ...friendAt(110, 1, 6), isDown: true };
  friends.set(1, fallen);
  const places = () => friendNodes().filter((node) => node instanceof FakePanner);
  hear();
  expect(places()).toHaveLength(0);

  friends.set(1, friendAt(110, 1));
  hear();
  friends.set(1, fallen);
  for (let frame = 0; frame < 10; frame++) hear();
  expect(places().map(({ isConnected }) => isConnected)).toEqual([true]);

  friends.set(1, friendAt(110, 1));
  hear();
  expect(places().map(({ isConnected }) => isConnected)).toEqual([false]);
});
