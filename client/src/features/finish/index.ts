import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, slots } from "../../game/shell";
import { between, Cinema, ease, type Around } from "../../render/cinema";
import { FINISH_MARGIN } from "../../sim/road/road";

/** A camera left behind the gate sees the bike come in. */
const ROADSIDE = { afterGate: 17, d: 3.7, height: 1.05 };
const LONGEST_ROADSIDE_SECONDS = 3.4;
/** Then it goes around the bike, on the side of the road, so the plaza and the land are behind it. */
const PULLING_OVER: Around = { angle: 1.5, distance: 6.8, height: 1.15, look: 1, fov: 46 };
const PARKED: Around = { angle: 0.82, distance: 5.6, height: 1.45, look: 0.95, fov: 46 };
const AROUND_SECONDS = 6;
const SWAY = 0.16;
const SWAY_SECONDS = 26;
const SHORTEST_ARRIVAL_SECONDS = 5;
const LONGEST_ARRIVAL_SECONDS = 11;

export default {
  mount(game) {
    const { road } = game;
    const cinema = new Cinema(game.stage.camera, (x, z) => game.groundHeight(x, z));
    const panel = build(`
      <section id="finish" class="panel" aria-live="polite">
        <h2>Sampai!</h2>
        <p id="finish-route" class="board"></p>
        <dl>
          <div><dt>Waktu</dt><dd id="finish-time"></dd></div>
          <div><dt>Jarak</dt><dd id="finish-distance"></dd></div>
          <div><dt>Tercepat</dt><dd id="finish-speed"></dd></div>
          <div><dt>Jatuh</dt><dd id="finish-crashes"></dd></div>
        </dl>
        <button type="button" id="again" class="primary">Jalan lagi</button>
        <button type="button" id="back">Ke menu</button>
      </section>`);
    slots.screens.append(panel);
    find(panel, "#again").addEventListener("click", () => game.restart());
    find(panel, "#back").addEventListener("click", () => game.leave());
    find(panel, "dl").before(slots.finish);
    find(panel, "#finish-route").textContent = road.route.name;

    let seconds = 0;
    let aroundSeconds = 0;
    let panelSeconds = 0;
    let isWatching = false;
    /** The rider asked their phone for less motion, so the camera holds one view. */
    let isStill = false;
    let topSpeed = 0;
    let startedAt = 0;
    let tookFork = false;
    const { fork } = road.route;
    const savedByFork = fork ? fork.rejoin - road.forkPlace(fork.rejoin) + road.forkPlace(fork.at) - fork.at : 0;
    let lastScreen = game.screen;

    const showSummary = () => document.body.classList.add("is-parked");
    const hasSummary = () => document.body.classList.contains("is-parked");

    game.events.on("screen", (screen) => {
      if (screen === "ride" && lastScreen !== "pause") {
        topSpeed = 0;
        startedAt = game.ride.s;
        tookFork = false;
      }
      lastScreen = screen;
      document.body.classList.remove("is-parked");
      if (screen !== "finish") return;
      seconds = aroundSeconds = panelSeconds = 0;
      isWatching = true;
      const { rideSeconds, ride } = game;
      const clock = String(Math.floor(rideSeconds % 60)).padStart(2, "0");
      find(panel, "#finish-time").textContent = `${Math.floor(rideSeconds / 60)}:${clock}`;
      find(panel, "#finish-distance").textContent = `${((ride.s - startedAt - (tookFork ? savedByFork : 0)) / 1000).toFixed(1).replace(".", ",")} km`;
      find(panel, "#finish-speed").textContent = `${Math.round(topSpeed * 3.6)} km/h`;
      find(panel, "#finish-crashes").textContent = ride.crashes ? `${ride.crashes} kali` : "Nggak pernah";
      isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (isStill) showSummary();
    });
    // Only what was ridden counts.
    game.events.on("moved", (metres) => (startedAt += metres));
    window.addEventListener("pointerdown", () => {
      if (game.screen === "finish" && seconds > 0.6) showSummary();
    });
    game.onFrame(() => {
      if (game.screen !== "ride") return;
      topSpeed = Math.max(topSpeed, game.ride.speed);
      tookFork ||= road.isOnFork(game.ride.s);
    });

    game.cameraViews.unshift((pose, frameSeconds) => {
      if (game.screen !== "finish") return false;
      seconds += frameSeconds;
      const bike = game.bike.root.position;
      const cameraS = road.length - FINISH_MARGIN + ROADSIDE.afterGate;
      isWatching &&= !isStill && seconds < LONGEST_ROADSIDE_SECONDS && pose.s < cameraS - 3.5;
      if (isWatching) {
        cinema.watchFrom(road.toWorld(cameraS, ROADSIDE.d), ROADSIDE.height, bike, 1, 40);
        return true;
      }
      aroundSeconds += frameSeconds;
      const isParked = pose.speed < 0.1 && seconds > SHORTEST_ARRIVAL_SECONDS;
      if (!hasSummary() && (isParked || seconds > LONGEST_ARRIVAL_SECONDS)) showSummary();
      const around = between(PULLING_OVER, PARKED, isStill ? 1 : aroundSeconds / AROUND_SECONDS);
      const swayed = isStill ? 0 : Math.max(aroundSeconds - AROUND_SECONDS, 0);
      around.angle += SWAY * Math.sin((2 * Math.PI * swayed) / SWAY_SECONDS);
      cinema.circle(bike, road.at(pose.s).heading, around);
      if (hasSummary()) panelSeconds += frameSeconds;
      const room = isStill ? 1 : ease(panelSeconds / 1.2);
      const isUpright = game.stage.camera.aspect < 1;
      cinema.moveBike(isUpright ? 0 : -0.14 * room, isUpright ? 0.42 * room : 0);
      return true;
    });
  },
} satisfies Feature;
