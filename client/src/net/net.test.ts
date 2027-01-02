import { expect, test } from "vitest";
import fixtures from "../../../docs/protocol-fixtures.json";
import { decodeSnapshot, encodeRideState, MAX_PLAYERS, RideFlag, type NetworkRideState } from "./codec";
import { FriendMotion, isNewerSequence } from "./friend-motion";
import { createRoomCode, normalizeRoomCode } from "./room";

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16)).buffer;
const riding = (sequence: number, s: number, speed = 10): NetworkRideState =>
  ({ flags: 0, sequence, s, d: 0, heading: 0, speed, lean: 0, wheelie: 0, steer: 0, gesture: 0, engine: 0 });

test("the codec matches the shared fixtures", () => {
  const { hex, ...state } = fixtures.rideState;
  expect(toHex(encodeRideState(state))).toBe(hex);
  expect(decodeSnapshot(fromHex(fixtures.snapshot.hex))).toEqual([{ id: fixtures.snapshot.playerId, ...state }]);
});

test("a snapshot can hold a full room and no more", () => {
  const snapshotOf = (count: number) => {
    const [header, rider] = [fixtures.snapshot.hex.slice(4, 12), fixtures.snapshot.hex.slice(12)];
    return fromHex(`02${count.toString(16).padStart(2, "0")}${header}${rider.repeat(count)}`);
  };
  expect(MAX_PLAYERS).toBe(10);
  expect(decodeSnapshot(snapshotOf(MAX_PLAYERS))).toHaveLength(MAX_PLAYERS);
  expect(decodeSnapshot(snapshotOf(MAX_PLAYERS + 1))).toBeNull();
});

test("damaged snapshots are ignored", () => {
  const good = fixtures.snapshot.hex;
  for (const hex of ["", "02", good.slice(0, -2), "01" + good.slice(2), "02ff" + good.slice(4)]) {
    expect(decodeSnapshot(hex ? fromHex(hex) : new ArrayBuffer(0))).toBeNull();
  }
});

test("sequence numbers wrap", () => {
  expect(isNewerSequence(2, 65535)).toBe(true);
  expect(isNewerSequence(65535, 2)).toBe(false);
  expect(isNewerSequence(5, 5)).toBe(false);
});

test("a friend keeps rolling between snapshots, then rolls to a stop", () => {
  const friend = new FriendMotion(riding(1, 100), 0, 1000);
  expect(friend.poseAt(100).s).toBeCloseTo(101);
  expect(friend.poseAt(1000).s).toBeCloseTo(110);
  expect(friend.poseAt(1500).speed).toBeCloseTo(5);
  expect(friend.poseAt(5000)).toMatchObject({ s: 115, speed: 0 });
});

test("a friend who loses their connection while honking falls silent", () => {
  const friend = new FriendMotion({ ...riding(1, 100), flags: RideFlag.horn | RideFlag.crashed }, 0, 1000);
  expect(friend.poseAt(300).flags).toBe(RideFlag.horn | RideFlag.crashed);
  expect(friend.poseAt(5000).flags).toBe(RideFlag.crashed);
});

test("a small error is blended and a large one jumps", () => {
  const friend = new FriendMotion(riding(1, 100), 0, 1000);
  friend.receive(riding(2, 103), 100);
  expect(friend.poseAt(100).s).toBeCloseTo(101);
  expect(friend.poseAt(1100).s).toBeCloseTo(113, 0);
  friend.receive(riding(3, 400), 1100);
  expect(friend.poseAt(1100).s).toBe(400);
});

/** The most the shown speed changes from one frame to the next, and the least speed shown. */
function rideShown(friend: FriendMotion, arrivals: [sequence: number, at: number][], until: number) {
  const waiting = [...arrivals];
  let [before, speedBefore, jolt, slowest] = [friend.poseAt(0).s, 20, 0, Infinity];
  for (let now = 16; now < until; now += 16) {
    while (waiting[0] && waiting[0][1] <= now) {
      const [sequence, at] = waiting.shift()!;
      friend.receive(riding(sequence, sequence * 2, 20), at);
    }
    const { s } = friend.poseAt(now);
    const speed = (s - before) / 0.016;
    jolt = Math.max(jolt, Math.abs(speed - speedBefore));
    slowest = Math.min(slowest, speed);
    [before, speedBefore] = [s, speed];
  }
  return { jolt, slowest };
}

test("a friend at a steady speed looks steady, however long each state was on its way", () => {
  const delays = [0, 60, 15, 90, 5, 40, 85, 0, 70, 30, 95, 10, 55, 80, 20, 0, 65, 90, 35, 5];
  const arrivals = delays.map((delay, index): [number, number] => [index + 2, (index + 1) * 100 + delay]);
  const { jolt, slowest } = rideShown(new FriendMotion(riding(1, 2, 20), 0, 1000), arrivals, 2100);
  expect(jolt).toBeLessThan(2.5);
  expect(slowest).toBeGreaterThan(14);
});

test("a friend rides on through a stall, and does not jerk when the late states come at once", () => {
  const arrivals: [number, number][] = [[2, 100], [3, 200], [4, 600], [5, 601], [6, 602], [7, 603], [8, 700], [9, 800]];
  const { jolt, slowest } = rideShown(new FriendMotion(riding(1, 2, 20), 0, 1000), arrivals, 900);
  expect(jolt).toBeLessThan(2.5);
  expect(slowest).toBeGreaterThan(14);
});

test("a friend who paused and sends again is where they say", () => {
  const friend = new FriendMotion(riding(1, 100, 10), 0, 1000);
  friend.receive(riding(2, 101, 10), 8000);
  expect(friend.poseAt(9000).s).toBeCloseTo(111, 0);
});

test("an older state is ignored", () => {
  const friend = new FriendMotion(riding(5, 100, 0), 0, 1000);
  friend.receive(riding(4, 90, 0), 50);
  expect(friend.poseAt(50).s).toBe(100);
});

test("room codes accept what people type", () => {
  expect(normalizeRoomCode(" abc 234 ")).toBe("ABC234");
  expect(normalizeRoomCode("ABC10O")).toBeNull();
  expect(normalizeRoomCode(createRoomCode())).not.toBeNull();
});
  test("keeps a friend on a fork at places past the end of the road", () => {
    const friend = new FriendMotion({ ...riding(1, 100_200, 10), flags: RideFlag.fork }, 0, 1000);
    expect(friend.poseAt(100).s).toBeCloseTo(100_201);
  });

