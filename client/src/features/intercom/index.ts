import "./style.css";
import type { Feature } from "../../game/feature";
import { settingRow, type Volume, volumeRow, VOLUMES } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, showNotice, slots } from "../../game/shell";
import { createMicrophoneHelp } from "./microphone-help";
import { isSameGroup, Presence } from "./presence";
import { createSheet } from "./sheet";
import { type MicrophoneProblem, Refused, Squadline, type Status } from "./squadline/squadline";
import { createTalkButton } from "./talk-button";
import { talkLookOf } from "./talk-look";
import { muteKey, mutesToChange, playerOf } from "./voices";

/** Long enough to answer a message and come back. */
const HIDDEN_MICROPHONE_MS = 60_000;
/** Said again now and then, because a message can be lost. */
const PRESENCE_REPEAT_MS = 5000;
const PROBLEMS: readonly string[] = ["denied", "missing", "busy"] satisfies MicrophoneProblem[];
const STATUS: Record<Status, string> = {
  off: "Obrolan lagi mati.",
  connecting: "Nyambungin suara...",
  on: "Suara nyambung.",
  reconnecting: "Suara putus, nyoba lagi...",
  failed: "Suara nggak bisa nyambung.",
};

const power = defineSetting("intercom", ["on", "off"]);
const way = defineSetting("intercom-way", ["hold", "press"]);
const volume = defineSetting<Volume>("intercom-volume", VOLUMES);

async function exchange(pass: string, offer: string): Promise<string> {
  const reply = await fetch("/api/voice", { method: "POST", headers: { Authorization: `Bearer ${pass}` }, body: offer });
  if (reply.ok) return reply.text();
  const isFinal = reply.status >= 400 && reply.status < 500;
  throw new (isFinal ? Refused : Error)(`status ${reply.status}`);
}

