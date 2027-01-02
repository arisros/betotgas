export const CHANNEL = "squadline";

export type ByeReason = "left" | "replaced" | "closed";

export type FromServer =
  | { type: "hello"; version: number; slots: number }
  | { type: "slot"; kind: string; slot: number; member: string | null }
  | { type: "speaking"; member: string; isSpeaking: boolean }
  | { type: "bye"; reason: ByeReason };

export type ToServer = { type: "mute"; member: string; isMuted: boolean };

const KNOWN = new Set(["hello", "slot", "speaking", "bye"]);

/** Gives nothing for a message from a newer server that this version does not know. */
export function parse(text: unknown): FromServer | undefined {
  try {
    const message = JSON.parse(String(text));
    return KNOWN.has(message?.type) ? message : undefined;
  } catch {
    return undefined;
  }
}
