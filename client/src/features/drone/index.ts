import { MathUtils } from "three";
import "./style.css";
import type { Feature } from "../../game/feature";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, find, icon, showNotice, slots } from "../../game/shell";
import { Drone, type FilmedBike, type Sticks } from "./drone";

const visibility = defineSetting("drone-button", ["shown", "hidden"]);

const MODES = ["follow", "orbit", "free"] as const;
type Mode = (typeof MODES)[number];
const LABELS: Record<Mode, string> = { follow: "Ikut", orbit: "Keliling", free: "Terbang" };

const DRONE = `<circle cx="5.5" cy="6.5" r="3"/><circle cx="18.5" cy="6.5" r="3"/><path d="M5.5 6.5L10 11h4l4.5-4.5M10 11v4h4v-4M10 15l-2.5 4M14 15l2.5 4"/>`;
const UP = `<path d="M5 15l7-7 7 7"/>`;
const DOWN = `<path d="M5 9l7 7 7-7"/>`;

const FULL_STICK_PIXELS = 60;
const LOOK_PER_PIXEL = 0.006;
const LOOK_PER_SECOND = 1.4;
/** Slow enough for the drone to overtake the bike. */
const AUTOPILOT_SPEED = 8;

const KEYS: Record<string, Partial<Sticks & { turn: number; tilt: number }>> = {
  KeyW: { forward: 1 }, KeyS: { forward: -1 }, KeyA: { right: -1 }, KeyD: { right: 1 }, KeyE: { up: 1 }, KeyQ: { up: -1 },
  ArrowLeft: { turn: -1 }, ArrowRight: { turn: 1 }, ArrowUp: { tilt: 1 }, ArrowDown: { tilt: -1 },
};

/** Calls back with how far the finger is from where it landed and how far it moved since the last call. */
function onDrag(pad: HTMLElement, moved: (fromStart: [number, number], step: [number, number]) => void, lifted = () => {}): void {
  let finger: { id: number; start: [number, number]; last: [number, number] } | null = null;
  pad.addEventListener("pointerdown", (event) => {
    if (finger) return;
    event.preventDefault();
    pad.setPointerCapture(event.pointerId);
    const place: [number, number] = [event.clientX, event.clientY];
    finger = { id: event.pointerId, start: place, last: place };
  });
  pad.addEventListener("pointermove", (event) => {
    if (finger?.id !== event.pointerId) return;
    const { start, last } = finger;
    finger.last = [event.clientX, event.clientY];
    moved([event.clientX - start[0], event.clientY - start[1]], [event.clientX - last[0], event.clientY - last[1]]);
  });
  pad.addEventListener("lostpointercapture", (event) => {
    if (finger?.id !== event.pointerId) return;
    finger = null;
    lifted();
  });
}

