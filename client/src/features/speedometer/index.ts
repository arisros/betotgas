import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, slots } from "../../game/shell";

export default {
  mount(game) {
    const speedometer = build(`<div id="speedometer"><output id="speed">0</output><span>km/h</span></div>`);
    const progress = build(`<div id="progress"><i id="progress-bar"></i></div>`);
    slots.hud.append(speedometer, progress);
    const speed = find(speedometer, "#speed");
    const bar = find(progress, "#progress-bar");
    game.onFrame(() => {
      speed.textContent = String(Math.round(game.telemetry.speed * 3.6));
      bar.style.transform = `scaleX(${Math.min(game.road.progress(game.ride.s) / game.road.length, 1)})`;
    });
  },
} satisfies Feature;