/** Lets the riders of a room talk to each other through the server. Without a voice pass nothing shows. */
export default {
  isOffByDefault: true,
  mount(game) {
    if (!("RTCPeerConnection" in window)) return;
    let pass: string | null = null;
    /** A finger or the key holds the button. */
    let isHeld = false;
    /** Switched on with one press. */
    let isLeftOn = false;
    let isAsking = false;
    let hasTalked = false;
    const muted = new Set<string>();
    const presence = new Presence();
    let toldConnected = false;
    const voice = new Squadline({ exchange: (offer) => exchange(pass ?? "", offer), keepMicrophone: Infinity });

    const problem = () => (PROBLEMS.includes(voice.state.microphone) ? (voice.state.microphone as MicrophoneProblem) : null);
    const explain = () => {
      if (game.screen !== "ride") return sheet.root.open || sheet.root.showModal();
      showNotice("Mikrofon belum nyala. Buka Jeda, terus Obrolan.");
    };
    const talk = async () => {
      const isReady = await voice.talk();
      if (problem()) {
        isHeld = isLeftOn = false;
        update();
        explain();
      } else if (!hasTalked && voice.state.microphone === "ready") {
        hasTalked = true;
        if (!isReady) showNotice(`Mikrofon siap. ${way.value === "hold" ? "Tahan" : "Pencet"} tombolnya buat ngomong.`);
        else if (way.value === "press") showNotice("Mic nyala terus. Pakai earphone biar nggak gema.");
      }
    };
    const update = () => {
      const shouldTalk = pass !== null && !document.hidden && (isHeld || isLeftOn);
      if (shouldTalk === isAsking) return;
      isAsking = shouldTalk;
      if (shouldTalk) void talk();
      else voice.hush();
      show();
    };
    const press = () => {
      if (way.value === "press") isLeftOn = !isLeftOn;
      else isHeld = true;
      update();
    };
    const release = () => {
      isHeld = false;
      update();
    };

    const [rideTalk, lobbyTalk] = ["intercom-ride", "intercom-lobby"].map((id) => createTalkButton(id, { onPress: press, onRelease: release }));
    const help = createMicrophoneHelp({
      onRetry: () => void voice.talk().then(() => isAsking || voice.hush()),
      onMicrophone: (stream) => voice.useMicrophone(stream),
    });
    const sheet = createSheet(help.root, (rider) => {
      const key = muteKey(rider);
      if (!muted.delete(key)) muted.add(key);
      applyMutes();
      show();
    });
    const openers = ["Obrolan", "Siapa aja"].map((text) => {
      const opener = build(`<button type="button" class="intercom-open"></button>`);
      opener.textContent = text;
      opener.addEventListener("click", () => sheet.root.showModal());
      return opener;
    });
    const rideButton = rideTalk!.root;
    const [fromPause, fromLobby] = openers;
    const lobby = build(`<div id="intercom-gathering"></div>`);
    lobby.append(lobbyTalk!.root, fromLobby!);
    slots.controls.append(rideButton);
    slots.lobby.append(lobby);
    slots.pause.append(fromPause!);
    slots.screens.append(sheet.root);
    slots.settings.sound.append(
      settingRow("Ngobrol di room", power, [["on", "Nyala"], ["off", "Mati"]]),
      settingRow("Cara ngomong", way, [["hold", "Tahan tombol"], ["press", "Sekali pencet"]]),
      volumeRow("Suara obrolan", volume, () => voice.resume()),
    );

    const applyMutes = () => {
      const { speaking, slots: heard, muted: known } = voice.state;
      const members = new Set([...speaking, ...heard, ...known].filter((member) => member !== null));
      for (const { member, isMuted } of mutesToChange([...members], known, game.roster, muted)) voice.mute(member, isMuted);
    };
    const showSpeaking = () => {
      const { speaking: members, muted: silent, isTalking } = voice.state;
      const heard = members.filter((member) => !silent.includes(member)).map(playerOf);
      const speaking = new Set(heard.filter((id) => isTalking || id !== game.ownId));
      if (isSameGroup(speaking, game.speaking)) return;
      game.speaking = speaking;
      game.events.emit("speaking", undefined);
    };
    const isConnected = () => pass !== null && voice.state.status === "on";
    const tellPresence = () => {
      toldConnected = isConnected();
      game.roomMessages.send("intercom.connected", toldConnected);
    };
    const showPresence = () => {
      const inVoice = presence.riders(game.ownId, isConnected());
      if (isSameGroup(inVoice, game.inVoice)) return;
      game.inVoice = inVoice;
      game.events.emit("inVoice", undefined);
    };
    const show = () => {
      showPresence();
      for (const element of [rideButton, lobby, fromPause!]) element.hidden = pass === null;
      const talkLook = talkLookOf(voice.state, isAsking, way.value);
      rideTalk!.show(talkLook, talkLook.short);
      lobbyTalk!.show(talkLook, talkLook.label);
      help.show(problem());
      sheet.show({ roster: game.roster, ownId: game.ownId, status: STATUS[voice.state.status], speaking: game.speaking, inVoice: game.inVoice, muted });
    };
    voice.on("change", () => {
      applyMutes();
      showSpeaking();
      if (isConnected() !== toldConnected) tellPresence();
      show();
    });
    game.roomMessages.on("intercom.connected", (connected, from) => {
      presence.hear(connected, from);
      show();
    });
    setInterval(() => pass !== null && tellPresence(), PRESENCE_REPEAT_MS);

    const follow = () => {
      const isOver = power.value === "off" || game.roomCode === null;
      const wanted = isOver ? null : game.voicePass;
      if (isOver) voice.close();
      if (wanted !== pass) {
        voice.disconnect();
        pass = wanted;
        isAsking = false;
        if (pass) voice.listen();
        update();
      }
      if (pass === null) sheet.root.close();
      presence.keepOnly(game.roster);
      tellPresence();
      show();
    };
    game.events.on("roster", follow);
    power.watch(follow);
    way.watch(() => {
      isHeld = isLeftOn = false;
      update();
      show();
    });
    volume.watch((value) => (voice.volume = Number(value) / 100));
    game.events.on("screen", release);
    game.events.on("leave", () => {
      isHeld = isLeftOn = hasTalked = false;
      muted.clear();
      update();
    });
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
    document.addEventListener("visibilitychange", () => {
      update();
      clearTimeout(hiddenTimer);
      if (document.hidden) hiddenTimer = setTimeout(() => voice.releaseMicrophone(), HIDDEN_MICROPHONE_MS);
    });
    window.addEventListener("blur", release);
    game.onKey("KeyT", press);
    window.addEventListener("keyup", ({ code }) => code === "KeyT" && release());
    for (const tap of ["pointerup", "click"]) document.addEventListener(tap, () => voice.resume());
  },
} satisfies Feature;
