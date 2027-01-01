import type { Snapshot } from "./squadline/squadline";

export interface TalkLook {
  look: "waiting" | "failed" | "quiet" | "opening" | "live";
  label: string;
  /** Fits beside the controls while riding. */
  short: string;
  /** Connected, and the browser allowed the microphone. */
  isReady: boolean;
}

type Voice = Pick<Snapshot, "status" | "isTalking" | "microphone">;

export function talkLookOf(voice: Voice, isAsking: boolean, way: "hold" | "press"): TalkLook {
  return { ...wordsFor(voice, isAsking, way), isReady: voice.status === "on" && voice.microphone === "ready" };
}

function wordsFor({ status, isTalking }: Voice, isAsking: boolean, way: "hold" | "press"): Omit<TalkLook, "isReady"> {
  const isHold = way === "hold";
  if (isTalking) return { look: "live", label: isHold ? "Lo lagi ngomong" : "Mic nyala", short: "Mic nyala" };
  if (status === "off" || status === "failed") return { look: "failed", label: "Suara nggak nyambung", short: "Gagal" };
  if (status === "reconnecting") return { look: "waiting", label: "Suara putus, nyoba lagi...", short: "Nyoba lagi" };
  if (status === "connecting") return { look: "waiting", label: "Nyambungin suara...", short: "Nyambungin" };
  if (isAsking) return { look: "opening", label: "Bentar...", short: "Bentar" };
  return { look: "quiet", label: isHold ? "Tahan buat ngomong" : "Pencet buat ngomong", short: isHold ? "Tahan" : "Ngomong" };
}
