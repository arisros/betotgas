import { BIKES, ROUTES } from "../../content/catalog";
import type { Game } from "../../game/game";
import { saveProfile } from "../../game/profile";
import { build, find, slots } from "../../game/shell";
import { createChoices, type Choices } from "./choices";
import { onBike } from "./garage";

function createSheet(id: string, title: string, { element: choices }: Choices) {
  const root = build<HTMLDialogElement>(`
    <dialog id="${id}" class="change-sheet" aria-labelledby="${id}-title">
      <header>
        <h2 id="${id}-title"></h2>
        <button type="button" class="cancel">Batal</button>
      </header>
      <p role="status"></p>
    </dialog>`);
  find(root, "h2").textContent = title;
  root.append(choices);
  // Escape closes the sheet and must not also end the pause behind it.
  root.addEventListener("keydown", (event) => event.stopPropagation());
  find(root, ".cancel").addEventListener("click", () => root.close());
  slots.screens.append(root);
  return { root, header: find(root, "header"), say: (text: string) => (find(root, "p").textContent = text) };
}

/** One button for each of these places, which all open the same sheet. */
function createOpeners(text: string, places: readonly HTMLElement[], open: () => void): HTMLButtonElement[] {
  return places.map((place) => {
    const opener = build<HTMLButtonElement>(`<button type="button"></button>`);
    opener.textContent = text;
    opener.hidden = true;
    opener.addEventListener("click", open);
    place.append(opener);
    return opener;
  });
}

function offerBikes(game: Game, places: readonly HTMLElement[]): void {
  const { profile, models: { looks } } = game;
  let latestChoice = 0;
  const choose = async (id: string) => {
    const thisChoice = ++latestChoice;
    const isLatest = () => thisChoice === latestChoice;
    const choice = onBike(profile, id);
    const showShare = (share: number) => {
      if (isLatest()) sheet.root.style.setProperty("--percent", String(Math.round(share * 100)));
    };
    const look = { ...profile, ...choice };
    sheet.say("");
    sheet.root.classList.toggle("is-downloading", !looks.has(look));
    try {
      showShare(looks.shareOf([look]));
      await looks.add(look, showShare);
    } catch {
      if (!isLatest()) return;
      sheet.root.classList.remove("is-downloading");
      bikes.refresh();
      sheet.say("Gagal download. Cek koneksi, terus coba lagi.");
      return;
    }
    if (!isLatest()) return;
    game.switchBike(choice);
    saveProfile(profile);
    sheet.root.close();
  };
  const bikes = createChoices({
    id: "room-bikes", title: "Motor", shows: "bike", choices: BIKES.all, current: () => profile.bike, choose: (id) => void choose(id),
  });
  const sheet = createSheet("change-bike", "Ganti motor", bikes);
  sheet.root.addEventListener("close", () => {
    latestChoice++;
    sheet.root.classList.remove("is-downloading");
  });
  const openers = createOpeners("Ganti motor", places, () => {
    bikes.refresh();
    sheet.say("");
    sheet.root.showModal();
  });
  game.events.on("screen", () => {
    sheet.root.close();
    for (const opener of openers) opener.hidden = !game.roomCode;
  });
}

function offerRoutes(game: Game, places: readonly HTMLElement[]): void {
  const open = game.road.route.id;
  let wanted = open;
  const move = build<HTMLButtonElement>(`<button type="button" class="primary">Pindah</button>`);
  const pick = (id: string) => {
    wanted = id;
    move.disabled = id === open;
  };
  const routes = createChoices({ id: "room-routes", title: "Rute", shows: "route", choices: ROUTES.all, current: () => wanted, choose: pick });
  const sheet = createSheet("change-route", "Ganti rute", routes);
  sheet.header.append(move);
  sheet.say("Semua rider ikut pindah dan kumpul lagi di lobby.");
  move.addEventListener("click", () => {
    game.changeRoomRoute?.(wanted);
    sheet.root.close();
  });
  const openers = createOpeners("Ganti rute", places, () => {
    pick(open);
    routes.refresh();
    sheet.root.showModal();
  });
  game.events.on("screen", () => sheet.root.close());
  game.events.on("roster", () => {
    const isLeading = game.changeRoomRoute !== null;
    for (const opener of openers) opener.hidden = !isLeading;
    if (!isLeading) sheet.root.close();
  });
}

/** Lets riders in a room take another bike, and its leader another route, without leaving it. */
export function offerRoomChanges(game: Game): void {
  const lobby = build(`<div id="lobby-changes"></div>`);
  slots.lobby.append(lobby);
  offerBikes(game, [lobby, slots.pause]);
  offerRoutes(game, [lobby, slots.pause, slots.finish]);
}
