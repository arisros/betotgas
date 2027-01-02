import type { RiderProfile } from "../../content/rider-profile";
import { saveProfile } from "../../game/profile";
import { build, find, slots } from "../../game/shell";
import { normalizeRoomCode } from "../../net/room";

const BAD_CODE = "Kode touring isinya 6 huruf atau angka, tanpa I, L, O, 0 dan 1.";

/** A small form that closes by itself once `take` accepts what is typed. `take` answers with a problem, or null. */
function createForm(id: string, title: string, field: string, submit: string) {
  const dialog = build<HTMLDialogElement>(`
    <dialog id="${id}" class="small-sheet" aria-labelledby="${id}-title">
      <form autocomplete="off" novalidate>
        <h2 id="${id}-title"></h2>
        ${field}
        <p role="alert"></p>
        <div class="sheet-buttons">
          <button type="button" class="cancel">Batal</button>
          <button type="submit" class="confirm"></button>
        </div>
      </form>
    </dialog>`);
  const input = find<HTMLInputElement>(dialog, "input");
  const problem = find(dialog, "[role=alert]");
  let take: (text: string) => string | null = () => null;
  find(dialog, "h2").textContent = title;
  find(dialog, ".confirm").textContent = submit;
  find(dialog, ".cancel").addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  find(dialog, "form").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = take(input.value);
    problem.textContent = text ?? "";
    if (text === null) dialog.close();
  });
  slots.screens.append(dialog);
  return (value: string, accept: typeof take) => {
    input.value = value;
    problem.textContent = "";
    take = accept;
    dialog.showModal();
    input.focus();
  };
}

/** Asks for the name of the rider, and goes on with `then` once there is one. */
export function createNameSheet(profile: RiderProfile) {
  const open = createForm(
    "name-sheet", "Nama lo",
    `<input id="rider-name" maxlength="12" aria-label="Nama lo" placeholder="Yang kelihatan di room" />`, "Simpan",
  );
  return (then: () => void) => open(profile.name, (text) => {
    const name = text.trim();
    if (!name) return "Isi dulu namanya, biar teman lo tahu ini siapa.";
    profile.name = name;
    saveProfile(profile);
    then();
    return null;
  });
}

export function createCodeSheet() {
  const open = createForm(
    "code-sheet", "Ikut Touring",
    `<label>Kode touring <input id="room-code" maxlength="8" placeholder="ABC234" autocapitalize="characters" spellcheck="false" /></label>`, "Ikut",
  );
  return (then: (roomCode: string) => void) => open("", (text) => {
    const roomCode = normalizeRoomCode(text);
    if (!roomCode) return BAD_CODE;
    then(roomCode);
    return null;
  });
}
