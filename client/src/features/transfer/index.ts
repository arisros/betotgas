import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, slots } from "../../game/shell";
import type { Failure } from "../../net/progress";

const CODE_LENGTH = 8;
const MOVED_CHECK_MS = 5000;
const FAILURES: Record<Failure, string> = {
  offline: "Belum nyambung ke server. Coba lagi bentar.",
  off: "Server ini belum bisa mindahin progress.",
  too_many: "Kebanyakan nyoba. Tunggu 10 menit, terus coba lagi.",
  moved: "Progress di HP ini udah pindah ke HP lain.",
  refused: "Server nolak progress dari HP ini.",
};
const BAD_CODE = "Kodenya salah atau udah kedaluwarsa. Bikin kode baru di HP lama.";

export default {
  /** Switch it on together with the first feature that saves progress. */
  isOffByDefault: true,
  mount(game) {
    const { progress } = game;
    const open = build(`<button type="button" id="transfer-open"></button>`);
    const dialog = build<HTMLDialogElement>(`
      <dialog id="transfer" aria-labelledby="transfer-title">
        <h2 id="transfer-title">Pindah HP</h2>
        <section id="transfer-moved">
          <p>Progress lo udah pindah ke HP lain. Salinannya masih ada di sini, tapi nggak kesimpan lagi ke server.</p>
          <button type="button" id="transfer-start-over">Pakai salinan ini</button>
        </section>
        <section id="transfer-give">
          <p>Dari HP ini ke HP baru:</p>
          <button type="button" id="transfer-create" class="primary">Bikin kode</button>
          <output id="transfer-code"></output>
          <p id="transfer-hint"></p>
        </section>
        <form id="transfer-take" autocomplete="off">
          <label for="transfer-input">Punya kode dari HP lama?</label>
          <input id="transfer-input" maxlength="12" placeholder="K7M2 PQ9X" autocapitalize="characters" spellcheck="false" />
          <button type="submit">Ambil progress</button>
        </form>
        <section id="transfer-confirm">
          <p>Progress yang ada di HP ini bakal ketimpa dan nggak bisa balik. Lanjut?</p>
          <button type="button" id="transfer-replace" class="primary">Timpa progress</button>
          <button type="button" id="transfer-cancel">Batal</button>
        </section>
        <p id="transfer-message" role="status"></p>
        <button type="button" id="transfer-close">Tutup</button>
      </dialog>`);
    const part = <T extends HTMLElement = HTMLElement>(name: string) => find<T>(dialog, `#transfer-${name}`);
    const input = part<HTMLInputElement>("input");
    const say = (text: string) => (part("message").textContent = text);
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let movedCheck: ReturnType<typeof setInterval> | undefined;

    const hideCode = () => {
      clearTimeout(expiry);
      clearInterval(movedCheck);
      part("code").textContent = part("hint").textContent = "";
      part("create").hidden = false;
    };

    const show = (isConfirming = false) => {
      const hasMoved = progress.state === "moved";
      part("moved").hidden = !hasMoved || isConfirming;
      part("give").hidden = hasMoved || isConfirming || progress.isEmpty;
      part("take").hidden = isConfirming;
      part("confirm").hidden = !isConfirming;
    };

    const whileBusy = async (work: () => Promise<void>) => {
      const buttons = [...dialog.querySelectorAll<HTMLButtonElement>("button:not(#transfer-close)")];
      for (const button of buttons) button.disabled = true;
      say("Bentar...");
      await work();
      for (const button of buttons) button.disabled = false;
    };

    const createCode = () => whileBusy(async () => {
      const made = await progress.createCode();
      show();
      if (typeof made === "string") {
        say(made === "empty" ? "Belum ada progress buat dipindahin." : FAILURES[made]);
        return;
      }
      say("");
      part("create").hidden = true;
      part("code").textContent = `${made.code.slice(0, 4)} ${made.code.slice(4)}`;
      part("hint").textContent = `Buka game di HP baru, pilih Pindah HP, terus masukin kode ini. Berlaku ${Math.round(made.expiresInSeconds / 60)} menit.`;
      expiry = setTimeout(() => {
        hideCode();
        say("Kodenya udah kedaluwarsa.");
      }, made.expiresInSeconds * 1000);
      movedCheck = setInterval(() => void progress.sync(), MOVED_CHECK_MS);
    });

    const claim = () => whileBusy(async () => {
      const result = await progress.claim(input.value);
      show();
      if (result !== "claimed") {
        say(result === "bad_code" ? BAD_CODE : FAILURES[result]);
        return;
      }
      input.value = "";
      hideCode();
      say("Beres, progress lo udah di HP ini.");
    });

    open.addEventListener("click", () => {
      say("");
      show();
      dialog.showModal();
    });
    dialog.addEventListener("close", hideCode);
    part("close").addEventListener("click", () => dialog.close());
    part("create").addEventListener("click", createCode);
    part("take").addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.replace(/[^a-z0-9]/gi, "").length !== CODE_LENGTH) {
        say(`Kodenya ${CODE_LENGTH} huruf atau angka.`);
        return;
      }
      say("");
      if (progress.isEmpty) void claim();
      else show(true);
    });
    part("replace").addEventListener("click", claim);
    part("cancel").addEventListener("click", () => show());
    part("start-over").addEventListener("click", () => {
      progress.startOver();
      say("Oke, salinan ini kesimpan sebagai progress baru.");
      show();
    });

    progress.watchState((state) => {
      open.textContent = state === "moved" ? "Progress udah pindah HP" : "Pindah HP";
      open.classList.toggle("has-moved", state === "moved");
      if (state !== "moved" || !dialog.open) return;
      hideCode();
      say("");
      show();
    });
    slots.corner.append(open);
    slots.screens.append(dialog);
  },
} satisfies Feature;
