import type { Feature } from "../../game/feature";
import { showNotice } from "../../game/shell";

const SHORTEST_PRAISED_SECONDS = 1;
const WHEEL_UP_RADIANS = 0.1;
const CRASH_NOTICES = ["Jatuh! Bentar, bangun dulu.", "Malah turu"];

export default {
  mount(game) {
    let wheelieSeconds = 0;
    game.events.on("crash", () => {
      wheelieSeconds = 0;
      showNotice(CRASH_NOTICES[Math.floor(Math.random() * CRASH_NOTICES.length)]!);
    });
    game.events.on("leave", () => (wheelieSeconds = 0));
    game.onFrame((seconds) => {
      if (game.screen === "pause" || game.ride.crashSecondsLeft > 0) return;
      if (game.ride.wheelie > WHEEL_UP_RADIANS) {
        wheelieSeconds += seconds;
        return;
      }
      if (wheelieSeconds > SHORTEST_PRAISED_SECONDS) {
        showNotice(`Wheelie ${wheelieSeconds.toFixed(1).replace(".", ",")} detik!`);
      }
      wheelieSeconds = 0;
    });
  },
} satisfies Feature;
