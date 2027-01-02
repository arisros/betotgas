import "./lobby.css";
import { BIKES } from "../../content/catalog";
import { build, find, icon, MICROPHONE, slots } from "../../game/shell";
import type { Leader, RosterEntry } from "../../net/room";
import { nextStep, type Gathering } from "./gathering";
import { createLeadMark, leadTitle } from "./lead";

interface LobbyState extends Omit<Gathering, "riders"> {
  riders: readonly RosterEntry[];
  ownShare: number;
}

interface LobbyEvents {
  onStart(): void;
  onInvite(): void;
  onLeave(): void;
}

export interface Lobby {
  open(roomCode: string, routeName: string): void;
  show(state: LobbyState): void;
}

function riderRow({ id, name, color, bike }: RosterEntry, ownId: number | null, leader: Leader | null): HTMLElement {
  const row = build(`<li><i></i>${icon(MICROPHONE)}<span><b></b><small></small></span><em></em></li>`);
  row.dataset.rider = String(id);
  row.style.setProperty("--color", color);
  find(row, "b").textContent = id === ownId ? `${name} (lo)` : name;
  const details = [BIKES.get(bike).name];
  if (leader?.id === id) {
    find(row, "i").after(createLeadMark(leader));
    details.unshift(leadTitle(leader));
  }
  find(row, "small").textContent = details.join(", ");
  return row;
}

/** Where a room gathers before the ride. It shows how far every phone is with its downloads. */
export function createLobby({ onStart, onInvite, onLeave }: LobbyEvents): Lobby {
  const element = build(`
    <section id="lobby" aria-label="Kumpul sebelum jalan">
      <div id="lobby-invitation">
        <p id="lobby-room" class="plate" aria-label="Kode touring"></p>
        <p id="lobby-route" class="board"></p>
        <button type="button" id="lobby-invite" class="confirm">Kirim link</button>
      </div>
      <div id="lobby-riders">
        <ol></ol>
        <p id="lobby-status" role="status"></p>
        <div id="lobby-buttons">
          <button type="button" id="lobby-leave">Keluar</button>
          <button type="button" id="lobby-start" class="primary">Gas bareng</button>
        </div>
      </div>
    </section>`);
  find(element, "#lobby-invite").after(slots.lobby);
  slots.menu.append(element);
  const list = find(element, "ol");
  const status = find(element, "#lobby-status");
  const start = find<HTMLButtonElement>(element, "#lobby-start");
  start.addEventListener("click", onStart);
  find(element, "#lobby-invite").addEventListener("click", onInvite);
  find(element, "#lobby-leave").addEventListener("click", onLeave);
  let listed = "";

  return {
    open(roomCode, routeName) {
      find(element, "#lobby-room").textContent = roomCode;
      find(element, "#lobby-route").textContent = routeName;
    },
    show(state) {
      const { riders, ownId, leader, ownShare, shares, riding } = state;
      const roster = JSON.stringify([riders, ownId, leader]);
      if (roster !== listed) {
        list.replaceChildren(...riders.map((rider) => riderRow(rider, ownId, leader)));
        listed = roster;
      }
      riders.forEach(({ id }, index) => {
        const row = list.children[index] as HTMLElement;
        const share = id === ownId ? ownShare : riding.has(id) ? 1 : shares.get(id) ?? 0;
        row.style.setProperty("--share", `${share * 100}%`);
        row.classList.toggle("is-ready", share === 1);
        find(row, "em").textContent = riding.has(id) ? "Di jalan" : share === 1 ? "Siap" : `${Math.round(share * 100)}%`;
      });
      const { canStart, text } = nextStep(state);
      if (status.textContent !== text) status.textContent = text;
      start.disabled = !canStart;
    },
  };
}
