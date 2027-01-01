import { build, find, icon, MICROPHONE } from "../../game/shell";
import type { RosterEntry } from "../../net/room";
import { muteKey } from "./voices";

interface SheetState {
  roster: readonly RosterEntry[];
  ownId: number | null;
  status: string;
  speaking: ReadonlySet<number>;
  inVoice: ReadonlySet<number>;
  muted: ReadonlySet<string>;
}

/** Who is in the voice of the room, with a mute for each. `help` stands above the list. */
export function createSheet(help: HTMLElement, onMute: (rider: RosterEntry) => void) {
  const root = build<HTMLDialogElement>(`
    <dialog id="intercom" aria-labelledby="intercom-title">
      <header>
        <h2 id="intercom-title">Obrolan</h2>
        <button type="button" class="primary">Beres</button>
      </header>
      <p role="status"></p>
      <ol></ol>
      <small>Ada tanda mik di samping nama: udah nyambung ke obrolan.</small>
      <small>Suara lewat server kita dan nggak direkam.</small>
    </dialog>`);
  find(root, "p").after(help);
  // Escape closes this sheet and must not also end the pause behind it.
  root.addEventListener("keydown", (event) => event.stopPropagation());
  find(root, "header button").addEventListener("click", () => root.close());
  const list = find(root, "ol");
  let listed = "";

  return {
    root,
    show({ roster, ownId, status, speaking, inVoice, muted }: SheetState): void {
      find(root, "p").textContent = status;
      const riders = roster.filter(({ id }) => id !== ownId);
      const wanted = JSON.stringify([riders.map(({ id, name, color }) => [id, name, color]), [...muted]]);
      if (wanted !== listed) {
        listed = wanted;
        list.replaceChildren(...riders.map((rider) => {
          const row = build(`<li><i></i>${icon(MICROPHONE)}<span></span><button type="button"></button></li>`);
          const isMuted = muted.has(muteKey(rider));
          row.style.setProperty("--color", rider.color);
          row.classList.toggle("is-muted", isMuted);
          find(row, "span").textContent = rider.name;
          const button = find(row, "button");
          button.textContent = isMuted ? "Dengerin" : "Bisukan";
          button.setAttribute("aria-label", `${button.textContent} ${rider.name}`);
          button.addEventListener("click", () => onMute(rider));
          return row;
        }));
      }
      riders.forEach(({ id }, index) => {
        const { classList } = list.children[index]!;
        classList.toggle("is-speaking", speaking.has(id));
        classList.toggle("is-in-voice", inVoice.has(id));
      });
    },
  };
}
