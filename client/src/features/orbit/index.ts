import { MathUtils, Vector3 } from "three";
import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, slots } from "../../game/shell";
import { lowestCamera, Orbit } from "./orbit";

const BIKE_MIDDLE = 0.75;
const PANEL_RETURN_MS = 1200;
const WHEEL_ZOOM = 0.0015;

export default {
  mount(game) {
    const { camera, renderer } = game.stage;
    const canvas = renderer.domElement;
    const orbit = new Orbit();
    const target = new Vector3();
    const fingers = new Map<number, { x: number; y: number }>();
    let isSpinning = true;
    let isLooking = false;
    let panelTimer: ReturnType<typeof setTimeout> | undefined;

    slots.pause.append(build(`<p id="look-hint">Geser layar buat lihat motor</p>`));

    const heading = () => game.road.at(game.ride.s).heading + game.ride.heading;
    const aim = () => target.copy(game.bike.root.position).setY(game.bike.root.position.y + BIKE_MIDDLE);
    const canLook = () => !game.isPlaying || game.screen === "pause";

    const startLooking = () => {
      isSpinning = false;
      if (!isLooking && game.screen === "pause") orbit.startFrom(camera.position, aim(), heading());
      isLooking = true;
      clearTimeout(panelTimer);
      document.body.classList.add("is-looking");
    };
    const returnPanel = () => {
      clearTimeout(panelTimer);
      panelTimer = setTimeout(() => document.body.classList.remove("is-looking"), PANEL_RETURN_MS);
    };
    /** Distance between two fingers, or 0 for any other number of them. */
    const spread = () => {
      const [first, second, third] = [...fingers.values()];
      return first && second && !third ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
    };

    canvas.addEventListener("pointerdown", (event: PointerEvent) => {
      if (!canLook()) return;
      canvas.setPointerCapture(event.pointerId);
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    });
    canvas.addEventListener("pointermove", (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (!finger || !canLook()) return;
      startLooking();
      const before = spread();
      const right = event.clientX - finger.x;
      const down = event.clientY - finger.y;
      Object.assign(finger, { x: event.clientX, y: event.clientY });
      if (fingers.size === 1) orbit.drag(right, down);
      else if (before > 0) orbit.zoom(spread() / before);
    });
    const lift = (event: PointerEvent) => {
      if (fingers.delete(event.pointerId) && fingers.size === 0) returnPanel();
    };
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);
    canvas.addEventListener("wheel", (event: WheelEvent) => {
      if (!canLook()) return;
      startLooking();
      orbit.zoom(Math.exp(-event.deltaY * WHEEL_ZOOM));
      returnPanel();
    }, { passive: true });

    game.events.on("screen", (screen) => {
      isLooking = false;
      fingers.clear();
      clearTimeout(panelTimer);
      document.body.classList.remove("is-looking");
      if (screen !== "menu") return;
      isSpinning = true;
      orbit.showOff();
    });

    // The cockpit view claims every frame it can, so this one has to come first.
    game.cameraViews.unshift((_, seconds) => {
      if (game.isPlaying && !(game.screen === "pause" && isLooking)) return false;
      if (isSpinning) orbit.spin(seconds);
      orbit.place(camera.position, aim(), heading());
      camera.position.y = Math.max(camera.position.y, lowestCamera(game.road, game.ride.s, camera.position.x, camera.position.z));
      camera.fov = camera.aspect < 1 ? 74 : 50;
      camera.updateProjectionMatrix();
      camera.lookAt(target);
      if (!game.isPlaying) {
        // Moves the bike to the middle of what the menu leaves free, beside it or above it.
        const { offsetWidth, offsetHeight } = find(document.body, "#menu");
        const covered = offsetWidth / window.innerWidth;
        const halfHeight = Math.tan(MathUtils.degToRad(camera.fov / 2));
        if (covered < 0.8) camera.rotateY(Math.atan(covered * halfHeight * camera.aspect));
        else camera.rotateX(-Math.atan(Math.min(offsetHeight / window.innerHeight, 0.7) * halfHeight));
      }
      return true;
    });
  },
} satisfies Feature;
