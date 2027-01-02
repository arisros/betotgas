import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { RiderProfile } from "../content/rider-profile";
import { Room, type RoomEvents } from "./room";

const profile: RiderProfile = {
  name: "Aris", color: "#d8342b", bike: "matic", outfit: "touring", plate: "", body: "", helmet: "", build: "",
  helmetStyle: "", helmetColor: "", visorColor: "", skinColor: "",
};
const events: RoomEvents = { onRoster: vi.fn(), onStates: vi.fn(), onMessage: vi.fn(), onConnectionChange: vi.fn(), onRejected: vi.fn() };

class FakeSocket {
  static readonly OPEN = 1;
  static latest: FakeSocket;
  readyState = 0;
  readonly sent: Record<string, unknown>[] = [];
  onopen = () => {};
  onclose = () => {};
  onmessage = (_: { data: string }) => {};

  constructor() {
    FakeSocket.latest = this;
  }

  send(text: string): void {
    this.sent.push(JSON.parse(text));
  }

  close(): void {
    this.readyState = 3;
    this.onclose();
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen();
  }

  receive(message: object): void {
    this.onmessage({ data: JSON.stringify(message) });
  }

  welcome(): void {
    this.receive({ type: "welcome", id: 0, route: "bukit-kopi" });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "http:", host: "test" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const sentBikes = ({ sent }: FakeSocket) => sent.map(({ type, bike }) => `${type} ${bike}`);

test("the room hears about another bike once", () => {
  const room = new Room("ABC234", profile, "bukit-kopi", "a1", events);
  const socket = FakeSocket.latest;
  socket.open();
  socket.welcome();
  room.changeProfile({ ...profile, bike: "kilat" });
  room.changeProfile({ ...profile, bike: "kilat" });
  expect(sentBikes(socket)).toEqual(["join matic", "profile kilat"]);
});

test("a bike chosen before the welcome is sent after it", () => {
  const room = new Room("ABC234", profile, "bukit-kopi", "a1", events);
  const socket = FakeSocket.latest;
  socket.open();
  room.changeProfile({ ...profile, bike: "kilat" });
  expect(sentBikes(socket)).toEqual(["join matic"]);
  socket.welcome();
  expect(sentBikes(socket)).toEqual(["join matic", "profile kilat"]);
});

test("a bike chosen without a connection comes along with the next join", () => {
  const room = new Room("ABC234", profile, "bukit-kopi", "a1", events);
  FakeSocket.latest.open();
  FakeSocket.latest.welcome();
  FakeSocket.latest.close();
  room.changeProfile({ ...profile, bike: "kilat" });
  vi.runOnlyPendingTimers();
  FakeSocket.latest.open();
  FakeSocket.latest.welcome();
  expect(sentBikes(FakeSocket.latest)).toEqual(["join kilat"]);
});

test("the roster tells which route the room is on", () => {
  const room = new Room("ABC234", profile, "bukit-kopi", "a1", events);
  const socket = FakeSocket.latest;
  socket.open();
  socket.welcome();
  room.changeRoute("puncak");
  expect(socket.sent.at(-1)).toEqual({ type: "route", route: "puncak" });
  const leader = { id: 0, isStandIn: false };
  socket.receive({ type: "roster", route: "puncak", leader, players: [] });
  expect(events.onRoster).toHaveBeenLastCalledWith([], 0, "puncak", leader);
});

test("only a rider who leaves for good says so", () => {
  const leaveWith = (how: "leave" | "disconnect") => {
    const room = new Room("ABC234", profile, "bukit-kopi", "a1", events);
    const socket = FakeSocket.latest;
    socket.open();
    socket.welcome();
    room[how]();
    expect(socket.readyState).toBe(3);
    return socket.sent.at(-1)!.type;
  };
  expect([leaveWith("leave"), leaveWith("disconnect")]).toEqual(["leave", "join"]);
});
