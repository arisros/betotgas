import "./style.css";
import { visitRoute } from "../../game/chosen-route";
import type { Feature } from "../../game/feature";
import type { Game } from "../../game/game";
import { build, find, icon, MICROPHONE, showNotice, slots } from "../../game/shell";
import { MAX_PLAYERS, RideFlag } from "../../net/codec";
import { secondsSince, SEND_INTERVAL_MS, SendClock, type Tick } from "../../net/send-clock";
import { Room, type Leader, type RejectReason, type RosterEntry } from "../../net/room";
import { Friends } from "./friends";
import { nextStep } from "./gathering";
import { createLeadMark, leadNews } from "./lead";
import { createLobby } from "./lobby";
import { keepPhoneKey } from "./phone-key";
import { Preparation } from "./preparation";
import { checkRoute, rejoinAfterLoading, takeRejoin } from "./room-route";

const SHARE_STEP = 0.05;
const SHARE_REPEAT_MS = 2000;
const INVITE = `<circle cx="9" cy="8" r="3.4"/><path d="M2.8 19.5c0-3.6 2.8-5.6 6.2-5.6s6.2 2 6.2 5.6M18.5 8v6M15.5 11h6"/>`;
const REJECTIONS: Record<RejectReason, string> = {
  full: `Room ini udah penuh, maksimal ${MAX_PLAYERS} motor.`,
  version: "Versi game berubah. Muat ulang halaman ini.",
  invalid: "Nama atau kode touring ditolak server.",
};
const ROUTE_PROBLEMS = {
  unknown: "Rute room ini belum ada di game lo. Muat ulang halaman ini.",
  moved: "Room ini udah ganti rute. Masuk lagi buat ikut.",
};

/** The ride was last worked out at `rodeAt`. */
function sendRide(room: Room, { ride, input, controls, screen, telemetry, road }: Game, rodeAt: number, { moment, intervals }: Tick): void {
  const isPaused = document.hidden || screen === "pause";
  let flags = 0;
  if (input.frontBrake > 0.05 || input.rearBrake > 0.05) flags |= RideFlag.brake;
  if (controls.isHonking) flags |= RideFlag.horn;
  if (ride.crashSecondsLeft > 0) flags |= RideFlag.crashed;
  if (isPaused) flags |= RideFlag.paused;
  if (ride.standing > 0.5) flags |= RideFlag.standing;
  const { heading, lean, wheelie } = ride;
  const speed = isPaused ? 0 : ride.speed;
  const metres = speed * secondsSince(rodeAt, moment);
  const s = road.advance(ride.s, metres * Math.cos(heading), ride.d);
  const d = ride.d + metres * Math.sin(heading);
  if (road.isOnFork(s)) flags |= RideFlag.fork;
  room.send({
    flags, s: road.progress(s), d, heading, lean, wheelie, speed,
    steer: input.steer, gesture: 0, engine: telemetry.engineSpeed,
  }, intervals);
}

function riderRow({ id, name, color }: RosterEntry, ownId: number, leader: Leader | null): HTMLElement {
  const row = build(`<li><i></i>${icon(MICROPHONE)}<span></span></li>`);
  row.dataset.rider = String(id);
  find(row, "i").style.setProperty("--color", color);
  find(row, "span").textContent = id === ownId ? `${name} (lo)` : name;
  if (leader?.id === id) find(row, "i").after(createLeadMark(leader));
  return row;
}

async function invite(roomCode: string | null, route: string): Promise<void> {
  const address = new URL(location.href);
  address.searchParams.set("route", route);
  const url = address.href;
  try {
    if (navigator.share) await navigator.share({ title: "Betot Gas", text: "Touring bareng yuk", url });
    else {
      await navigator.clipboard.writeText(url);
      showNotice("Link room disalin");
    }
  } catch (error) {
    const wasCancelled = error instanceof DOMException && error.name === "AbortError";
    if (!wasCancelled) showNotice(`Kode touring: ${roomCode}`);
  }
}

