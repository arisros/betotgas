import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, slots } from "../../game/shell";
import { offerFor } from "./offer";
import { stayCurrent } from "./stay-current";

/** Only Chromium browsers have this event, so TypeScript does not know it. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

const installedWindow = matchMedia("(display-mode: standalone), (display-mode: fullscreen)");
const isInstalled = () => installedWindow.matches || ("standalone" in navigator && navigator.standalone === true);

let installPrompt: InstallPromptEvent | null = null;
let showOffer = () => {};

const setPrompt = (prompt: InstallPromptEvent | null) => {
  installPrompt = prompt;
  showOffer();
};

// The browser can send its prompt while the models still load, before any feature is mounted.
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  setPrompt(event as InstallPromptEvent);
});
window.addEventListener("appinstalled", () => setPrompt(null));

export default {
  mount(game) {
    const offer = build(`<button type="button" id="install-open" hidden>Pasang</button>`);
    const dialog = build<HTMLDialogElement>(`
      <dialog id="install" aria-labelledby="install-title">
        <h2 id="install-title">Pasang</h2>
        <ol>
          <li>Ketuk titik tiga di sebelah alamat web, terus <b>Bagikan</b>. Kalau ikon Bagikan udah kelihatan, langsung ketuk itu.</li>
          <li>Geser ke bawah, pilih <b>Tambah ke Layar Utama</b>.</li>
          <li>Kalau ada <b>Buka sebagai App Web</b>, nyalain. Terus ketuk <b>Tambah</b>.</li>
        </ol>
        <p>Habis itu main dari ikonnya. Nama sama motor lo diisi sekali lagi di sana.</p>
        <button type="button" id="install-close">Tutup</button>
      </dialog>`);
    const currentOffer = () => offerFor({
      isInstalled: isInstalled(),
      hasPrompt: installPrompt !== null,
      userAgent: navigator.userAgent,
      touchPoints: navigator.maxTouchPoints,
    });

    showOffer = () => (offer.hidden = currentOffer() === null);
    showOffer();
    installedWindow.addEventListener("change", showOffer);

    offer.addEventListener("click", () => {
      if (currentOffer() === "steps") {
        dialog.showModal();
        return;
      }
      const prompt = installPrompt;
      // A prompt works once. The browser sends a new one when it is ready to offer again.
      setPrompt(null);
      void prompt?.prompt();
    });
    find(dialog, "#install-close").addEventListener("click", () => dialog.close());
    slots.corner.append(offer);
    slots.screens.append(dialog);

    if (isInstalled()) stayCurrent(game);
  },
} satisfies Feature;
