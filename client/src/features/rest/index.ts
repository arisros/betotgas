import "./style.css";
import type { Feature } from "../../game/feature";
import { printPhoto } from "../../game/print-photo";
import { build, find, showNotice, slots } from "../../game/shell";
import { restSpotAt, restSpots, type RestSpot } from "../../sim/road/rest-spots";
import { freePlace, mustMove, Party, placeInOrder, readCall, readGuest, type Guest } from "./party";
import type { RestScene } from "./rest-scene";

const HERE = "rest.here";
const PHOTO = "rest.photo";
/** The leader takes everybody along to a spot. */
const CALL = "rest.call";
const REPEAT_MS = 2000;
/** Metres per second under which a bike counts as stopped, and above which it rides on. */
const STOPPED = 0.6;
const ROLLING = 1.5;
/** Metres off the tarmac before the rider can get off. */
const PULLED_OFF = 0.6;
const FADE_SECONDS = 0.6;
const COUNTDOWN_SECONDS = 3;
/** From the sign to the moment everybody is there. The picture goes dark at the end of it. */
const CALL_SECONDS = 3.5;
/** A message can be lost, so the leader calls more than once. */
const CALL_AGAIN_MS = [700, 1500];
/** Seconds to stay in the dark at most while the riders are dressed, or while the place loads. */
const LONGEST_DARK = 5;
/** Seconds the riders hold their pose after the picture, before they turn back to the view. */
const HOLD_SECONDS = 4;
/** On the way to a spot, in the dark at the end. */
interface Trip {
  spot: number;
  secondsLeft: number;
  isCalled: boolean;
}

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
        <button type="button" id="rest-call">Ajak semua</button>
        <button type="button" id="rest-leave" class="confirm">Lanjut jalan</button>
      </div>`);
    const fade = build(`<div id="rest-fade"></div>`);
    const count = build(`<output id="rest-count"></output>`);
    const sign = build(`<div id="rest-sign" class="board" role="status" hidden><b></b><span></span><i></i></div>`);
    slots.hud.append(fade, count, bar, sign);
    const button = (name: string) => find(bar, `#rest-${name}`);

    const party = new Party();
    let scene: RestScene | null = null;
    let tools: typeof import("./rest-scene") | null = null;
    let isLoading = false;
    let own: Guest | null = null;
    let near: RestSpot | undefined;
    let sentAt = 0;
    let calledAt = -Infinity;
    let countdown: number | null = null;
    let holdLeft: number | null = null;
    let trip: Trip | null = null;
    /** Seconds until the rider is back on the bike, and below 0 while the picture comes back. */
    let wayBack: number | null = null;
    let darkSeconds = 0;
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
      if (near && tools && !own && !trip) trip = { spot: spots.indexOf(near), secondsLeft: FADE_SECONDS, isCalled: false };
    };
    const arrive = ({ spot, isCalled }: Trip) => {
      const known = guestsNow();
      const place = isCalled ? placeInOrder(ownId(), game.roster.map(({ id }) => id), known, spot) : freePlace(known.values(), spot);
      endTrip();
      countdown = holdLeft = wayBack = null;
      count.textContent = "";
      darkSeconds = 0;
      takePlace(spot, place, 0, 0);
      document.body.classList.add("is-resting");
    };
    const endTrip = () => {
      trip = null;
      sign.hidden = true;
    };
    const travel = (seconds: number) => {
      if (!trip) return;
      if (!game.isPlaying || game.screen === "finish") return endTrip();
      if (game.screen !== "ride") return;
      trip.secondsLeft -= seconds;
      sign.style.setProperty("--left", String(Math.max(trip.secondsLeft / CALL_SECONDS, 0)));
      if (trip.secondsLeft > 0) return;
      if (scene) arrive(trip);
      else if (trip.secondsLeft < -LONGEST_DARK) {
        endTrip();
        showNotice("Tempat istirahatnya belum kebuka. Coba lagi bentar.");
      } else load();
    };
    const callEveryone = () => {
      if (!own || game.leaderId !== ownId()) return;
      const { spot } = own;
      const call = () => own?.spot === spot && game.roomMessages.send(CALL, spot);
      call();
      for (const later of CALL_AGAIN_MS) setTimeout(call, later);
      calledAt = performance.now();
      showNotice("Semua lagi ke sini");
    };
    /** The bike may have been moved by something else, such as a new start. */
    const stop = () => {
      if (!own) return;
      own = null;
      countdown = null;
      holdLeft = null;
      count.textContent = "";
      document.body.classList.remove("is-resting");
      tell();
    };
    const leave = () => {
      if (own) wayBack ??= FADE_SECONDS;
    };
    const ride = (seconds: number) => {
      if (wayBack === null) return;
      const before = wayBack;
      wayBack -= seconds;
      if (own && before > 0 && wayBack <= 0) {
        const { s, side } = spots[own.spot]!;
        stop();
        game.rideOn(s + 1, side * (road.halfWidthAt(s) + 1.6));
      }
      if (wayBack < -FADE_SECONDS) wayBack = null;
    };
    /** From 0 to 1, how dark the picture is. */
    const darkness = () => Math.max(
      trip ? 1 - trip.secondsLeft / FADE_SECONDS : 0, wayBack === null ? 0 : 1 - Math.abs(wayBack) / FADE_SECONDS,
      own && tools ? 1 - tools.presenceAt(own.seconds) : 0, 0,
    );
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
      own.seconds = Math.max(own.seconds, tools.SETTLED_SECONDS - FADE_SECONDS);
      tell();
    });
    button("pose").addEventListener("click", () => own && pose(own.pose + 1));
    button("view").addEventListener("click", () => pose(0));
    button("photo").addEventListener("click", askForPhoto);
    button("leave").addEventListener("click", leave);
    button("call").addEventListener("click", callEveryone);

    game.roomMessages.on(HERE, (data, from) => {
      const guest = readGuest(data, spots);
      party.hear(from, guest, performance.now());
    });
    game.roomMessages.on(CALL, (data, from) => {
      const spot = readCall(data, spots);
      if (spot === null || from !== game.leaderId || trip || own?.spot === spot || !game.isPlaying || game.screen === "finish") return;
      load();
      trip = { spot, secondsLeft: CALL_SECONDS, isCalled: true };
      find(sign, "b").textContent = spots[spot]!.name;
      find(sign, "span").textContent = `${game.roster.find(({ id }) => id === from)?.name ?? "Leader"} ngajak istirahat`;
      sign.hidden = false;
    });
    game.roomMessages.on(PHOTO, (spot) => {
      if (own && own.spot === spot && countdown === null) countDown();
    });
    game.events.on("leave", () => {
      stop();
      endTrip();
      wayBack = null;
      party.clear();
    });

    const guestsNow = () => {
      const present = new Set(game.roster.map(({ id }) => id));
      present.delete(ownId());
      return party.guests(present, performance.now());
    };
    const everyone = () => {
      // This rider first, so they are the first to be dressed.
      return own ? new Map([[ownId(), own], ...guestsNow()]) : guestsNow();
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
      if (!own && party.isEmpty && guests.size === 0) return false;
      guests = game.isPlaying ? everyone() : new Map();
      if (!scene && guests.size > 0) load();
      const isDressed = scene?.show(guests, lookOf, ownId()) ?? false;
      if (own && game.screen === "ride") {
        // The film waits in the dark until everybody here is dressed.
        if (own.seconds > 0 || isDressed || (darkSeconds += seconds) > LONGEST_DARK) own.seconds += seconds;
      }
      game.offBike.clear();
      if (scene) for (const id of guests.keys()) if (id !== ownId()) game.offBike.add(id);
      if (!own || !scene) return false;
      return scene.film(ownId(), guests);
    });

    const findSpot = () => {
      const { s, d, speed, crashSecondsLeft } = game.ride;
      const isPulledOff = Math.abs(speed) < (near ? ROLLING : STOPPED) && crashSecondsLeft === 0 && Math.abs(d) > road.halfWidthAt(s) + PULLED_OFF;
      return game.screen === "ride" && !own && isPulledOff && !road.isOnFork(s) ? restSpotAt(spots, s, d) : undefined;
    };
    game.onFrame((seconds, now) => {
      travel(seconds);
      ride(seconds);
      const dark = String(darkness());
      if (dark !== fade.style.opacity) fade.style.opacity = dark;
      near = trip ? undefined : findSpot();
      if (near) load();
      button("start").hidden = !near || !tools;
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
      button("call").hidden = !isSettled || countdown !== null || game.leaderId !== ownId() || now - calledAt < CALL_SECONDS * 1000
        || game.roster.every(({ id }) => guests.get(id)?.spot === own!.spot);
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
