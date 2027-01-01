import { describe, expect, it } from "vitest";
import { START, next, type Effect, type Happening, type State } from "./state";

const hello: Happening = { type: "message", message: { type: "hello", version: 1, slots: 2 } };
type Input = Happening | Exclude<Happening["type"], "mute" | "message" | "notOpened" | "blocked">;

function after(...happenings: Input[]): State & { did: string[]; effects: Effect[] } {
  let state = START;
  let effects: Effect[] = [];
  for (const happening of happenings) {
    [state, effects] = next(state, typeof happening === "string" ? ({ type: happening } as Happening) : happening);
  }
  return { ...state, effects, did: effects.map((effect) => effect.do) };
}

describe("connecting", () => {
  it("listens without the microphone", () => {
    expect(after("listen")).toMatchObject({ status: "connecting", microphone: "unasked", did: ["connect"] });
    expect(after("listen", "listen").did).toEqual([]);
    expect(after("listen", "connected", hello)).toMatchObject({ status: "on", slots: [null, null], tries: 0 });
  });

  it("tries again at once, then with growing waits, and starts over once it worked", () => {
    const waits: unknown[] = [];
    let state = after("listen") as State;
    for (let count = 0; count < 8; count++) {
      const [lost, effects] = next(state, { type: "lost" });
      waits.push(effects.find((effect) => effect.do === "wait"));
      expect(effects[0]).toEqual({ do: "disconnect" });
      [state] = next(lost, { type: "waited" });
    }
    expect(waits.map((wait) => (wait as { ms: number }).ms)).toEqual([0, 500, 1000, 2000, 4000, 8000, 8000, 8000]);
    for (const happening of [{ type: "connected" }, hello] as Happening[]) [state] = next(state, happening);
    expect(state.tries).toBe(0);
  });

  it("does not connect twice when several things go wrong together", () => {
    expect(after("listen", "lost", "lost").did).toEqual([]);
    expect(after("listen", "lost", "nudged").did).toEqual(["connect"]);
    expect(after("listen", "lost", "nudged", "waited").did).toEqual([]);
    expect(after("listen", "nudged").did).toEqual([]);
  });

  it("joins again when hello never comes", () => {
    expect(after("listen", "connected").did).toEqual(["expectHello"]);
    expect(after("listen", "connected", "helloMissing")).toMatchObject({ status: "reconnecting", did: ["disconnect", "wait"] });
    expect(after("listen", "connected", hello, "helloMissing").did).toEqual([]);
  });

  it("stops for good when the app's server refuses", () => {
    expect(after("listen", "refused")).toMatchObject({ status: "failed", reason: "refused", did: ["disconnect", "closeMicrophone"] });
    expect(after("listen", "refused", "lost", "waited", "nudged", "connected").status).toBe("failed");
    expect(after("listen", "refused", "listen")).toMatchObject({ status: "connecting", reason: null });
  });

  it.each([["left"], ["replaced"]] as const)("does not fight when the server says %s", (reason) => {
    const bye: Happening = { type: "message", message: { type: "bye", reason } };
    expect(after("listen", "connected", hello, bye)).toMatchObject({ status: "off", reason, slots: [], did: ["disconnect"] });
    expect(after("talk", "opened", "connected", hello, bye)).toMatchObject({
      status: "off", isTalking: false, wantsToTalk: false, did: ["disconnect", "closeMicrophoneSoon", "stopSending"],
    });
  });

  it("comes back later when the server stops", () => {
    const bye: Happening = { type: "message", message: { type: "bye", reason: "closed" } };
    expect(after("listen", "connected", hello, bye).effects).toEqual([{ do: "disconnect" }, { do: "wait", ms: 1000 }]);
  });
});

