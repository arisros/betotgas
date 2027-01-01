import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Refused, Squadline, type Options } from "./squadline";
import { FakeConnection, fakeBrowser, settle } from "./fake-browser";

let browser: ReturnType<typeof fakeBrowser>;
beforeEach(() => {
  vi.useFakeTimers();
  browser = fakeBrowser();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const answer = "v=0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10\r\n";
const make = (options: Partial<Options> = {}) => new Squadline({ exchange: async () => answer, ...options });

async function connected(options?: Partial<Options>): Promise<Squadline> {
  const voice = make(options);
  voice.listen();
  await settle();
  FakeConnection.last.becomes("connected");
  FakeConnection.last.says({ type: "hello", version: 1, slots: 4 });
  return voice;
}

it("offers one line to talk and four to listen, and asks for clear sound at little data", async () => {
  const exchange = vi.fn(async () => answer);
  await connected({ exchange });
  expect(exchange).toHaveBeenCalledWith("offer");
  expect(FakeConnection.last.lines).toEqual(["sendonly", "recvonly", "recvonly", "recvonly", "recvonly"]);
  expect(FakeConnection.last.answer).toMatch(/a=fmtp:111 .*useinbandfec=1;usedtx=1;.*maxaveragebitrate=24000\r\na=ptime:40/);
  expect(FakeConnection.last.answer).not.toContain("a=fmtp:111 minptime=10\r\n");
  expect(browser.getUserMedia).not.toHaveBeenCalled();
});

it("talks with one press and stops with the next", async () => {
  const voice = await connected();
  expect(await voice.talk()).toBe(true);
  expect(voice.state).toMatchObject({ isTalking: true, microphone: "ready" });
  const track = FakeConnection.last.sent.at(-1)!;
  voice.hush();
  expect(FakeConnection.last.sent.at(-1)).toBeNull();
  await vi.advanceTimersByTimeAsync(2900);
  expect(track.readyState).toBe("live");
  await vi.advanceTimersByTimeAsync(200);
  expect(track.readyState).toBe("ended");
});

it("asks for the microphone once when it may stay open, and sends nothing between two turns", async () => {
  const voice = await connected({ keepMicrophone: Infinity });
  await voice.talk();
  const track = FakeConnection.last.sent.at(-1)!;
  voice.hush();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(track.readyState).toBe("live");
  expect(FakeConnection.last.sent.at(-1)).toBeNull();
  await voice.talk();
  expect(FakeConnection.last.sent.at(-1)).toBe(track);
  expect(browser.getUserMedia).toHaveBeenCalledTimes(1);
  voice.close();
  expect(track.readyState).toBe("ended");
});

it.each(["the app", "the server"])("keeps the microphone when %s ends the connection, and talks again without asking", async (who) => {
  const voice = await connected({ keepMicrophone: Infinity });
  await voice.talk();
  const track = FakeConnection.last.sent.at(-1)!;
  if (who === "the app") voice.disconnect();
  else FakeConnection.last.says({ type: "bye", reason: "left" });
  expect(voice.state).toMatchObject({ status: "off", isTalking: false });
  expect(track.readyState).toBe("live");
  expect(browser.audioSession.type).toBe("auto");
  voice.listen();
  await settle();
  FakeConnection.last.becomes("connected");
  await voice.talk();
  expect(FakeConnection.last.sent.at(-1)).toBe(track);
  expect(browser.getUserMedia).toHaveBeenCalledTimes(1);
  voice.disconnect();
  voice.close();
  expect(track.readyState).toBe("ended");
  expect(browser.audioSession.type).toBe("playback");
});

it("gives the microphone back on request, but not in the middle of a turn", async () => {
  const voice = await connected({ keepMicrophone: Infinity });
  await voice.talk();
  const track = FakeConnection.last.sent.at(-1)!;
  voice.releaseMicrophone();
  expect(track.readyState).toBe("live");
  voice.hush();
  voice.releaseMicrophone();
  expect(track.readyState).toBe("ended");
  expect(browser.audioSession.type).toBe("playback");
  expect(await voice.talk()).toBe(true);
});

it("lets an iPhone on silent play again as soon as the microphone closes", async () => {
  const voice = await connected();
  for (let turn = 0; turn < 2; turn++) {
    expect(browser.audioSession.type).toBe("playback");
    await voice.talk();
    voice.hush();
    await vi.advanceTimersByTimeAsync(2900);
    expect(browser.audioSession.type).toBe("auto");
    await vi.advanceTimersByTimeAsync(200);
  }
  await voice.talk();
  voice.close();
  expect(browser.audioSession.type).toBe("playback");
});

it("lets an iPhone play again when the microphone is taken away after talking", async () => {
  const voice = await connected();
  await voice.talk();
  const track = FakeConnection.last.sent.at(-1)!;
  voice.hush();
  (track as unknown as { onended(): void }).onended();
  expect(browser.audioSession.type).toBe("playback");
});

it("says why there is no microphone, and asks again at the next press", async () => {
  const voice = await connected();
  browser.getUserMedia.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  expect(await voice.talk()).toBe(false);
  expect(voice.state).toMatchObject({ status: "on", microphone: "denied" });
  expect(browser.audioSession.type).toBe("playback");
  expect(await voice.talk()).toBe(true);
  expect(browser.getUserMedia).toHaveBeenCalledTimes(2);
});

it("never leaves a microphone open that nobody waits for", async () => {
  let give!: (stream: object) => void;
  browser.getUserMedia.mockImplementationOnce(() => new Promise((resolve) => (give = resolve as never)));
  const voice = await connected();
  const talking = voice.talk();
  voice.close();
  expect(await talking).toBe(false);
  const track = { readyState: "live", stop: vi.fn() };
  give({ getAudioTracks: () => [track] });
  await settle();
  expect(track.stop).toHaveBeenCalled();
});

it("replaces a broken connection and keeps talking on the new one", async () => {
  const voice = await connected();
  await voice.talk();
  const old = FakeConnection.last;
  old.becomes("disconnected");
  await vi.advanceTimersByTimeAsync(1600);
  expect(old.isClosed).toBe(true);
  expect(voice.state.status).toBe("reconnecting");
  expect(FakeConnection.all).toHaveLength(2);
  old.says({ type: "bye", reason: "replaced" });
  FakeConnection.last.becomes("connected");
  expect(voice.state).toMatchObject({ status: "on", isTalking: true });
  expect(FakeConnection.last.sent.at(-1)).toBeTruthy();
});

it("waits out a short hole", async () => {
  await connected();
  FakeConnection.last.becomes("disconnected");
  await vi.advanceTimersByTimeAsync(1000);
  FakeConnection.last.becomes("connected");
  await vi.advanceTimersByTimeAsync(5000);
  expect(FakeConnection.all).toHaveLength(1);
});

it("connects again at once on another network, but not when only the speed changed", async () => {
  await connected();
  browser.network.dispatchEvent(new Event("change"));
  await settle();
  expect(FakeConnection.all).toHaveLength(1);
  browser.network.type = "cellular";
  browser.network.dispatchEvent(new Event("change"));
  await settle();
  expect(FakeConnection.all).toHaveLength(2);
  browser.page.dispatchEvent(new Event("online"));
  await settle();
  expect(FakeConnection.all).toHaveLength(3);
});

it("connects again when the phone is unlocked and the connection is gone", async () => {
  const voice = await connected();
  browser.document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(FakeConnection.all).toHaveLength(1);
  FakeConnection.last.connectionState = "disconnected";
  browser.document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(FakeConnection.all).toHaveLength(2);
  voice.close();
  browser.page.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(20_000);
  expect(FakeConnection.all).toHaveLength(2);
});

it("tries again when the app's server cannot be reached, and stops when it refuses", async () => {
  const exchange = vi.fn<Options["exchange"]>().mockRejectedValueOnce(new TypeError("offline")).mockRejectedValueOnce(new Refused("not your room"));
  const voice = make({ exchange });
  voice.listen();
  await vi.advanceTimersByTimeAsync(1000);
  expect(exchange).toHaveBeenCalledTimes(2);
  expect(voice.state).toMatchObject({ status: "failed", reason: "refused" });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(exchange).toHaveBeenCalledTimes(2);
});

it("does not wait forever for a connection that never comes up", async () => {
  make().listen();
  await vi.advanceTimersByTimeAsync(15_100);
  expect(FakeConnection.all).toHaveLength(2);
  FakeConnection.last.becomes("connected");
  await vi.advanceTimersByTimeAsync(10_700);
  expect(FakeConnection.all).toHaveLength(3);
});

it("tells every change until nobody listens any more", async () => {
  const voice = make();
  const seen: string[] = [];
  const stop = voice.on("change", ({ status }) => seen.push(status));
  voice.listen();
  stop();
  voice.close();
  expect(seen).toEqual(["connecting"]);
});
