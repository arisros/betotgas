import "./style.css";
import type { Feature } from "../../game/feature";
import { printPhoto } from "../../game/print-photo";
import { build, find, slots } from "../../game/shell";
import { restSpotAt, restSpots, type RestSpot } from "../../sim/road/rest-spots";
import { freePlace, mustMove, Party, readGuest, type Guest } from "./party";
import type { RestScene } from "./rest-scene";

const HERE = "rest.here";
const PHOTO = "rest.photo";
const REPEAT_MS = 2000;
/** Metres per second under which a bike counts as stopped, and above which it rides on. */
const STOPPED = 0.6;
const ROLLING = 1.5;
/** Metres off the tarmac before the rider can get off. */
const PULLED_OFF = 0.6;
const FADE_SECONDS = 0.6;
const COUNTDOWN_SECONDS = 3;
/** Seconds the riders hold their pose after the picture, before they turn back to the view. */
const HOLD_SECONDS = 4;
/** Alone there is no player id. */
const ALONE = -1;

export default {
  mount(game) {
    const { road, stage } = game;
    const spots = restSpots(road);
    if (spots.length === 0) return;
    const bar = build(`
      <div id="rest-bar">
        <button type="button" id="rest-start" class="confirm" hidden></button>
        <span id="rest-name" class="board"></span>
        <button type="button" id="rest-skip">Lewati</button>
        <button type="button" id="rest-view">Lihat view</button>
        <button type="button" id="rest-pose"></button>
        <button type="button" id="rest-photo">Foto</button>
        <button type="button" id="rest-leave" class="confirm">Lanjut jalan</button>
      </div>`);
    const fade = build(`<div id="rest-fade"></div>`);
    const count = build(`<output id="rest-count"></output>`);
    slots.hud.append(fade, count, bar);
    const button = (name: string) => find(bar, `#rest-${name}`);

    const party = new Party();
    let scene: RestScene | null = null;
    let tools: typeof import("./rest-scene") | null = null;
    let isLoading = false;
    let own: Guest | null = null;
    let near: RestSpot | undefined;
    let sentAt = 0;
    let countdown: number | null = null;
    let holdLeft: number | null = null;
    const ownId = () => game.ownId ?? ALONE;

    const load = () => {
      if (tools || isLoading) return;
      isLoading = true;
      import("./rest-scene").then(
        (loaded) => {
          tools = loaded;
          scene = new loaded.RestScene(game, spots);
        },
        (error: unknown) => console.warn("The place to rest did not load", error),
      ).finally(() => (isLoading = false));
    };

    const tell = () => {
      sentAt = performance.now();
      game.roomMessages.send(HERE, own);
    };
    const takePlace = (spot: number, place: number, seconds: number, pose: number) => {
      own = { spot, place, seconds, pose };
      const { s, d, facing } = spots[spot]!.parking[place]!;
      game.park(s, d, facing);
      tell();
    };
    const start = () => {
      if (!near || !tools || own) return;
      const spot = spots.indexOf(near);
      takePlace(spot, freePlace(guestsNow().values(), spot), 0, 0);
      document.body.classList.add("is-resting");
    };
    /** The bike may have been moved by something else, such as a new start. */
    const stop = () => {
      if (!own) return;
      own = null;
      countdown = null;
      holdLeft = null;
      count.textContent = "";
      fade.style.opacity = "0";
      document.body.classList.remove("is-resting");
      tell();
    };
    const leave = () => {
      if (!own) return;
      const { s, side } = spots[own.spot]!;
      game.rideOn(s + 1, side * (road.halfWidthAt(s) + 1.6));
      stop();
    };
    const pose = (next: number) => {
      if (!own) return;
      own.pose = next;
      holdLeft = null;
      tell();
    };
    /** Everybody turns round for the picture. */
    const countDown = () => {
      if (own) pose(Math.max(own.pose, 1));
      countdown = COUNTDOWN_SECONDS;
    };
    const askForPhoto = () => {
      if (!own || countdown !== null) return;
      countDown();
      game.roomMessages.send(PHOTO, own.spot);
    };
    button("start").addEventListener("click", start);
    button("skip").addEventListener("click", () => {
      if (!own || !tools) return;
      own.seconds = Math.max(own.seconds, tools.SETTLED_SECONDS);
      tell();
    });
    button("pose").addEventListener("click", () => own && pose(own.pose + 1));
    button("view").addEventListener("click", () => pose(0));
    button("photo").addEventListener("click", askForPhoto);
    button("leave").addEventListener("click", leave);

    game.roomMessages.on(HERE, (data, from) => {
      const guest = readGuest(data, spots);
      if (guest) load();
      party.hear(from, guest, performance.now());
    });
    game.roomMessages.on(PHOTO, (spot) => {
      if (own && own.spot === spot && countdown === null) countDown();
    });
    game.events.on("leave", () => {
      stop();
      party.clear();
    });

    const guestsNow = () => {
      const present = new Set(game.roster.map(({ id }) => id));
      present.delete(ownId());
      return party.guests(present, performance.now());
    };
    const everyone = () => {
      const guests = guestsNow();
      if (own) guests.set(ownId(), own);
      return guests;
    };
    const lookOf = (id: number) => (id === ownId() ? game.profile : game.roster.find((player) => player.id === id));

    const takePhoto = async (spot: RestSpot) => {
      const { renderer, scene: world, camera } = stage;
      renderer.render(world, camera);
      const canvas = renderer.domElement;
      const picture = await printPhoto(canvas, canvas.width, canvas.height, spot.name);
      if (picture) game.events.emit("photo", { picture, caption: spot.name });
    };

    let guests = new Map<number, Guest>();
    // The cockpit view claims every frame it can, so this one has to come first.
    game.cameraViews.unshift((_, seconds) => {
      if (own && !game.isParked) stop();
      if (own && game.screen === "ride") own.seconds += seconds;
      guests = everyone();
      scene?.show(game.isPlaying ? guests : new Map(), lookOf);
      game.offBike.clear();
      if (scene) for (const id of guests.keys()) if (id !== ownId()) game.offBike.add(id);
      if (!own || !scene) return false;
      scene.film(ownId(), guests);
      return true;
    });

    const findSpot = () => {
      const { s, d, speed, crashSecondsLeft } = game.ride;
      const isPulledOff = Math.abs(speed) < (near ? ROLLING : STOPPED) && crashSecondsLeft === 0 && Math.abs(d) > road.halfWidthAt(s) + PULLED_OFF;
      return game.screen === "ride" && !own && isPulledOff && !road.isOnFork(s) ? restSpotAt(spots, s, d) : undefined;
    };
    game.onFrame((seconds, now) => {
      near = findSpot();
      if (near) load();
      button("start").hidden = !near || !tools;
      document.body.classList.toggle("can-rest", !button("start").hidden);
      if (near) button("start").textContent = near.hasCoffee ? "Turun & ngopi" : "Turun & foto";
      if (!own) return;
      if (game.roomCode && now - sentAt > REPEAT_MS) {
        if (mustMove(ownId(), own, guests)) {
          const others = [...guests].filter(([id]) => id !== ownId()).map(([, guest]) => guest);
          takePlace(own.spot, freePlace(others, own.spot), own.seconds, own.pose);
        } else tell();
      }
      const spot = spots[own.spot]!;
      const isSettled = tools !== null && own.seconds >= tools.SETTLED_SECONDS;
      button("name").textContent = spot.name;
      button("skip").hidden = isSettled;
      button("pose").hidden = !isSettled || countdown !== null;
      button("pose").textContent = own.pose ? "Ganti pose" : "Pose";
      button("view").hidden = !isSettled || !own.pose || countdown !== null;
      button("photo").hidden = !isSettled || countdown !== null;
      fade.style.opacity = String(Math.max(1 - own.seconds / FADE_SECONDS, 1 - Math.abs(own.seconds - (tools?.SETTLED_SECONDS ?? 0)) / FADE_SECONDS, 0));
      if (holdLeft !== null && (holdLeft -= seconds) <= 0) pose(0);
      if (countdown === null || game.screen !== "ride") return;
      countdown -= seconds;
      count.textContent = countdown > 0 ? String(Math.ceil(countdown)) : "";
      if (countdown > 0) return;
      countdown = null;
      holdLeft = HOLD_SECONDS;
      void takePhoto(spot);
    });
  },
} satisfies Feature;
