import "./switches.css";
import type { Game } from "../../game/game";
import { defineSetting } from "../../game/settings";
import { build, find, icon, slots } from "../../game/shell";
import { TRAFFIC_ITEMS, type SwitchedOff, type TrafficItem } from "../../sim/traffic/items";
import { RoomSwitches } from "./room-switches";

const OFF_MESSAGE = "traffic.off";
/** Repeated, because a message can be lost. */
const REPEAT_MS = 2000;
const CAR = icon(`<path d="M4 16v-3.500l2-5.500h12l2 5.500V16zM4 12.500h16M6 16v2.500M18 16v2.500M7.500 14.300h.01M16.500 14.300h.01"/>`);

const NAMES: Record<TrafficItem, string> = {
  angkot: "Angkot", truck: "Truk & pikap", motorbike: "Motor", bus: "Bis ngebut", suv: "Mobil ngebut", convoy: "Rombongan motor",
  tofu: "Tahu bulat", putu: "Kue putu",
};

const settings = TRAFFIC_ITEMS.map((item) => [item, defineSetting(`traffic-${item}`, ["on", "off"])] as const);

function summaryOf(off: SwitchedOff): string {
  if (off.size === 0) return "Lalu lintas";
  return off.size === TRAFFIC_ITEMS.length ? "Jalanan kosong" : `Lalu lintas ${TRAFFIC_ITEMS.length - off.size}/${TRAFFIC_ITEMS.length}`;
}

/** Lets a rider alone, or the leader of a room, switch parts of the traffic off before the ride. */
export function offerSwitches(game: Game, onChange: (off: SwitchedOff) => void): { readonly off: SwitchedOff } {
  const room = new RoomSwitches(new Set(settings.flatMap(([item, setting]) => (setting.value === "off" ? [item] : []))));
  const sheet = build<HTMLDialogElement>(`
    <dialog id="traffic-sheet" aria-labelledby="traffic-title">
      <header>
        <h2 id="traffic-title">Lalu lintas</h2>
        <button type="button" class="all"></button>
        <button type="button" class="confirm">Beres</button>
      </header>
      <div class="switches"></div>
    </dialog>`);
  const choose = (off: SwitchedOff) => {
    room.choose(off);
    for (const [item, setting] of settings) setting.set(off.has(item) ? "off" : "on");
    refresh();
    tell();
  };
  const switches = TRAFFIC_ITEMS.map((item) => {
    const button = build(`<button type="button" role="switch"><span></span><b></b></button>`);
    find(button, "span").textContent = NAMES[item];
    button.addEventListener("click", () => {
      const off = new Set(room.off);
      if (!off.delete(item)) off.add(item);
      choose(off);
    });
    return [item, button] as const;
  });
  find(sheet, ".switches").append(...switches.map(([, button]) => button));
  const all = find(sheet, ".all");
  all.addEventListener("click", () => choose(new Set(room.off.size === TRAFFIC_ITEMS.length ? [] : TRAFFIC_ITEMS)));
  // Keys belong to the sheet, not to the game behind it.
  sheet.addEventListener("keydown", (event) => event.stopPropagation());
  find(sheet, ".confirm").addEventListener("click", () => sheet.close());
  slots.screens.append(sheet);

  const [fromMenu, fromLobby] = [slots.corner, slots.lobby].map((place) => {
    const opener = build(`<button type="button" class="traffic-summary">${CAR}<span></span></button>`);
    opener.addEventListener("click", () => sheet.showModal());
    place.append(opener);
    return opener;
  }) as [HTMLElement, HTMLElement];
  const told = build(`<p class="traffic-summary">${CAR}<span></span></p>`);
  slots.lobby.append(told);

  let shown: string | null = null;
  const refresh = () => {
    const { off, canChoose } = room;
    for (const place of [fromMenu, fromLobby, told]) find(place, "span").textContent = summaryOf(off);
    for (const [item, button] of switches) {
      button.setAttribute("aria-checked", String(!off.has(item)));
      find(button, "b").textContent = off.has(item) ? "Mati" : "Nyala";
    }
    all.textContent = off.size === TRAFFIC_ITEMS.length ? "Nyalain semua" : "Matiin semua";
    fromLobby.hidden = !canChoose;
    told.hidden = canChoose;
    if (!canChoose) sheet.close();
    const now = TRAFFIC_ITEMS.filter((item) => off.has(item)).join();
    if (shown !== null && shown !== now) onChange(off);
    shown = now;
  };
  const tell = () => {
    if (game.roomCode && room.canChoose) game.roomMessages.send(OFF_MESSAGE, [...room.off]);
  };

  game.events.on("start", (roomCode) => {
    room.enter(roomCode !== null);
    refresh();
  });
  game.events.on("leave", () => {
    room.enter(false);
    refresh();
  });
  game.events.on("roster", () => {
    room.follow(game.leaderId, game.ownId);
    refresh();
    tell();
  });
  game.events.on("screen", () => sheet.close());
  game.roomMessages.on(OFF_MESSAGE, (data, from) => {
    room.hear(data, from);
    refresh();
  });
  setInterval(tell, REPEAT_MS);
  refresh();
  return room;
}
