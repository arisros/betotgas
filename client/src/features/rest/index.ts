import "./style.css";
import type { Feature } from "../../game/feature";
import { printPhoto } from "../../game/print-photo";
import { build, find, showNotice, slots } from "../../game/shell";
import { restSpotAt, restSpots, rideOffAt, type RestSpot } from "../../sim/road/rest-spots";
import { distanceTo, Invitations } from "./invitations";
import { freePlace, isInCharge, mustMove, Party, placeInOrder, readCall, readGuest, type Guest } from "./party";
import type { RestScene } from "./rest-scene";

const HERE = "rest.here";
const PHOTO = "rest.photo";
/** The leader takes everybody along to a spot. */
const CALL = "rest.call";
/** The leader rides on with everybody at the spot. */
const GO = "rest.go";
/** A rider asks the leader to come too, and the leader can say that they ride on. */
const ASK = "rest.ask";
const LATER = "rest.later";
/** Seconds the leader has to answer. Silence means no, so a leader who rides has to do nothing. */
const ANSWER_SECONDS = 10;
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
/** From the sign to the moment the picture goes dark and everybody is back on the bike. */
const GO_SECONDS = 2.5;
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
        <button type="button" id="rest-pose">Pose</button>
        <button type="button" id="rest-photo">Foto</button>
        <button type="button" id="rest-call">Ajak semua</button>
        <button type="button" id="rest-ask">Ajak kapten</button>
        <button type="button" id="rest-leave" class="confirm">Lanjut jalan</button>
      </div>`);
    const fade = build(`<div id="rest-fade"></div>`);
    const count = build(`<output id="rest-count"></output>`);
    const sign = build(`<div id="rest-sign" class="board" role="status" hidden><b></b><span></span><i></i></div>`);
    const question = build(`
      <div id="rest-question" role="alertdialog" aria-labelledby="rest-asked" hidden>
        <p id="rest-asked"><b></b><span></span></p>
        <button type="button" id="rest-yes" class="confirm">Gas</button>
        <button type="button" id="rest-no">Nanti</button>
        <i></i>
      </div>`);
    const poses = build(`<div id="rest-poses" role="group" aria-label="Pilih pose" hidden></div>`);
    slots.hud.append(fade, count, bar, poses, sign, question);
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
    /** Seconds until everybody rides on together. */
    let goLeft: number | null = null;
    let darkSeconds = 0;
    const invitations = new Invitations();
    let answerLeft = 0;
    /** The spots this rider asked the leader to, and the seconds left to wait for the answer to the last one. */
    const asked = new Set<number>();
    let waitLeft: number | null = null;
    let chosenPose: number | null = null;
    let isChoosing = false;
    const ownId = () => game.ownId ?? ALONE;

    const load = () => {
      if (tools || isLoading) return;
      isLoading = true;
      import("./rest-scene").then(
        (loaded) => {
          tools = loaded;
          scene = new loaded.RestScene(game, spots);
          loaded.POSES.forEach((name, index) => {
            const choice = build(`<button type="button">${name}</button>`);
            choice.addEventListener("click", () => choosePose(index + 1));
            poses.append(choice);
          });
          const done = build(`<button type="button" class="done">Selesai</button>`);
          done.addEventListener("click", () => (isChoosing = false));
          poses.append(done);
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
      countdown = holdLeft = wayBack = goLeft = null;
      count.textContent = "";
      darkSeconds = 0;
      isChoosing = false;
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
    const showSign = (title: string, invitation: string) => {
      find(sign, "b").textContent = title;
      find(sign, "span").textContent = `${game.roster.find(({ id }) => id === game.leaderId)?.name ?? "Leader"} ${invitation}`;
      sign.hidden = false;
    };
    const tellRoom = (message: string, spot: number) => {
      const send = () => (own?.spot === spot || trip?.spot === spot) && game.roomMessages.send(message, spot);
      send();
      for (const later of CALL_AGAIN_MS) setTimeout(send, later);
    };
    const callEveryone = () => {
      if (!own || game.leaderId !== ownId()) return;
      tellRoom(CALL, own.spot);
      calledAt = performance.now();
      showNotice("Semua lagi ke sini");
    };
    const askLeader = () => {
      if (!own || asked.has(own.spot)) return;
      asked.add(own.spot);
      waitLeft = ANSWER_SECONDS + 3;
      tellRoom(ASK, own.spot);
      showNotice("Nunggu jawaban kapten...", true);
    };
    const hearNo = () => {
      if (waitLeft === null) return;
      waitLeft = null;
      showNotice("Kapten lanjut dulu. Lo santai aja di sini, nanti bisa nyusul.");
    };
    const closeQuestion = () => {
      invitations.close();
      question.hidden = true;
    };
    const sayYes = () => {
      const { spot } = invitations;
      if (spot === null || trip || own) return;
      closeQuestion();
      load();
      trip = { spot, secondsLeft: CALL_SECONDS, isCalled: true };
      showSign(spots[spot]!.name, "ngajak istirahat");
      tellRoom(CALL, spot);
    };
    const sayLater = () => {
      if (invitations.spot === null) return;
      game.roomMessages.send(LATER, invitations.spot);
      closeQuestion();
    };
    const waitForAnswers = (seconds: number) => {
      if (waitLeft !== null) {
        const isHere = own !== null && game.leaderId !== null && guests.get(game.leaderId)?.spot === own.spot;
        if (isHere || !own) {
          waitLeft = null;
          showNotice("");
        } else if ((waitLeft -= seconds) <= 0) hearNo();
      }
      if (invitations.spot === null) return;
      if (own || trip || !game.isPlaying || game.screen === "finish" || game.leaderId !== ownId()) return sayLater();
      if (game.screen !== "ride") return;
      answerLeft -= seconds;
      question.style.setProperty("--left", String(Math.max(answerLeft / ANSWER_SECONDS, 0)));
      if (answerLeft <= 0) sayLater();
    };
    /** The bike may have been moved by something else, such as a new start. */
    const stop = () => {
      if (!own) return;
      own = null;
      countdown = holdLeft = goLeft = null;
      // A call to another spot goes on, and so does its sign.
      sign.hidden = trip === null;
      count.textContent = "";
      document.body.classList.remove("is-resting");
      isChoosing = false;
      poses.hidden = true;
      bar.hidden = false;
      tell();
    };
    const leave = () => {
      if (own) wayBack ??= FADE_SECONDS;
    };
    const startGoing = () => {
      goLeft = GO_SECONDS;
      isChoosing = false;
      showSign("Lanjut jalan", "ngajak jalan lagi");
    };
    /** The leader takes along whoever rests here too. */
    const rideOn = () => {
      if (!own || goLeft !== null || !isInCharge(ownId(), game.leaderId, guests, own.spot)) return;
      const { spot } = own;
      const hasCompany = [...guests].some(([id, guest]) => id !== ownId() && guest.spot === spot);
      if (game.leaderId !== ownId() || !hasCompany) return leave();
      tellRoom(GO, spot);
      startGoing();
    };
    const waitToGo = (seconds: number) => {
      if (goLeft === null || game.screen !== "ride") return;
      goLeft -= seconds;
      sign.style.setProperty("--left", String(Math.max(goLeft / GO_SECONDS, 0)));
      if (goLeft <= 0) leave();
    };
    const ride = (seconds: number) => {
      if (wayBack === null) return;
      const before = wayBack;
      wayBack -= seconds;
      if (own && before > 0 && wayBack <= 0) {
        const { s, d } = rideOffAt(road, spots[own.spot]!, own.place);
        stop();
        game.rideOn(s, d);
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
    const choosePose = (next: number) => {
      chosenPose = next;
      pose(next);
    };
    const lastPose = () => chosenPose ?? tools!.firstPoseOf(own!.place);
    /** Everybody turns round for the picture. */
    const countDown = () => {
      if (own) pose(own.pose || lastPose());
      isChoosing = false;
      countdown = COUNTDOWN_SECONDS;
    };
    const askForPhoto = () => {
      if (!own || countdown !== null || !isInCharge(ownId(), game.leaderId, guests, own.spot)) return;
      countDown();
      game.roomMessages.send(PHOTO, own.spot);
    };
    button("start").addEventListener("click", start);
    button("skip").addEventListener("click", () => {
      if (!own || !tools) return;
      own.seconds = Math.max(own.seconds, tools.SETTLED_SECONDS - FADE_SECONDS);
      tell();
    });
    button("pose").addEventListener("click", () => {
      if (!own) return;
      if (!own.pose) pose(lastPose());
      isChoosing = true;
    });
    button("view").addEventListener("click", () => pose(0));
    button("photo").addEventListener("click", askForPhoto);
    button("leave").addEventListener("click", rideOn);
    button("call").addEventListener("click", callEveryone);
    button("ask").addEventListener("click", askLeader);
    find(question, "#rest-yes").addEventListener("click", sayYes);
    find(question, "#rest-no").addEventListener("click", sayLater);

    game.roomMessages.on(HERE, (data, from) => {
      const guest = readGuest(data, spots);
      party.hear(from, guest, performance.now());
    });
    game.roomMessages.on(CALL, (data, from) => {
      const spot = readCall(data, spots);
      if (spot === null || from !== game.leaderId || trip || own?.spot === spot || !game.isPlaying || game.screen === "finish") return;
      load();
      trip = { spot, secondsLeft: CALL_SECONDS, isCalled: true };
      showSign(spots[spot]!.name, "ngajak istirahat");
    });
    game.roomMessages.on(ASK, (data, from) => {
      const spot = readCall(data, spots);
      const rider = game.roster.find(({ id }) => id === from);
      if (spot === null || !rider || game.leaderId !== ownId() || own || trip || game.screen !== "ride") return;
      if (!invitations.add(from, rider.name, spot)) return;
      answerLeft = ANSWER_SECONDS;
      const { name, s } = spots[spot]!;
      find(question, "b").textContent = name;
      find(question, "span").textContent = `${invitations.from} ngajak istirahat, ${distanceTo(s - road.progress(game.ride.s))}`;
      question.hidden = false;
    });
    game.roomMessages.on(LATER, (spot, from) => {
      if (own?.spot === spot && from === game.leaderId) hearNo();
    });
    game.roomMessages.on(GO, (spot, from) => {
      if (own && own.spot === spot && from === game.leaderId && goLeft === null && wayBack === null) startGoing();
    });
    game.roomMessages.on(PHOTO, (spot, from) => {
      if (own && own.spot === spot && countdown === null && isInCharge(from, game.leaderId, guests, own.spot)) countDown();
    });
    game.events.on("leave", () => {
      stop();
      endTrip();
      wayBack = null;
      closeQuestion();
      invitations.clear();
      asked.clear();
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
      return scene.film(ownId(), guests, isChoosing);
    });

    const findSpot = () => {
      const { s, d, speed, crashSecondsLeft } = game.ride;
      const isPulledOff = Math.abs(speed) < (near ? ROLLING : STOPPED) && crashSecondsLeft === 0 && Math.abs(d) > road.halfWidthAt(s) + PULLED_OFF;
      return game.screen === "ride" && !own && isPulledOff && !road.isOnFork(s) ? restSpotAt(spots, s, d) : undefined;
    };
    game.onFrame((seconds, now) => {
      travel(seconds);
      waitToGo(seconds);
      waitForAnswers(seconds);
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
      const canChoose = isChoosing && isSettled && countdown === null;
      poses.hidden = !canChoose;
      bar.hidden = canChoose;
      if (canChoose) [...poses.children].forEach((choice, index) => choice.ariaPressed = String(index === own!.pose - 1));
      button("name").textContent = spot.name;
      button("skip").hidden = isSettled;
      const isOwnChoice = isInCharge(ownId(), game.leaderId, guests, own.spot);
      button("leave").hidden = goLeft !== null || !isOwnChoice;
      button("pose").hidden = !isSettled || countdown !== null;
      button("view").hidden = !isSettled || !own.pose || countdown !== null;
      button("photo").hidden = !isSettled || countdown !== null || !isOwnChoice;
      button("call").hidden = !isSettled || countdown !== null || game.leaderId !== ownId() || now - calledAt < CALL_SECONDS * 1000
        || game.roster.every(({ id }) => guests.get(id)?.spot === own!.spot);
      button("ask").hidden = !isSettled || countdown !== null || game.leaderId === null || game.leaderId === ownId() || !isOwnChoice || asked.has(own.spot);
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
