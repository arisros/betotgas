import { expect, test } from "vitest";
import { RoomSwitches } from "./room-switches";

test("alone the own choice counts", () => {
  const switches = new RoomSwitches(new Set());
  switches.choose(new Set(["bus"]));
  switches.enter(false);
  expect([...switches.off]).toEqual(["bus"]);
});

test("a rider who joins gets the choice of the leader and cannot change it", () => {
  const switches = new RoomSwitches(new Set(["putu"]));
  switches.enter(true);
  switches.lead(false);
  expect([...switches.off]).toEqual([]);
  switches.hear(["bus", "suv"]);
  switches.choose(new Set());
  expect([...switches.off]).toEqual(["bus", "suv"]);
  expect(switches.canChoose).toBe(false);
  switches.enter(false);
  expect([...switches.off]).toEqual(["putu"]);
});

test("a new leader keeps the choice of the room until they make another", () => {
  const switches = new RoomSwitches(new Set(["putu"]));
  switches.enter(true);
  switches.lead(false);
  switches.hear(["bus"]);
  switches.lead(true);
  switches.hear(["suv"]);
  expect([...switches.off]).toEqual(["bus"]);
  switches.choose(new Set());
  expect([...switches.off]).toEqual([]);
});

test("nonsense from another phone changes nothing, and an unknown item is left out", () => {
  const switches = new RoomSwitches(new Set());
  switches.enter(true);
  switches.hear(["bus"]);
  for (const data of [null, 3, "suv", { off: ["suv"] }]) switches.hear(data);
  expect([...switches.off]).toEqual(["bus"]);
  switches.hear(["suv", "helicopter", 4]);
  expect([...switches.off]).toEqual(["suv"]);
});