export default {
  mount(game) {
    const { camera } = game.stage;
    const drone = new Drone(game.road, (x, z) => game.groundHeight(x, z));
    const thumb = { forward: 0, right: 0 };
    const heldKeys = new Set<string>();
    let climb = 0;
    let mode: Mode | null = null;
    let lastMode: Mode = "follow";
    let hasStarted = false;

    const button = build(`<button type="button" id="drone" aria-label="Kamera drone" aria-pressed="false">${icon(DRONE)}</button>`);
    const modes = build(`<div id="drone-modes" role="group" aria-label="Mode drone"></div>`);
    const modeButtons = MODES.map((name) => {
      const choice = build(`<button type="button">${LABELS[name]}</button>`);
      choice.addEventListener("click", () => show(name));
      return choice;
    });
    modes.append(...modeButtons);
    const pads = build(`
      <div id="drone-pads">
        <div id="drone-move"><span>Geser buat terbang</span></div>
        <div id="drone-look"><span>Geser buat nengok</span></div>
        <button type="button" id="drone-up" aria-label="Naik">${icon(UP)}</button>
        <button type="button" id="drone-down" aria-label="Turun">${icon(DOWN)}</button>
      </div>`);
    slots.hud.prepend(pads);
    slots.hud.append(modes);
    slots.tools.append(button);
    const fromPause = build(`<button type="button" id="drone-from-pause">Kamera drone</button>`);
    slots.pause.append(fromPause);

    const bike = (): FilmedBike => ({ ...game.ride, position: game.bike.root.position });

    const updateAutopilot = () => {
      game.autopilotSpeed = mode === "free" && game.screen === "ride" ? AUTOPILOT_SPEED : null;
    };

    const show = (next: Mode | null) => {
      if (next === mode) return;
      mode = next;
      hasStarted = false;
      if (next) lastMode = next;
      Object.assign(thumb, { forward: 0, right: 0 });
      climb = 0;
      document.body.classList.toggle("is-droning", next !== null);
      document.body.classList.toggle("is-flying", next === "free");
      button.setAttribute("aria-pressed", String(next !== null));
      modeButtons.forEach((choice, index) => choice.setAttribute("aria-pressed", String(MODES[index] === next)));
      if (next === "free") showNotice("Motor jalan sendiri, lo yang pegang drone");
      updateAutopilot();
    };
    show(null);
    slots.settings.view.append(settingRow("Tombol drone", visibility, [["shown", "Tampil"], ["hidden", "Sembunyi"]]));
    visibility.watch((value) => {
      button.hidden = fromPause.hidden = value === "hidden";
      if (button.hidden) show(null);
    });

    button.addEventListener("click", () => show(mode ? null : lastMode));
    fromPause.addEventListener("click", () => {
      game.show("ride");
      show(lastMode);
    });
    game.onKey("KeyV", () => show(mode ? null : lastMode));
    game.onKey("KeyB", () => {
      if (mode) show(MODES[(MODES.indexOf(mode) + 1) % MODES.length]!);
    });

    onDrag(find(pads, "#drone-move"), ([right, down]) => {
      thumb.right = MathUtils.clamp(right / FULL_STICK_PIXELS, -1, 1);
      thumb.forward = MathUtils.clamp(-down / FULL_STICK_PIXELS, -1, 1);
    }, () => Object.assign(thumb, { forward: 0, right: 0 }));
    // The scene follows the finger, so the drone looks the other way.
    onDrag(find(pads, "#drone-look"), (_, [right, down]) => drone.look(-right * LOOK_PER_PIXEL, down * LOOK_PER_PIXEL));
    for (const [selector, direction] of [["#drone-up", 1], ["#drone-down", -1]] as const) {
      const lever = find(pads, selector);
      lever.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        lever.setPointerCapture(event.pointerId);
        climb = direction;
      });
      lever.addEventListener("lostpointercapture", () => {
        if (climb === direction) climb = 0;
      });
    }
    window.addEventListener("keydown", ({ code }) => {
      if (code in KEYS) heldKeys.add(code);
    });
    window.addEventListener("keyup", ({ code }) => heldKeys.delete(code));
    window.addEventListener("blur", () => heldKeys.clear());

    game.events.on("screen", updateAutopilot);
    game.events.on("leave", () => show(null));

    const fly = (seconds: number) => {
      const sticks = { ...thumb, up: climb, turn: 0, tilt: 0 };
      for (const code of heldKeys) {
        for (const [name, value] of Object.entries(KEYS[code]!)) sticks[name as keyof typeof sticks] += value;
      }
      drone.look(sticks.turn * LOOK_PER_SECOND * seconds, sticks.tilt * LOOK_PER_SECOND * seconds);
      drone.fly(bike(), sticks, seconds);
    };

    // The cockpit view claims every frame it can, so this one has to come first.
    game.cameraViews.unshift((_, frameSeconds) => {
      if (!mode || !game.isPlaying) return false;
      const seconds = game.screen === "pause" ? 0 : frameSeconds;
      if (!hasStarted) {
        if (mode === "free") drone.startFlying(camera.position, bike());
        else drone.startFrom(camera.position, bike());
        hasStarted = true;
      }
      if (mode === "follow") drone.follow(bike(), seconds);
      else if (mode === "orbit") drone.circle(bike(), seconds);
      else fly(seconds);
      drone.place(camera, mode === "free");
      return true;
    });
  },
} satisfies Feature;
