import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VisitReport } from "./visit";

class FakeSocket {
  static readonly OPEN = 1;
  static opened: FakeSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: Record<string, unknown>[] = [];

  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }

  send(text: string): void {
    this.sent.push(JSON.parse(text));
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  welcome(): void {
    this.open();
    this.onmessage?.();
  }

  drop(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}

const RIDE = { route: "puncak", bike: "matic", name: "Aris", body: "male", room: null };
const newest = () => FakeSocket.opened.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.opened = [];
  const stored = new Map<string, string>();
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "https:", host: "game.test" });
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a phone keeps its visitor key, and every page load is a new visit", () => {
  const hellos = [new VisitReport(), new VisitReport()].map((_, index) => {
    const socket = FakeSocket.opened[index]!;
    socket.open();
    return socket.sent[0]!;
  });
  expect(newest().url).toBe("wss://game.test/ws/visit");
  expect(hellos[0]).toMatchObject({ type: "hello", version: 1, resumed: false });
  expect(hellos[0]!.visitor).toMatch(/^[0-9a-f]{32}$/);
  expect(hellos[1]!.visitor).toBe(hellos[0]!.visitor);
  expect(hellos[1]!.page).not.toBe(hellos[0]!.page);
});

test("what happened before the server welcomed this phone is told afterwards as new", () => {
  const report = new VisitReport();
  report.startRide(RIDE);
  report.error("broken");
  newest().open();
  expect(newest().sent).toHaveLength(1);
  newest().drop();
  vi.advanceTimersByTime(2000);
  newest().welcome();
  const [hello, ride, error] = newest().sent;
  expect(hello).toMatchObject({ resumed: false });
  expect(ride).toEqual({ type: "ride", ...RIDE, number: 1, seconds: 2, crashes: 0, finished: false, resumed: false });
  expect(error).toEqual({ type: "error", message: "broken" });
});

test("after a lost connection the same ride goes on, and nothing is told twice", () => {
  const report = new VisitReport();
  newest().welcome();
  report.startRide(RIDE);
  report.error("broken");
  report.crash();
  const { page } = newest().sent[0]!;
  newest().drop();
  report.crash();
  report.finish();
  vi.advanceTimersByTime(2000);
  newest().welcome();
  expect(newest().sent).toHaveLength(2);
  expect(newest().sent[0]).toMatchObject({ page, resumed: true });
  expect(newest().sent[1]).toMatchObject({ number: 1, crashes: 2, finished: true, resumed: true });

  newest().drop();
  report.startRide(RIDE);
  vi.advanceTimersByTime(2000);
  newest().welcome();
  expect(newest().sent[1]).toMatchObject({ number: 2, crashes: 0, finished: false, resumed: false });
});

test("each ride gets the next number, and the menu ends it once", () => {
  const report = new VisitReport();
  newest().welcome();
  report.startRide(RIDE);
  report.crash();
  report.returnToMenu();
  report.returnToMenu();
  report.startRide({ ...RIDE, room: "ABC234" });
  expect(newest().sent.slice(1).map(({ type }) => type)).toEqual(["ride", "crash", "menu", "ride"]);
  expect(newest().sent.at(-1)).toMatchObject({ number: 2, room: "ABC234" });
});

test("a repeating error is told once, and only a few different ones are", () => {
  const report = new VisitReport();
  newest().welcome();
  for (let frame = 0; frame < 100; frame++) report.error("x".repeat(300));
  for (let kind = 0; kind < 100; kind++) report.error(`kind ${kind}`);
  const errors = newest().sent.filter(({ type }) => type === "error");
  expect(errors).toHaveLength(5);
  expect(errors[0]!.message).toHaveLength(200);
});

test("a server that stays away is asked less and less often", () => {
  new VisitReport();
  for (let attempt = 0; attempt < 10; attempt++) {
    newest().drop();
    vi.advanceTimersByTime(60_000);
  }
  const before = FakeSocket.opened.length;
  newest().drop();
  vi.advanceTimersByTime(59_000);
  expect(FakeSocket.opened).toHaveLength(before);
  vi.advanceTimersByTime(1000);
  expect(FakeSocket.opened).toHaveLength(before + 1);
});
