import { expect, test } from "vitest";
import { RoomSwitches } from "./room-switches";

const ME = 1;
const LEADER = 2;
const OTHER = 3;

test("alone the own choice counts", () => {
  const switches = new RoomSwitches(new Set());
  switches.choose(new Set(["bus"]));
  switches.enter(false);
  expect([...switches.off]).toEqual(["bus"]);
});

test("a rider who joins gets the choice of the leader and cannot change it", () => {
  const switches = new RoomSwitches(new Set(["putu"]));
  switches.enter(true);
  switches.follow(LEADER, ME);
  expect([...switches.off]).toEqual([]);
  switches.hear(["bus", "suv"], LEADER);
  switches.choose(new Set());
  expect([...switches.off]).toEqual(["bus", "suv"]);
  expect(switches.canChoose).toBe(false);
  switches.enter(false);
  expect([...switches.off]).toEqual(["putu"]);
});

test("only the leader is heard, also before it is known who that is", () => {
  const switches = new RoomSwitches(new Set());
  switches.enter(true);
  switches.hear(["suv"], OTHER);
  expect([...switches.off]).toEqual([]);
  switches.follow(LEADER, ME);
  switches.hear(["bus"], LEADER);
  switches.hear(["suv"], OTHER);
  expect([...switches.off]).toEqual(["bus"]);
  switches.follow(OTHER, ME);
  switches.hear(["suv"], OTHER);
  expect([...switches.off]).toEqual(["suv"]);
});

test("a new leader keeps the choice of the room until they make another", () => {
  const switches = new RoomSwitches(new Set(["putu"]));
  switches.enter(true);
  switches.follow(LEADER, ME);
  switches.hear(["bus"], LEADER);
  switches.follow(ME, ME);
  switches.hear(["suv"], LEADER);
  expect([...switches.off]).toEqual(["bus"]);
  switches.choose(new Set());
  expect([...switches.off]).toEqual([]);
});

test("nobody leads while the connection is gone, and the room keeps its choice", () => {
  const switches = new RoomSwitches(new Set());
  switches.enter(true);
  switches.follow(LEADER, ME);
  switches.hear(["bus"], LEADER);
  switches.follow(null, null);
  expect([...switches.off]).toEqual(["bus"]);
  expect(switches.canChoose).toBe(false);
});

test("nonsense from the leader changes nothing, and an unknown item is left out", () => {
  const switches = new RoomSwitches(new Set());
  switches.enter(true);
  switches.follow(LEADER, ME);
  switches.hear(["bus"], LEADER);
  for (const data of [null, 3, "suv", { off: ["suv"] }]) switches.hear(data, LEADER);
  expect([...switches.off]).toEqual(["bus"]);
  switches.hear(["suv", "helicopter", 4], LEADER);
  expect([...switches.off]).toEqual(["suv"]);
});
