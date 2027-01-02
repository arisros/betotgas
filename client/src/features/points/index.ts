import "./style.css";
import type { Feature } from "../../game/feature";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, find, slots } from "../../game/shell";
import { bestScoresFrom, improvedBy } from "./best";
import { FlowScore } from "./flow";
import type { Road } from "../../sim/road/road";

const PROGRESS_PART = "points";
const visibility = defineSetting("points", ["shown", "hidden"]);
const written = new Intl.NumberFormat("id-ID");
const multiplierText = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Metres ridden for each metre of progress. */
function metresPerProgress({ route, isOnFork, forkPlace }: Road, s: number): number {
  if (!route.fork || !isOnFork(s)) return 1;
  return (forkPlace(route.fork.rejoin) - forkPlace(route.fork.at)) / (route.fork.rejoin - route.fork.at);
}

export default {
  mount(game) {
    const { id: route } = game.road.route;
    const meter = build(`
      <div id="flow">
        <output id="flow-points">0</output>
        <span id="flow-multiplier"></span>
        <div id="flow-bar"><i></i></div>
      </div>`);
    slots.hud.append(meter);
    const [pointsText, multiplier, bar] = ["#flow-points", "#flow-multiplier", "i"].map((part) => find(meter, part)) as [HTMLElement, HTMLElement, HTMLElement];
    const result = build(`<div id="finish-points"><b></b><span></span></div>`);
    slots.finish.append(result);
    slots.settings.view.append(settingRow("Poin dan flow", visibility, [["shown", "Tampil"], ["hidden", "Sembunyi"]]));
    visibility.watch((value) => (meter.hidden = value === "hidden"));

    let score = new FlowScore(game.ride.s, game.road.route.circuit?.halfWidth);
    let lastScreen = game.screen;
    const showResult = () => {
      const best = bestScoresFrom(game.progress.get(PROGRESS_PART));
      const improved = improvedBy(best, route, score.points);
      if (improved) game.progress.set(PROGRESS_PART, { best: improved });
      find(result, "b").textContent = `${written.format(score.points)} poin`;
      find(result, "span").textContent = improved
        ? best[route] ? `Rekor baru! Dulu ${written.format(best[route])}` : "Rekor pertama lo di sini"
        : `Rekor lo ${written.format(best[route] ?? 0)}`;
    };
    game.events.on("screen", (screen) => {
      if (screen === "ride" && lastScreen !== "pause") score = new FlowScore(game.ride.s, game.road.route.circuit?.halfWidth);
      if (screen === "finish" && lastScreen === "ride") showResult();
      lastScreen = screen;
    });
    game.onFrame((seconds) => {
      if (game.screen !== "ride") return;
      const { s } = game.ride;
      score.update({ ...game.ride, s: game.road.progress(s) }, seconds, metresPerProgress(game.road, s));
      pointsText.textContent = written.format(score.points);
      multiplier.textContent = `×${multiplierText.format(score.multiplier)}`;
      bar.style.transform = `scaleX(${score.flow.toFixed(3)})`;
    });
  },
} satisfies Feature;
