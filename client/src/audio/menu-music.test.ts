import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MenuMusic } from "./menu-music";

const started: FakeNode[] = [];

class FakeNode {
  gain = { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
  stop = vi.fn();
  disconnect = vi.fn();
  connect<T>(target: T): T {
    return target;
  }
  start(): void {
    started.push(this);
  }
}

const context = { currentTime: 0, decodeAudioData: async () => ({}) } as unknown as AudioContext;
const createMusic = () => new MenuMusic(context, new FakeNode() as unknown as AudioNode);
const download = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));

beforeEach(() => {
  vi.useFakeTimers();
  started.length = 0;
  download.mockClear();
  vi.stubGlobal("fetch", download);
  for (const node of ["GainNode", "AudioBufferSourceNode"]) vi.stubGlobal(node, FakeNode);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a rider who starts at once downloads no music", async () => {
  const music = createMusic();
  music.play();
  music.stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(download).not.toHaveBeenCalled();
});

test("the music plays once, however often the menu asks for it", async () => {
  const music = createMusic();
  music.play();
  await vi.advanceTimersByTimeAsync(5000);
  music.play();
  await vi.advanceTimersByTimeAsync(5000);
  expect(started).toHaveLength(1);
});

test("music that arrives after the ride began stays silent", async () => {
  const music = createMusic();
  let arrive = (_: unknown) => {};
  download.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)) as never);
  music.play();
  await vi.advanceTimersByTimeAsync(1000);
  music.stop();
  arrive({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
  await vi.advanceTimersByTimeAsync(5000);
  expect(started).toHaveLength(0);
});

test("the music returns after a ride", async () => {
  const music = createMusic();
  music.play();
  await vi.advanceTimersByTimeAsync(5000);
  music.stop();
  expect(started[0]?.stop).toHaveBeenCalledOnce();
  music.play();
  await vi.advanceTimersByTimeAsync(5000);
  expect(started).toHaveLength(2);
});
