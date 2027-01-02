import type { FromServer, ToServer } from "./protocol";

/** `failed` means that the app's server refused. Everything else is tried again by itself. */
export type Status = "off" | "connecting" | "on" | "reconnecting" | "failed";

/** `ready` means that the person allowed it, also while it is closed between two turns. */
export type Microphone = "unasked" | "opening" | "ready" | MicrophoneProblem;
export type MicrophoneProblem = "denied" | "missing" | "busy";

export interface Snapshot {
  readonly status: Status;
  /** Why the status is `off` or `failed`, when that was not the app's own `close()`. */
  readonly reason: "left" | "replaced" | "refused" | null;
  readonly microphone: Microphone;
  /** True only while the others can really hear this person. */
  readonly isTalking: boolean;
  /** The browser wants a tap before it plays sound. Call `resume()` from one. */
  readonly isBlocked: boolean;
  /** Everyone in the room who speaks now, this person too. */
  readonly speaking: readonly string[];
  /** Who is heard in each slot. */
  readonly slots: readonly (string | null)[];
  readonly muted: readonly string[];
}

export interface State extends Snapshot {
  readonly wantsToTalk: boolean;
  readonly isOpen: boolean;
  readonly isWaiting: boolean;
  readonly hasHello: boolean;
  readonly tries: number;
}

export type Happening =
  | { type: "listen" | "close" | "disconnect" | "connected" | "lost" | "refused" | "waited" | "nudged" | "helloMissing" }
  | { type: "talk" | "hush" | "opened" | "ended" | "paused" }
  | { type: "notOpened"; problem: MicrophoneProblem }
  | { type: "blocked"; isBlocked: boolean }
  | { type: "mute"; member: string; isMuted: boolean }
  | { type: "message"; message: FromServer };

export type Effect =
  | { do: "connect" | "disconnect" | "expectHello" }
  | { do: "openMicrophone" | "closeMicrophoneSoon" | "closeMicrophone" | "startSending" | "stopSending" }
  | { do: "wait"; ms: number }
  | { do: "tell"; message: ToServer };

const WAITS = [0, 500, 1000, 2000, 4000, 8000];

export const START: State = {
  status: "off", reason: null, microphone: "unasked", isTalking: false, isBlocked: false,
  speaking: [], slots: [], muted: [],
  wantsToTalk: false, isOpen: false, isWaiting: false, hasHello: false, tries: 0,
};

type Step = [State, Effect[]];
const NOBODY = { speaking: [], slots: [], hasHello: false } as const;

export function next(state: State, happening: Happening): Step {
  const [after, effects] = step(state, happening);
  const isTalking = after.wantsToTalk && after.isOpen && after.status === "on";
  if (isTalking === after.isTalking) return [after, effects];
  return [{ ...after, isTalking }, [...effects, { do: isTalking ? "startSending" : "stopSending" }]];
}

