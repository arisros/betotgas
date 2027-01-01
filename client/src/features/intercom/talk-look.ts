import type { Snapshot } from "./squadline/squadline";

export interface TalkLook {
  look: "waiting" | "failed" | "quiet" | "opening" | "live";
  label: string;
  /** Fits beside the controls while riding. */
  short: string;
}

export function talkLookOf({ status, isTalking }: Pick<Snapshot, "status" | "isTalking">, isAsking: boolean, way: "hold" | "press"): TalkLook {
  const isHold = way === "hold";
  if (isTalking) return { look: "live", label: isHold ? "Lo lagi ngomong" : "Mic nyala", short: "Mic nyala" };
  if (status === "off" || status === "failed") return { look: "failed", label: "Suara nggak nyambung", short: "Gagal" };
  if (status === "reconnecting") return { look: "waiting", label: "Suara putus, nyoba lagi...", short: "Nyoba lagi" };
  if (status === "connecting") return { look: "waiting", label: "Nyambungin suara...", short: "Nyambungin" };
  if (isAsking) return { look: "opening", label: "Bentar...", short: "Bentar" };
  return { look: "quiet", label: isHold ? "Tahan buat ngomong" : "Pencet buat ngomong", short: isHold ? "Tahan" : "Ngomong" };
}
