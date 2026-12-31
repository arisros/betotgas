const PROBLEMS: Record<string, string> = {
  NotAllowedError: "Mic belum diizinkan. Buka izin mikrofon di setelan browser.",
  NotFoundError: "Mic nggak ketemu di HP ini.",
  NotReadableError: "Mic lagi dipakai aplikasi lain.",
};

export function microphoneProblem(error: unknown): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  return PROBLEMS[name] ?? "Mic nggak bisa dinyalain.";
}

/** Asks the rider for permission the first time. */
export async function openMicrophone(): Promise<MediaStreamTrack> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  return stream.getAudioTracks()[0]!;
}
