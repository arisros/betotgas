import { Color, MathUtils } from "three";
import "./style.css";
import { HELMET_VIEWS } from "../../content/helmet-views";
import { dressedAs, VISOR_COLORS } from "../../content/rider-look";
import type { Feature } from "../../game/feature";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, slots } from "../../game/shell";
import { pixelAt } from "./picture";

/** Screen pixels for every pixel of the picture. The browser smooths it, so the edge is out of focus. */
const COARSENESS = 5;
/** The picture is larger than the screen, as in `style.css`, so it can move without a gap. */
const OVERSIZE = 1.08;
/** Shares of the short side of the screen that the helmet lags behind the eyes. */
const LEAN_SWAY = 0.035;
const BRAKE_NOD = 0.02;
const JOLT_NOD = 0.03;
const FOLLOWS_PER_SECOND = 9;

const helmetView = defineSetting("helmet-view", ["on", "off"]);

export default {
  mount(game) {
    const canvas = build<HTMLCanvasElement>(`<canvas id="helmet-view" aria-hidden="true" hidden></canvas>`);
    const screen = game.stage.renderer.domElement;
    screen.after(canvas);
    slots.settings.view.append(settingRow("Bingkai helm", helmetView, [["on", "Nyala"], ["off", "Mati"]]));

    let isAllowed = true;
    let hasPicture = false;
    let drawn = "";
    const sway = { across: 0, down: 0 };
    game.stage.onQuality(({ hasOverlay }) => (isAllowed = hasOverlay));

    const draw = () => {
      const { helmet, colors } = dressedAs(game.profile);
      const view = HELMET_VIEWS[helmet];
      const { clientWidth, clientHeight } = screen;
      hasPicture = view !== undefined && clientWidth > 0;
      const visor = colors.visor ?? VISOR_COLORS[0]!.id;
      const wanted = [helmet, visor, clientWidth, clientHeight].join();
      if (!view || !hasPicture || wanted === drawn) return;
      drawn = wanted;
      canvas.width = Math.ceil((clientWidth * OVERSIZE) / COARSENESS);
      canvas.height = Math.ceil((clientHeight * OVERSIZE) / COARSENESS);
      const context = canvas.getContext("2d")!;
      const picture = context.createImageData(canvas.width, canvas.height);
      const { r, g, b } = new Color(visor).convertLinearToSRGB();
      const shieldColor = [r * 255, g * 255, b * 255] as const;
      for (let y = 0; y < canvas.height; y++) {
        const up = (1 - (2 * (y + 0.5)) / canvas.height) * OVERSIZE;
        for (let x = 0; x < canvas.width; x++) {
          const across = ((2 * (x + 0.5)) / canvas.width - 1) * OVERSIZE;
          picture.data.set(pixelAt(view, shieldColor, across, up, clientWidth, clientHeight), (y * canvas.width + x) * 4);
        }
      }
      context.putImageData(picture, 0, 0);
    };
    game.events.on("screen", draw);
    new ResizeObserver(draw).observe(screen);

    game.onFrame((seconds) => {
      const isSeen = helmetView.value === "on" && isAllowed && hasPicture && game.bike.rearView !== null;
      if (canvas.hidden === isSeen) canvas.hidden = !isSeen;
      if (!isSeen) return;
      const { ride, telemetry } = game;
      const brakes = Math.max(telemetry.frontBrake, telemetry.rearBrake) * Math.min(telemetry.speed / 5, 1);
      const follows = 1 - Math.exp(-seconds * FOLLOWS_PER_SECOND);
      sway.across = MathUtils.lerp(sway.across, -ride.lean * LEAN_SWAY, follows);
      sway.down = MathUtils.lerp(sway.down, brakes * BRAKE_NOD + Math.max(telemetry.frontJolt, telemetry.rearJolt) * JOLT_NOD, follows);
      const shortSide = Math.min(screen.clientWidth, screen.clientHeight);
      canvas.style.transform = `translate3d(${(sway.across * shortSide).toFixed(1)}px, ${(sway.down * shortSide).toFixed(1)}px, 0)`;
    });
  },
} satisfies Feature;
