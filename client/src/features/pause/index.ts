import "./style.css";
import type { Feature } from "../../game/feature";
import { distanceText } from "../../game/route-map";
import { build, find, icon, slots } from "../../game/shell";
import { FINISH_MARGIN } from "../../sim/road/road";

export default {
  mount(game) {
    const button = build(`<button type="button" id="pause" aria-label="Jeda">${icon(`<path d="M9 6v12M15 6v12"/>`)}</button>`);
    const menu = build(`
      <section id="pause-menu" class="panel" aria-label="Jeda">
        <h2>Jeda</h2>
        <p id="pause-route"></p>
        <button type="button" id="resume" class="primary">Lanjut</button>
        <button type="button" id="restart">Ulang dari awal</button>
        <button type="button" id="exit">Ke menu</button>
      </section>`);
    find(menu, "#resume").after(slots.pause);
    slots.tools.append(button);
    slots.screens.append(menu);

    const { road } = game;
    game.events.on("screen", (screen) => {
      if (screen !== "pause") return;
      const metresLeft = Math.max(road.length - FINISH_MARGIN - road.progress(game.ride.s), 0);
      find(menu, "#pause-route").textContent = `${road.route.name}, ${distanceText(metresLeft)} lagi`;
    });
    button.addEventListener("click", () => game.show("pause"));
    find(menu, "#resume").addEventListener("click", () => game.show("ride"));
    find(menu, "#restart").addEventListener("click", () => game.restart());
    find(menu, "#exit").addEventListener("click", () => game.leave());
    game.onKey("Escape", () => {
      if (game.screen === "ride") game.show("pause");
      else if (game.screen === "pause") game.show("ride");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && game.screen === "ride") game.show("pause");
    });
  },
} satisfies Feature;
