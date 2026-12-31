import "./style.css";
import type { Feature } from "../../game/feature";
import { build, slots } from "../../game/shell";
import { summarise, type Frame, type FrameSummary } from "./stats";

/** Frames from one update of the numbers on screen to the next. */
const SHOW_EVERY = 30;

const ms = (value: number) => value.toFixed(1);

function report({ frames, seconds, typical, p95, p99, late, long, programs, textures, geometries, qualityChanges, worst }: FrameSummary): string {
  return [
    `${frames} frames in ${Math.round(seconds)} s`,
    `typical ${ms(typical)} ms, p95 ${ms(p95)}, p99 ${ms(p99)}`,
    `late ${late}, over 50 ms ${long}`,
    `made while riding: ${programs} shaders, ${textures} textures, ${geometries} shapes`,
    `quality changes: ${qualityChanges}`,
    `worst: ${worst.slice(0, 3).map((frame) => `${Math.round(frame.ms)} ms at ${Math.round(frame.s)} m`).join(", ")}`,
  ].join("\n");
}

/**
 * Times every frame of a ride, for docs/BENCHMARK.md. Open with `?with=frame-meter`, and add `&ride-itself=25`
 * to have the bike ride at 25 m/s without anybody touching it.
 */
export default {
  isOffByDefault: true,
  mount(game) {
    const rideItself = Number(new URLSearchParams(location.search).get("ride-itself")) || null;
    const live = build(`<output id="frame-meter"></output>`);
    const result = build(`<pre id="frame-report"></pre>`);
    slots.hud.append(live);
    slots.finish.append(result);

    let frames: Frame[] = [];
    let before: number | null = null;
    let hasNewQuality = false;
    const { info } = game.stage.renderer;
    const made = () => ({ programs: info.programs?.length ?? 0, textures: info.memory.textures, geometries: info.memory.geometries });
    let last = made();

    const finish = () => {
      const summary = summarise(frames);
      result.textContent = report(summary);
      Object.assign(window, { frameSummary: summary });
    };

    game.stage.onQuality(() => (hasNewQuality = true));
    game.events.on("screen", (screen) => {
      before = null;
      if (screen === "finish") finish();
    });
    // The first frame back would count all the time the game was away.
    document.addEventListener("visibilitychange", () => (before = null));
    game.events.on("start", () => (frames = []));
    game.onFrame((_seconds, now) => {
      if (game.screen !== "ride") return;
      if (rideItself) game.autopilotSpeed = rideItself;
      const next = made();
      if (before !== null) {
        frames.push({
          ms: now - before,
          s: game.ride.s,
          programs: Math.max(next.programs - last.programs, 0),
          textures: Math.max(next.textures - last.textures, 0),
          geometries: Math.max(next.geometries - last.geometries, 0),
          hasNewQuality,
        });
        if (frames.length % SHOW_EVERY === 0) {
          const { typical, p99, long } = summarise(frames);
          live.textContent = `${ms(typical)} · p99 ${ms(p99)} · >50: ${long}`;
        }
      }
      before = now;
      last = next;
      hasNewQuality = false;
    });
  },
} satisfies Feature;
