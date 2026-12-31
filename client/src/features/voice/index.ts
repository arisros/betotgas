import "./style.css";
import type { Feature } from "../../game/feature";
import { defineSetting } from "../../game/settings";
import { settingRow } from "../../game/setting-rows";
import { build, find, icon, showNotice, slots } from "../../game/shell";
import { Calls } from "./calls";
import { microphoneProblem, openMicrophone } from "./microphone";
import { openPhoneLine } from "./phone-line";
import { createToken, DescriptionReader, readPresence, SlowSender, splitDescription } from "./signals";

const PRESENCE_REPEAT_MS = 3000;
const MICROPHONE = `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/><path class="slash" d="M4 4l16 16"/>`;

const friendVoices = defineSetting("friend-voices", ["on", "off"]);

interface Stay {
  me: string;
  calls: Calls;
  reader: DescriptionReader;
  sender: SlowSender;
  timer: ReturnType<typeof setInterval>;
}

export default {
  mount(game) {
    if (!("RTCPeerConnection" in window)) return;
    const panel = build(`
      <div id="voice" hidden>
        <p></p>
        <button type="button" id="mic" aria-label="Mic" aria-pressed="false">${icon(MICROPHONE)}</button>
      </div>`);
    const button = find<HTMLButtonElement>(panel, "#mic");
    slots.controls.append(panel);
    slots.settings.sound.append(settingRow("Suara teman lewat mic", friendVoices, [["on", "Nyala"], ["off", "Mati"]]));

    let stay: Stay | null = null;
    let microphone: MediaStreamTrack | null = null;
    /** Voices the browser refused to play before a tap. */
    const waitingForTap = new Set<HTMLAudioElement>();

    const play = (speaker: HTMLAudioElement) => {
      speaker.play().then(() => waitingForTap.delete(speaker), () => speaker.srcObject && waitingForTap.add(speaker));
    };
    const showTalking = () => {
      find(panel, "p").textContent = stay?.calls.talking.join(", ") ?? "";
    };
    /** Nobody hears a rider who switched to another app. */
    const isTalking = () => microphone !== null && !document.hidden;
    const tellRoom = () => {
      if (!stay) return;
      game.roomMessages.send("voice.presence", {
        me: stay.me, name: game.profile.name, isTalking: isTalking(), isListening: friendVoices.value === "on",
      });
    };
    const refresh = () => {
      button.setAttribute("aria-pressed", String(microphone !== null));
      if (microphone) microphone.enabled = isTalking();
      stay?.calls.setOwn({ isTalking: isTalking(), isListening: friendVoices.value === "on" }, microphone, performance.now());
      tellRoom();
    };
    const turnOff = () => {
      microphone?.stop();
      microphone = null;
      refresh();
    };

    button.addEventListener("click", async () => {
      if (microphone) return turnOff();
      if (!navigator.mediaDevices) return showNotice("Mic cuma jalan di alamat https.");
      const asked = stay;
      button.disabled = true;
      try {
        const track = await openMicrophone();
        if (!stay || stay !== asked) return track.stop();
        microphone = track;
        track.addEventListener("ended", () => {
          if (microphone === track) turnOff();
        });
        refresh();
        showNotice("Mic nyala, temen lo bisa denger");
      } catch (error) {
        showNotice(microphoneProblem(error));
      } finally {
        button.disabled = false;
      }
    });
    friendVoices.watch(refresh);
    document.addEventListener("visibilitychange", refresh);
    document.addEventListener("click", () => waitingForTap.forEach(play));

    game.roomMessages.on("voice.presence", (data) => {
      const presence = readPresence(data);
      if (!stay || !presence) return;
      const before = stay.calls.meet(presence, performance.now());
      if (!before) stay.sender.push(tellRoom);
      if (presence.isTalking && !before?.isTalking) showNotice(`${presence.name} nyalain mic`);
      showTalking();
    });
    game.roomMessages.on("voice.line", (data) => {
      const description = stay?.reader.read(data);
      // A broken description leaves the line silent, and the caller tries again.
      if (description) stay?.calls.receive(description).catch(() => {});
    });

    game.events.on("start", (code) => {
      if (!code) return;
      const me = createToken();
      const sender = new SlowSender();
      const calls = new Calls(me, {
        openLine: (onState) => openPhoneLine(onState, play),
        send: (description) =>
          sender.push(...splitDescription(description).map((part) => () => game.roomMessages.send("voice.line", part))),
        onUnreachable: (name) => showNotice(`Suara ke ${name} nggak nyambung`),
      });
      const timer = setInterval(() => {
        calls.update(performance.now());
        showTalking();
        tellRoom();
      }, PRESENCE_REPEAT_MS);
      stay = { me, calls, reader: new DescriptionReader(me), sender, timer };
      panel.hidden = false;
      refresh();
    });
    game.events.on("leave", () => {
      if (!stay) return;
      clearInterval(stay.timer);
      stay.sender.clear();
      stay.calls.close();
      stay = null;
      waitingForTap.clear();
      panel.hidden = true;
      turnOff();
      showTalking();
    });
  },
} satisfies Feature;
