import { afterEach, expect, test, vi } from "vitest";
import { BIKES, type EngineSound } from "../content/catalog";
import { output, Sound, SOUND_GROUPS } from "./sound";

class FakeNode {
  gain = { value: 0, setTargetAtTime: (value: number) => void (this.gain.value = value) };
  connect<T>(target: T): T {
    return target;
  }
  start(): void {}
}

class FakeContext {
  static latest: FakeContext;
  state = "suspended";
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  resume = vi.fn(async () => void (this.state = "running"));
  createBuffer = () => ({ getChannelData: () => new Float32Array(200), copyToChannel() {} });
  constructor() {
    FakeContext.latest = this;
  }
}

afterEach(() => vi.unstubAllGlobals());

function startOnPhone(navigator: object, prepare: (sound: Sound) => void = () => {}): Sound {
  vi.stubGlobal("navigator", navigator);
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  for (const node of ["GainNode", "OscillatorNode", "BiquadFilterNode", "AudioBufferSourceNode"]) vi.stubGlobal(node, FakeNode);
  const sound = new Sound();
  prepare(sound);
  sound.start(BIKES.get("matic"));
  return sound;
}

test("an iPhone on silent still plays the game", () => {
  const navigator = { audioSession: { type: "auto" } };
  startOnPhone(navigator);
  expect(navigator.audioSession.type).toBe("playback");
  expect(FakeContext.latest.resume).toHaveBeenCalledOnce();
});

test("sound returns after iOS interrupts it", () => {
  const sound = startOnPhone({});
  FakeContext.latest.state = "interrupted";
  sound.resume();
  expect(FakeContext.latest.resume).toHaveBeenCalledTimes(2);
  expect(FakeContext.latest.state).toBe("running");
  sound.resume();
  expect(FakeContext.latest.resume).toHaveBeenCalledTimes(2);
});

const groupGains = () => SOUND_GROUPS.map((group) => output!.groups[group].gain.value);

test("full volume changes nothing, and each group turns down on its own", () => {
  const sound = startOnPhone({});
  expect(groupGains()).toEqual([1, 1, 1, 1]);
  sound.setVolume("nature", 0.5);
  sound.setVolume("others", 0);
  expect(groupGains()).toEqual([1, 1, 0.25, 0]);
});

test("a volume chosen before the first ride counts from its first sound", () => {
  startOnPhone({}, (sound) => sound.setVolume("engine", 0));
  expect(groupGains()).toEqual([0, 1, 1, 1]);
});

test("sound that is switched on again has the volume it had", () => {
  const sound = startOnPhone({});
  const { master } = output as unknown as { master: FakeNode };
  expect(master.gain.value).toBe(0.8);
  sound.setVolume("all", 0.5);
  sound.setMuted(true);
  expect(master.gain.value).toBe(0);
  sound.setMuted(false);
  expect(master.gain.value).toBeCloseTo(0.2);
});

test("the game makes room for friends who talk, also when they began before it", () => {
  const sound = startOnPhone({}, (sound) => sound.setDucked(true));
  const { ducking } = output as unknown as { ducking: FakeNode };
  expect(ducking.gain.value).toBe(0.4);
  sound.setDucked(false);
  expect(ducking.gain.value).toBe(1);
});

test("a sample plays one group and ends by itself", () => {
  const sound = startOnPhone({});
  expect(SOUND_GROUPS.filter((group) => output!.isSampling(group))).toEqual([]);
  sound.playSample("nature");
  expect(SOUND_GROUPS.filter((group) => output!.isSampling(group))).toEqual(["nature"]);
  FakeContext.latest.currentTime = 2;
  expect(output!.isSampling("nature")).toBe(false);
});

test("an electric bike has nothing on the channel of the engine", () => {
  const { sound: petrol, horn } = BIKES.get("matic");
  const enginesOf = (engine: EngineSound) => {
    startOnPhone({});
    const connect = vi.spyOn(FakeNode.prototype, "connect");
    const sound = new Sound();
    sound.start({ sound: engine, horn });
    const engines = connect.mock.calls.filter(([target]) => target === (output!.groups.engine as unknown)).length;
    connect.mockRestore();
    return engines;
  };
  expect(enginesOf(petrol)).toBeGreaterThan(0);
  expect(enginesOf({ ...petrol, isElectric: true })).toBe(0);
});
