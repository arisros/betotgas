import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { RideLane } from "./ride-lane";

class FakeConnection {
  static all: FakeConnection[] = [];
  connectionState = "new";
  localDescription = { sdp: "offer" };
  onconnectionstatechange = () => {};
  readonly channel = { readyState: "connecting", bufferedAmount: 0, sent: 0, send() { this.sent++; }, onopen: () => {}, onmessage: (_: { data: ArrayBuffer }) => {} };
  constructor() { FakeConnection.all.push(this); }
  createDataChannel() { return this.channel; }
  async createOffer() {}
  async setLocalDescription() {}
  async setRemoteDescription() {}
  close() { this.connectionState = "closed"; }
  becomeOpen() {
    this.channel.readyState = "open";
    this.channel.onopen();
  }
}

const state = new Uint8Array(20);
const settle = () => vi.advanceTimersByTimeAsync(0);
let status = 200;

beforeEach(() => {
  vi.useFakeTimers();
  FakeConnection.all = [];
  status = 200;
  vi.stubGlobal("RTCPeerConnection", FakeConnection);
  vi.stubGlobal("fetch", async () => new Response("answer", { status }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a lane is trusted only while snapshots come in", async () => {
  const snapshots: ArrayBuffer[] = [];
  const lane = new RideLane("pass", (snapshot) => snapshots.push(snapshot));
  await settle();
  const { channel } = FakeConnection.all[0]!;
  lane.send(state);
  expect(channel.sent).toBe(0);
  FakeConnection.all[0]!.becomeOpen();
  lane.send(state);
  expect([channel.sent, lane.isTrusted(performance.now())]).toEqual([1, false]);
  channel.onmessage({ data: new ArrayBuffer(6) });
  expect([snapshots.length, lane.isTrusted(performance.now())]).toEqual([1, true]);
  vi.advanceTimersByTime(1000);
  expect(lane.isTrusted(performance.now())).toBe(false);
});

test("a lost lane connects again, and a closed one does not", async () => {
  const lane = new RideLane("pass", () => {});
  await settle();
  FakeConnection.all[0]!.becomeOpen();
  FakeConnection.all[0]!.connectionState = "disconnected";
  FakeConnection.all[0]!.onconnectionstatechange();
  expect(lane.isOpen).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(FakeConnection.all).toHaveLength(2);
  lane.close();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(FakeConnection.all).toHaveLength(2);
});

test("a server without lanes is asked once, and a broken one again", async () => {
  status = 404;
  new RideLane("pass", () => {});
  await vi.advanceTimersByTimeAsync(120_000);
  expect(FakeConnection.all).toHaveLength(1);
  status = 503;
  const lane = new RideLane("pass", () => {});
  await vi.advanceTimersByTimeAsync(6000);
  expect(FakeConnection.all).toHaveLength(3);
  lane.close();
});