function step(state: State, happening: Happening): Step {
  const isRunning = state.status !== "off" && state.status !== "failed";
  switch (happening.type) {
    case "listen":
      return isRunning ? [state, []] : [{ ...state, status: "connecting", reason: null, tries: 0 }, [{ do: "connect" }]];
    case "close":
      return stop(state, "off", null);
    case "disconnect":
      return isRunning ? hangUp(state, null) : [state, []];
    case "refused":
      return isRunning ? stop(state, "failed", "refused") : [state, []];
    case "connected":
      return isRunning ? [{ ...state, status: "on" }, [{ do: "expectHello" }]] : [state, []];
    case "helloMissing":
      return state.status === "on" && !state.hasHello ? retry(state) : [state, []];
    case "lost":
      return isRunning && !state.isWaiting ? retry(state) : [state, []];
    case "waited":
      return state.isWaiting ? [{ ...state, isWaiting: false }, [{ do: "connect" }]] : [state, []];
    case "nudged":
      return state.isWaiting ? [{ ...state, isWaiting: false, tries: 0 }, [{ do: "connect" }]] : [state, []];
    case "message":
      return isRunning ? hear(state, happening.message) : [state, []];
    case "talk": {
      const [listening, effects] = isRunning ? ([state, []] as Step) : step(state, { type: "listen" });
      const wanting = { ...listening, wantsToTalk: true };
      if (state.isOpen || state.microphone === "opening") return [wanting, effects];
      return [{ ...wanting, microphone: "opening" }, [...effects, { do: "openMicrophone" }]];
    }
    case "hush":
      return [{ ...state, wantsToTalk: false }, state.isOpen ? [{ do: "closeMicrophoneSoon" }] : []];
    case "opened":
      return [{ ...state, microphone: "ready", isOpen: true }, state.wantsToTalk ? [] : [{ do: "closeMicrophoneSoon" }]];
    case "notOpened":
      return [{ ...state, microphone: happening.problem, isOpen: false, wantsToTalk: false }, []];
    case "ended":
      if (!state.isOpen) return [state, []];
      if (!state.wantsToTalk) return [{ ...state, isOpen: false }, []];
      return [{ ...state, isOpen: false, microphone: "opening" }, [{ do: "openMicrophone" }]];
    case "paused":
      return state.isOpen && !state.wantsToTalk ? [{ ...state, isOpen: false }, [{ do: "closeMicrophone" }]] : [state, []];
    case "blocked":
      return [{ ...state, isBlocked: happening.isBlocked }, []];
    case "mute": {
      const { member, isMuted } = happening;
      if (state.muted.includes(member) === isMuted) return [state, []];
      const muted = isMuted ? [...state.muted, member] : state.muted.filter((other) => other !== member);
      return [{ ...state, muted }, state.hasHello ? [{ do: "tell", message: { type: "mute", member, isMuted } }] : []];
    }
  }
}

function hear(state: State, message: FromServer): Step {
  switch (message.type) {
    case "hello": {
      const slots = new Array<string | null>(message.slots).fill(null);
      const mutes = state.muted.map((member): Effect => ({ do: "tell", message: { type: "mute", member, isMuted: true } }));
      return [{ ...state, hasHello: true, tries: 0, slots }, mutes];
    }
    case "slot":
      if (message.kind !== "audio") return [state, []];
      return [{ ...state, slots: state.slots.map((member, slot) => (slot === message.slot ? message.member : member)) }, []];
    case "speaking": {
      const others = state.speaking.filter((member) => member !== message.member);
      return [{ ...state, speaking: message.isSpeaking ? [...others, message.member] : others }, []];
    }
    case "bye":
      if (message.reason === "closed") return retry({ ...state, tries: Math.max(state.tries, 2) });
      return hangUp(state, message.reason);
  }
}

function retry(state: State): Step {
  const ms = WAITS[Math.min(state.tries, WAITS.length - 1)]!;
  const waiting = { ...state, ...NOBODY, status: "reconnecting", isWaiting: true, tries: state.tries + 1 } as const;
  return [waiting, [{ do: "disconnect" }, { do: "wait", ms }]];
}

/** The microphone stays open for as long as the app keeps it between two turns. */
function hangUp(state: State, reason: Snapshot["reason"]): Step {
  const silent = { ...state, ...NOBODY, status: "off", reason, isWaiting: false, wantsToTalk: false, isBlocked: false } as const;
  return [silent, [{ do: "disconnect" }, ...(state.isOpen ? [{ do: "closeMicrophoneSoon" } as const] : [])]];
}

function stop(state: State, status: "off" | "failed", reason: Snapshot["reason"]): Step {
  const stopped = { ...state, ...NOBODY, status, reason, isWaiting: false, wantsToTalk: false, isOpen: false, isBlocked: false };
  const microphone = state.microphone === "opening" ? "unasked" : state.microphone;
  return [{ ...stopped, microphone }, [{ do: "disconnect" }, { do: "closeMicrophone" }]];
}