describe("talking", () => {
  it("asks for the microphone at the first press, and sends once both sides are ready", () => {
    expect(after("talk")).toMatchObject({ microphone: "opening", isTalking: false, did: ["connect", "openMicrophone"] });
    expect(after("talk", "opened")).toMatchObject({ microphone: "ready", isTalking: false, did: [] });
    expect(after("talk", "opened", "connected")).toMatchObject({ isTalking: true, did: ["expectHello", "startSending"] });
    expect(after("listen", "connected", "talk", "opened")).toMatchObject({ isTalking: true, did: ["startSending"] });
  });

  it("does not talk when the button was let go while the question was open", () => {
    expect(after("listen", "connected", "talk", "hush", "opened")).toMatchObject({ isTalking: false, did: ["closeMicrophoneSoon"] });
    expect(after("listen", "connected", "talk", "hush", "talk").did).toEqual([]);
  });

  it("keeps the microphone open for a while between two turns", () => {
    const turn = ["listen", "connected", "talk", "opened", "hush"] as const;
    expect(after(...turn)).toMatchObject({ isTalking: false, did: ["closeMicrophoneSoon", "stopSending"] });
    expect(after(...turn, "talk")).toMatchObject({ isTalking: true, did: ["startSending"] });
    expect(after(...turn, "talk", "paused").did).toEqual([]);
    expect(after(...turn, "paused")).toMatchObject({ microphone: "ready", isOpen: false, did: ["closeMicrophone"] });
    expect(after(...turn, "paused", "talk").did).toEqual(["openMicrophone"]);
  });

  it.each([["denied"], ["missing"], ["busy"]] as const)("goes on listening when the microphone is %s, and asks again at the next press", (problem) => {
    const refused = ["listen", "connected", hello, "talk", { type: "notOpened", problem }] as const;
    expect(after(...refused)).toMatchObject({ status: "on", microphone: problem, wantsToTalk: false, isTalking: false });
    expect(after(...refused, "talk")).toMatchObject({ microphone: "opening", did: ["openMicrophone"] });
    expect(after(...refused, "opened")).toMatchObject({ microphone: "ready", isTalking: false });
  });

  it("goes on talking after the connection was replaced", () => {
    const talking = ["listen", "connected", hello, "talk", "opened"] as const;
    expect(after(...talking, "lost")).toMatchObject({ isTalking: false, wantsToTalk: true });
    expect(after(...talking, "lost", "waited", "connected").did).toEqual(["expectHello", "startSending"]);
  });

  it("opens the microphone again when a phone call took it away", () => {
    expect(after("listen", "connected", "talk", "opened", "ended")).toMatchObject({ microphone: "opening", did: ["openMicrophone", "stopSending"] });
    expect(after("listen", "connected", "talk", "opened", "hush", "ended").did).toEqual([]);
  });

  it("ends everything at close", () => {
    const closed = after("listen", "connected", hello, "talk", "opened", "close");
    expect(closed).toMatchObject({ status: "off", reason: null, isTalking: false, wantsToTalk: false, isOpen: false });
    expect(closed.did).toEqual(["disconnect", "closeMicrophone", "stopSending"]);
    expect(after("talk", "close").microphone).toBe("unasked");
  });
});

describe("the room", () => {
  const say = (message: object) => ({ type: "message", message }) as Happening;
  const on = ["listen", "connected", hello] as const;

  it("knows who speaks and in which slot", () => {
    const heard = after(...on, say({ type: "speaking", member: "a", isSpeaking: true }), say({ type: "slot", kind: "audio", slot: 1, member: "a" }));
    expect(heard).toMatchObject({ speaking: ["a"], slots: [null, "a"] });
    expect(after(...on, say({ type: "speaking", member: "a", isSpeaking: true }), say({ type: "speaking", member: "a", isSpeaking: true })).speaking).toEqual(["a"]);
    expect(after(...on, say({ type: "speaking", member: "a", isSpeaking: true }), "lost")).toMatchObject({ speaking: [], slots: [] });
    expect(after(...on, say({ type: "slot", kind: "video", slot: 1, member: "a" })).slots).toEqual([null, null]);
  });

  it("tells mutes at once, and again to a new connection", () => {
    const mute: Happening = { type: "mute", member: "a", isMuted: true };
    const told = [{ do: "tell", message: mute }];
    expect(after(...on, mute)).toMatchObject({ muted: ["a"], effects: told });
    expect(after(...on, mute, mute).did).toEqual([]);
    expect(after(mute).did).toEqual([]);
    expect(after(mute, ...on).effects).toEqual(told);
    expect(after(mute, { ...mute, isMuted: false }, ...on)).toMatchObject({ muted: [], did: [] });
  });
});
