import { OUTFITS } from "../../content/catalog";
import type { Screen } from "../../game/events";
import type { Feature } from "../../game/feature";
import { VisitReport } from "../../net/visit";

export default {
  mount(game) {
    // Screenshots and test drives are not players.
    if (navigator.webdriver) return;
    const report = new VisitReport();
    const startRide = (room: string | null) => {
      const { bike, name, body, outfit } = game.profile;
      report.startRide({ route: game.road.route.id, bike, name, body: body || OUTFITS.get(outfit).body, room });
    };
    let screenBefore: Screen = game.screen;

    game.events.on("crash", () => report.crash());
    game.events.on("leave", () => report.returnToMenu());
    game.events.on("screen", (screen) => {
      if (screen === "finish") report.finish();
      if (screen === "ride" && screenBefore !== "pause") startRide(game.roomCode);
      screenBefore = screen;
    });
    window.addEventListener("error", ({ message, filename, lineno }) => {
      report.error(`${message} (${filename.split("/").at(-1)}:${lineno})`);
    });
    window.addEventListener("unhandledrejection", ({ reason }) => report.error(String(reason)));
  },
} satisfies Feature;
