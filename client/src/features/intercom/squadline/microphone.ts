import type { MicrophoneProblem } from "./state";

const PROBLEMS: Record<string, MicrophoneProblem> = {
  NotAllowedError: "denied",
  SecurityError: "denied",
  NotFoundError: "missing",
  OverconstrainedError: "missing",
};

export function problemOf(error: unknown): MicrophoneProblem {
  return PROBLEMS[(error as Error | undefined)?.name ?? ""] ?? "busy";
}

interface AudioSession {
  type: string;
}
const audioSession = () => (navigator as Navigator & { audioSession?: AudioSession }).audioSession;

let before: string | undefined;

/** An iPhone refuses the microphone while the page is set to only play. */
function allowRecording(): void {
  const session = audioSession();
  if (!session || session.type === "auto" || session.type === "play-and-record") return;
  before = session.type;
  session.type = "auto";
}

/** Gives the page back the kind of sound it had chosen. Without a microphone, "auto" follows the silent switch of an iPhone. */
export function restoreSound(): void {
  const session = audioSession();
  if (session && before !== undefined) session.type = before;
  before = undefined;
}

export async function openMicrophone(): Promise<MediaStreamTrack> {
  if (!navigator.mediaDevices) throw new DOMException("the page is not secure", "NotAllowedError");
  allowRecording();
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const stream = await navigator.mediaDevices.getUserMedia({ audio });
  return stream.getAudioTracks()[0]!;
}
