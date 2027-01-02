import { BIKES } from "../../content/catalog";
import { dressedAs } from "../../content/rider-look";
import type { Game } from "../../game/game";
import { build, find, icon, slots } from "../../game/shell";
import { pictureOf } from "./pictures";
import { routeLength, routeShape } from "./routes";

const PERSON = icon(`<circle cx="12" cy="7.500" r="3.500" /><path d="M5 20.500c0-4.200 3-7 7-7s7 2.800 7 7" />`);

interface HomeEvents {
  openRoute(): void;
  openBike(): void;
  openRider(): void;
  changeName(): void;
  rideAlone(): void;
  rideTogether(): void;
}

export interface Home {
  /** Call when the route, the bike, the clothes or the name can have changed. */
  refresh(): void;
  say(text: string): void;
  /** How far the chosen bike is with its download, or null when it is here. */
  showShare(share: number | null): void;
  /** The code of the room in the link that opened the game, or null. */
  showInvitation(roomCode: string | null): void;
}

export function createHome({ profile, road }: Game, events: HomeEvents): Home {
  const element = build(`
    <section id="home" aria-label="Siap jalan">
      <p id="home-bike"></p>
      <button type="button" id="open-route" class="pick board"><span><small>Rute</small><b></b><em></em></span></button>
      <button type="button" id="open-bike" class="pick"><img alt="" draggable="false" /><span><small>Motor</small><b></b></span></button>
      <button type="button" id="open-rider" class="pick"><img alt="" draggable="false" /><span><small>Rider</small><b></b></span></button>
      <button type="button" id="ride-room"></button>
      <button type="button" id="ride-alone" class="primary">Gas</button>
      <p id="menu-message" role="alert"></p>
    </section>`);
  slots.menu.append(element);
  const nameButton = build(`<button type="button" id="open-name">${PERSON}<span></span></button>`);
  slots.corner.append(nameButton);
  const part = <T extends HTMLElement = HTMLElement>(selector: string) => find<T>(element, selector);
  const alone = part<HTMLButtonElement>("#ride-alone");
  const together = part("#ride-room");

  part("#open-route").prepend(routeShape(road.route.id));
  part("#open-route b").textContent = road.route.name;
  part("#open-route em").textContent = routeLength(road.route.id);
  part("#open-route").addEventListener("click", events.openRoute);
  part("#open-bike").addEventListener("click", events.openBike);
  part("#open-rider").addEventListener("click", events.openRider);
  nameButton.addEventListener("click", events.changeName);
  alone.addEventListener("click", events.rideAlone);
  together.addEventListener("click", events.rideTogether);

  const showPicture = (selector: string, address: string | undefined) => {
    const picture = part<HTMLImageElement>(selector);
    picture.hidden = !address;
    if (address) picture.src = address;
  };
  const home: Home = {
    refresh() {
      const bike = BIKES.get(profile.bike);
      const outfit = dressedAs(profile);
      part("#home-bike").textContent = part("#open-bike b").textContent = bike.name;
      part("#open-rider b").textContent = outfit.name;
      showPicture("#open-bike img", pictureOf("bike", bike.id));
      showPicture("#open-rider img", pictureOf("outfit", outfit.id));
      find(nameButton, "span").textContent = profile.name || "Nama lo";
    },
    say: (text) => (part("#menu-message").textContent = text),
    showShare(share) {
      alone.textContent = share === null ? "Gas" : `${Math.round(share * 100)}%`;
      alone.setAttribute("aria-label", share === null ? "Gas sendiri" : "Motor masih download");
    },
    showInvitation(roomCode) {
      together.textContent = roomCode ? `Masuk ${roomCode}` : "Touring";
      together.classList.toggle("primary", roomCode !== null);
      alone.classList.toggle("primary", roomCode === null);
    },
  };
  home.refresh();
  home.showShare(null);
  return home;
}
