import { build, find } from "../../game/shell";
import type { MicrophoneProblem } from "./squadline/squadline";

/** Chrome's own button, which can ask again after a refusal. */
interface MicrophoneElement extends HTMLElement {
  readonly track: MediaStreamTrack | null;
  setConstraints?(constraints: MediaTrackConstraints): void;
}

interface HelpEvents {
  onRetry(): void;
  onMicrophone(stream: MediaStream): void;
}

const isApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function stepsToAllow(): string {
  if (/CriOS/.test(navigator.userAgent)) return "Kalau nggak ditanya lagi: buka Setelan iPhone, Chrome, terus nyalain Mikrofon.";
  if (isApple) return "Kalau nggak ditanya lagi: pencet tombol di samping alamat, Pengaturan Situs Web, terus Mikrofon jadi Tanya.";
  return "Pencet ikon di samping alamat, buka Izin, terus izinin mikrofon.";
}

const TEXTS: Record<MicrophoneProblem, { title: string; steps: string; button: string }> = {
  denied: { title: "Mikrofon belum diizinin", steps: stepsToAllow(), button: isApple ? "Muat ulang" : "Coba lagi" },
  missing: { title: "Mikrofon nggak ketemu", steps: "Colok atau sambungin headset lo, terus coba lagi.", button: "Coba lagi" },
  busy: { title: "Mikrofon nggak mau nyala", steps: "Mungkin lagi dipakai telepon atau aplikasi lain.", button: "Coba lagi" },
};

/** Says what is wrong with the microphone and how to get the browser's question back. */
export function createMicrophoneHelp({ onRetry, onMicrophone }: HelpEvents) {
  const root = build(`
    <section id="intercom-help" hidden>
      <h3></h3>
      <p>Lo tetap bisa denger yang lain. <span></span></p>
      <div></div>
      <button type="button"></button>
    </section>`);
  let shown: MicrophoneProblem | null = null;
  find(root, "button").addEventListener("click", () => (shown === "denied" && isApple ? location.reload() : onRetry()));

  return {
    root,
    show(problem: MicrophoneProblem | null): void {
      if (problem === shown) return;
      shown = problem;
      root.hidden = problem === null;
      const place = find(root, "div");
      place.replaceChildren();
      if (problem === null) return;
      const { title, steps, button } = TEXTS[problem];
      find(root, "h3").textContent = title;
      find(root, "span").textContent = steps;
      find(root, "button").textContent = button;
      if (problem !== "denied" || !("HTMLMicrophoneElement" in window)) return;
      const element = document.createElement("microphone") as MicrophoneElement;
      element.setConstraints?.({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      element.addEventListener("track", () => element.track && onMicrophone(new MediaStream([element.track])));
      place.append(element);
    },
  };
}