export default {
  mount(game) {
    const riders = build(`<ol id="riders"></ol>`);
    const share = build(
      `<button type="button" id="share" aria-label="Ajak teman" hidden>${icon(INVITE)}<span>Ajak teman</span></button>`,
    );
    slots.hud.append(riders);
    slots.tools.append(share);
    share.addEventListener("click", () => invite(game.roomCode, game.road.route.id));

    const { looks } = game.models;
    const preparation = new Preparation(looks, () => {
      friends.dress();
      refreshLobby();
    });
    const friends = new Friends(game, preparation);
    let room: Room | null = null;
    const phone = keepPhoneKey();
    let roster: RosterEntry[] = [];
    let ownId: number | null = null;
    let leader: Leader | null = null;
    const shares = new Map<number, number>();
    const riding = new Set<number>();
    let sentShare = -1;
    let sentAt = 0;

    const lobby = createLobby({
      onStart: () => game.setOff(),
      onInvite: () => void invite(game.roomCode, game.road.route.id),
      onLeave: () => game.leave(),
    });
    const showVoices = () => {
      for (const row of document.querySelectorAll<HTMLElement>("#riders li, #lobby li")) {
        const id = Number(row.dataset.rider);
        row.classList.toggle("is-speaking", game.speaking.has(id));
        row.classList.toggle("is-in-voice", game.inVoice.has(id));
      }
    };
    game.events.on("speaking", showVoices);
    game.events.on("inVoice", showVoices);
    const refreshLobby = () => {
      if (game.screen !== "lobby") return;
      const gathering = { riders: roster, ownId, leader, shares, riding, isReady: preparation.isReady && looks.has(game.profile) };
      if (nextStep(gathering).mustFollow) game.setOff();
      else lobby.show({ ...gathering, ownShare: preparation.share });
      showVoices();
    };
    const setRoster = (players: RosterEntry[], id: number | null, newLeader: Leader | null) => {
      const news = leadNews(leader, newLeader, players, id);
      if (news) showNotice(news);
      leader = newLeader;
      roster = players;
      ownId = id;
      Object.assign(game, { roster, ownId, leaderId: leader?.id ?? null });
      const isLeading = id !== null && leader?.id === id;
      game.changeRoomRoute = isLeading ? (route) => room?.changeRoute(route) : null;
      for (const known of [shares, riding]) {
        for (const rider of known.keys()) if (!players.some((player) => player.id === rider)) known.delete(rider);
      }
      riders.replaceChildren(...players.map((player) => riderRow(player, id ?? -1, leader)));
      friends.setRoster(players.filter((player) => player.id !== id));
      preparation.prepare(players.length > 0 ? [{ ...game.profile }, ...players] : []);
      sentShare = -1;
      showVoices();
      refreshLobby();
      game.events.emit("roster", undefined);
    };
    /** Repeated now and then, because a message can be lost and the server drops a phone that stays silent. */
    const sendShare = () => {
      const { share } = preparation;
      const now = performance.now();
      const isNews = share !== sentShare && (share === 1 || sentShare < 0 || Math.abs(share - sentShare) >= SHARE_STEP);
      if (!isNews && now - sentAt < SHARE_REPEAT_MS) return;
      sentShare = share;
      sentAt = now;
      game.roomMessages.send("room.share", share);
    };
    game.roomMessages.on("room.share", (share, from) => {
      if (typeof share !== "number" || !(share >= 0 && share <= 1)) return;
      shares.set(from, share);
      refreshLobby();
    });
    game.events.on("screen", refreshLobby);
    game.events.on("profile", () => room?.changeProfile(game.profile));

    /** True when this phone is on the route of the room. Otherwise it leaves, to follow the room or for good. */
    const isOnRouteOf = (code: string, roomRoute: string | undefined, isBackOnTheRoad: boolean): boolean => {
      const check = checkRoute(roomRoute, game.road.route, isBackOnTheRoad);
      if (check === "same") return true;
      if (check === "follow") {
        room?.disconnect();
        rejoinAfterLoading(code);
        visitRoute(roomRoute!);
      } else game.leave(ROUTE_PROBLEMS[check]);
      return false;
    };

    game.events.on("start", (code) => {
      if (!code) return;
      let wasConnected = false;
      lobby.open(code, game.road.route.name);
      room = new Room(code, { ...game.profile }, game.road.route.id, phone, {
        onRoster(players, id, roomRoute, roomLeader) {
          if (!isOnRouteOf(code, roomRoute, false)) return;
          game.parkingSpot = id;
          setRoster(players, id, roomLeader);
        },
        onStates(states) {
          friends.receive(states);
          for (const { id } of states) if (id !== ownId) riding.add(id);
          refreshLobby();
        },
        onConnectionChange(isConnected, roomRoute, voicePass) {
          if (isConnected && !isOnRouteOf(code, roomRoute, game.isPlaying)) return;
          game.voicePass = voicePass ?? null;
          if (isConnected) showNotice(wasConnected ? "Nyambung lagi" : "");
          else {
            setRoster([], null, null);
            showNotice("Koneksi putus, nyoba lagi...", true);
          }
          wasConnected ||= isConnected;
        },
        onMessage: (name, data, from) => game.roomMessages.receive(name, data, from),
        onRejected: (reason) => game.leave(REJECTIONS[reason]),
      });
      const joined = room;
      game.roomMessages.connect((name, data) => joined.sendMessage(name, data));
      share.hidden = false;
      history.replaceState(null, "", `#${code}`);
    });

    game.events.on("leave", () => {
      room?.leave();
      game.parkingSpot = 0;
      game.roomMessages.connect(null);
      room = null;
      game.voicePass = null;
      setRoster([], null, null);
      share.hidden = true;
      showNotice("");
      history.replaceState(null, "", location.pathname + location.search);
    });

    const rejoinCode = takeRejoin();
    // The first frame prepares the shaders, which can hold a slow phone for longer than the server waits for a join.
    let framesBeforeRejoin = rejoinCode ? 2 : 0;
    game.onFrame(() => {
      if (framesBeforeRejoin === 0 || --framesBeforeRejoin > 0) return;
      queueMicrotask(() => {
        if (rejoinCode && game.screen === "menu") game.start(rejoinCode);
      });
    });

    const sendClock = new SendClock();
    let rodeAt = 0;
    game.onFrame((seconds, now) => {
      rodeAt = now;
      friends.update(seconds, now);
    });
    setInterval(() => {
      if (room && game.isPlaying) sendRide(room, game, rodeAt, sendClock.next(performance.now()));
      if (game.screen === "lobby") sendShare();
    }, SEND_INTERVAL_MS);
  },
} satisfies Feature;
