import "./style.css";
import { chooseRoute } from "../../game/chosen-route";
import type { Feature } from "../../game/feature";
import { saveProfile } from "../../game/profile";
import { build } from "../../game/shell";
import { createRoomCode, normalizeRoomCode } from "../../net/room";
import { createGarage } from "./garage";
import { createHome } from "./home";
import { createPages } from "./pages";
import { offerRoomChanges } from "./room-changes";
import { createCodeSheet, createNameSheet } from "./small-sheets";

export default {
  mount(game) {
    const { profile, models: { looks } } = game;
    /** From the link of a friend, until the rider joins. */
    let invitation = normalizeRoomCode(location.hash);
    let isWaitingToRide = false;
    const askName = createNameSheet(profile);
    const askCode = createCodeSheet();

    const startRoom = (roomCode: string) => {
      const start = () => {
        saveProfile(profile);
        home.say("");
        invitation = null;
        home.showInvitation(null);
        game.start(roomCode);
      };
      if (profile.name) start();
      else askName(start);
    };
    const rideAlone = async () => {
      if (isWaitingToRide) return;
      saveProfile(profile);
      home.say("");
      if (!looks.has(profile)) {
        isWaitingToRide = true;
        try {
          await looks.add({ ...profile }, home.showShare);
        } catch {
          // The garage says so and puts the last bike back.
          return;
        } finally {
          isWaitingToRide = false;
          home.showShare(null);
        }
      }
      if (game.screen === "menu" && pages.isHome()) game.start(null);
    };

    const home = createHome(game, {
      openRoute: () => garage.route.open(),
      openBike: () => garage.bike.open(),
      openRider: () => garage.rider.open(),
      changeName: () => askName(() => home.refresh()),
      rideAlone: () => void rideAlone(),
      rideTogether: () => startRoom(invitation ?? createRoomCode()),
    });
    const pages = createPages(() => {
      saveProfile(profile);
      home.refresh();
    });
    const garage = createGarage(game, pages, {
      openRoute(id) {
        // The page loads again, so what was chosen has to be kept first.
        saveProfile(profile);
        chooseRoute(id);
      },
      onLoadFailed: () => home.say("Gagal download. Cek koneksi, terus coba lagi."),
    });
    home.showInvitation(invitation);

    game.events.on("profile", () => home.refresh());
    game.events.on("leave", (text) => home.say(text));
    game.events.on("screen", (screen) => {
      if (screen === "menu") pages.goHome();
    });

    const enterCode = build(`<button type="button" id="enter-code">Ikut Touring</button>`);
    offerRoomChanges(game).append(enterCode);
    enterCode.addEventListener("click", () => askCode((roomCode) => {
      if (roomCode === game.roomCode) return;
      game.leave();
      startRoom(roomCode);
    }));
  },
} satisfies Feature;
