import { expect, test } from "vitest";
import { ANSWER_WAIT_MS, Calls, FORGET_AFTER_MS, type Line, MAX_ATTEMPTS, MAX_FRIENDS, needsLine } from "./calls";
import type { Description } from "./signals";

const QUIET = { isTalking: false, isListening: true };
const TALKING = { isTalking: true, isListening: true };
const MICROPHONE = {} as MediaStreamTrack;
const settle = () => new Promise((resolve) => setTimeout(resolve));

function phone(me: string) {
  const sent: Description[] = [];
  const unreachable: string[] = [];
  const lines: { microphone: MediaStreamTrack | null; isAudible: boolean; isOpen: boolean; accepted: string; report: (state: "connected" | "failed") => void }[] = [];
  const calls = new Calls(me, {
    openLine(report): Line {
      const line = { microphone: null as MediaStreamTrack | null, isAudible: true, isOpen: true, accepted: "", report };
      lines.push(line);
      return {
        offer: async () => `offer of ${me}`,
        answer: async (sdp) => `answer to ${sdp}`,
        accept: async (sdp) => void (line.accepted = sdp),
        setMicrophone: (track) => (line.microphone = track),
        setAudible: (isAudible) => (line.isAudible = isAudible),
        close: () => (line.isOpen = false),
      };
    },
    send: (description) => sent.push(description),
    onUnreachable: (name) => unreachable.push(name),
  });
  return { me, calls, sent, lines, unreachable };
}

const presence = (me: string, wishes = QUIET) => ({ me, name: me.toUpperCase(), ...wishes });

test("a line is needed when one talks and the other listens", () => {
  expect(needsLine(QUIET, QUIET)).toBe(false);
  expect(needsLine(TALKING, QUIET)).toBe(true);
  expect(needsLine(QUIET, TALKING)).toBe(true);
  expect(needsLine({ isTalking: false, isListening: false }, TALKING)).toBe(false);
  expect(needsLine({ isTalking: true, isListening: false }, QUIET)).toBe(true);
  expect(needsLine({ isTalking: false, isListening: false }, { isTalking: true, isListening: false })).toBe(false);
});

test("nothing connects while every mic is off", async () => {
  const a = phone("a");
  a.calls.meet(presence("b"), 0);
  a.calls.update(5000);
  await settle();
  expect(a.lines).toHaveLength(0);
});

test.each(["a", "b"])("one offer and one answer connect both phones when %s talks", async (talker) => {
  const a = phone("a");
  const b = phone("b");
  for (const { me, calls } of [a, b]) if (me === talker) calls.setOwn(TALKING, MICROPHONE, 0);
  a.calls.meet(presence("b", talker === "b" ? TALKING : QUIET), 0);
  b.calls.meet(presence("a", talker === "a" ? TALKING : QUIET), 0);
  await settle();
  expect(b.sent).toEqual([]);
  expect(a.sent.map(({ kind, to }) => [kind, to])).toEqual([["offer", "b"]]);
  await b.calls.receive(a.sent[0]!);
  await a.calls.receive(b.sent[0]!);
  expect(a.lines.map(({ accepted }) => accepted)).toEqual(["answer to offer of a"]);
  expect((talker === "a" ? a : b).lines[0]!.microphone).toBe(MICROPHONE);
  expect((talker === "a" ? b : a).lines[0]!.microphone).toBeNull();
});

test("a connected line stays open when the mic goes off, without a microphone on it", async () => {
  const a = phone("a");
  a.calls.setOwn(TALKING, MICROPHONE, 0);
  a.calls.meet(presence("b"), 0);
  await settle();
  a.lines[0]!.report("connected");
  a.calls.setOwn(QUIET, null, 1000);
  expect(a.lines).toHaveLength(1);
  expect(a.lines[0]).toMatchObject({ isOpen: true, microphone: null });
});

test("a call without an answer is tried again, and then the rider hears about it once", async () => {
  const a = phone("a");
  a.calls.setOwn(TALKING, MICROPHONE, 0);
  for (let now = 0; now <= ANSWER_WAIT_MS * (MAX_ATTEMPTS + 3); now += 3000) {
    a.calls.meet(presence("b"), now);
    await settle();
  }
  expect(a.sent.map(({ call }) => call)).toEqual([1, 2, 3, 4]);
  expect(a.unreachable).toEqual(["B"]);
  expect(a.lines.every(({ isOpen }) => !isOpen)).toBe(true);
});

test("a line that breaks is opened again", async () => {
  const a = phone("a");
  a.calls.setOwn(TALKING, MICROPHONE, 0);
  a.calls.meet(presence("b"), 0);
  await settle();
  a.lines[0]!.report("connected");
  a.lines[0]!.report("failed");
  a.calls.meet(presence("b"), ANSWER_WAIT_MS + 1);
  await settle();
  expect(a.lines.map(({ isOpen }) => isOpen)).toEqual([false, true]);
});

test("a late answer and an old offer are ignored", async () => {
  const a = phone("a");
  a.calls.setOwn(TALKING, MICROPHONE, 0);
  a.calls.meet(presence("b"), 0);
  await a.calls.receive({ me: "b", to: "a", kind: "answer", call: 9, sdp: "late" });
  expect(a.lines[0]!.accepted).toBe("");
  const b = phone("b");
  b.calls.meet(presence("a", TALKING), 0);
  const offer: Description = { me: "a", to: "b", kind: "offer", call: 2, sdp: "x" };
  await b.calls.receive(offer);
  await b.calls.receive({ ...offer, call: 1 });
  expect(b.lines).toHaveLength(1);
});

test("a rider who went silent is forgotten and their line closed", async () => {
  const a = phone("a");
  a.calls.meet(presence("b", TALKING), 0);
  await settle();
  expect(a.calls.talking).toEqual(["B"]);
  a.calls.update(FORGET_AFTER_MS + 1);
  expect(a.calls.talking).toEqual([]);
  expect(a.lines[0]!.isOpen).toBe(false);
});

test("made up riders cannot open lines without end", () => {
  const a = phone("a");
  for (let index = 0; index < 100; index++) a.calls.meet(presence(`b${index}`, TALKING), 0);
  expect(a.lines).toHaveLength(MAX_FRIENDS);
});
