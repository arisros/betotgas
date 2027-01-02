import { expect, test } from "vitest";
import { Graphics, QUALITY_STEPS, type GraphicsLevel } from "./graphics";

const BEST = QUALITY_STEPS[0];
const FASTEST = QUALITY_STEPS.at(-1);

function run(graphics: Graphics, secondsPerFrame: () => number, checks = 20): number {
  let changes = 0;
  for (let frame = 0; frame < checks * 60; frame++) if (graphics.measure(secondsPerFrame())) changes++;
  return changes;
}

test("each step gives up exactly one thing", () => {
  QUALITY_STEPS.slice(1).forEach((quality, index) => {
    const before = QUALITY_STEPS[index]!;
    const changed = [
      quality.pixelRatio !== before.pixelRatio,
      quality.shadowSize !== before.shadowSize || quality.shadowReach !== before.shadowReach,
      quality.drawDistance !== before.drawDistance,
      quality.mirrorInterval !== before.mirrorInterval,
      quality.hasMotionBlur !== before.hasMotionBlur,
      quality.hasOverlay !== before.hasOverlay,
      quality.hasGlow !== before.hasGlow,
      quality.hasFullPlants !== before.hasFullPlants,
      quality.hasDenseScenery !== before.hasDenseScenery,
      quality.hasFullSurfaces !== before.hasFullSurfaces,
      quality.hasReflections !== before.hasReflections,
      quality.hasGrounding !== before.hasGrounding,
    ];
    expect(changed.filter(Boolean)).toHaveLength(1);
  });
});

test("a phone held at 30 FPS by battery saving keeps its picture", () => {
  expect(run(new Graphics(), () => 1 / 30)).toBe(0);
});

test("a slow phone drops to the fastest step and climbs back after a slow spell", () => {
  const graphics = new Graphics();
  run(graphics, () => 1 / 20);
  expect(graphics.quality).toBe(FASTEST);
  run(graphics, () => 1 / 60, 2 * QUALITY_STEPS.length);
  expect(graphics.quality).toBe(BEST);
});

test("it settles on the best step the phone can hold", () => {
  const graphics = new Graphics();
  const changes = run(graphics, () => (graphics.quality.pixelRatio > 1.6 ? 1 / 24 : 1 / 60), 100);
  expect(changes).toBeLessThan(6);
  expect(graphics.quality).toBe(QUALITY_STEPS[1]);
});

test("one long hitch changes nothing", () => {
  const graphics = new Graphics();
  let frame = 0;
  expect(run(graphics, () => (frame++ === 5 ? 3 : 1 / 45), 2)).toBe(0);
});

test("a chosen level never changes by itself", () => {
  for (const [level, quality, seconds] of [["realistic", BEST, 1 / 10], ["light", FASTEST, 1 / 120]] as const) {
    const graphics = new Graphics();
    graphics.setLevel(level satisfies GraphicsLevel);
    expect(run(graphics, () => seconds)).toBe(0);
    expect(graphics.quality).toBe(quality);
  }
});

test("a modest phone stays on the fastest step, and its rider can still pick the best", () => {
  const graphics = new Graphics(true);
  graphics.setLevel("auto");
  expect(run(graphics, () => 1 / 120)).toBe(0);
  expect(graphics.quality).toBe(FASTEST);
  graphics.setLevel("realistic");
  expect(graphics.quality).toBe(BEST);
});

test("a phone that misses every eighth frame does not take on a heavier picture", () => {
  const graphics = new Graphics();
  let frame = 0;
  expect(run(graphics, () => (frame++ % 8 === 0 ? 1 / 30 : 1 / 60))).toBe(0);
});

test("light graphics has no reflections, and they go before the puddle maps they lie on", () => {
  expect(FASTEST!.hasReflections).toBe(false);
  expect(QUALITY_STEPS.every((quality) => quality.hasFullSurfaces || !quality.hasReflections)).toBe(true);
  expect(QUALITY_STEPS.every((quality) => quality.mirrorInterval > 0 || !quality.hasReflections)).toBe(true);
});

test("auto quality starts with the dense scenery and gives it up before the draw distance", () => {
  const graphics = new Graphics();
  expect(graphics.quality.hasDenseScenery).toBe(true);
  run(graphics, () => 1 / 20, 1);
  expect(graphics.quality.hasDenseScenery).toBe(false);
  expect(graphics.quality.drawDistance).toBe(BEST!.drawDistance);
  expect(FASTEST!.hasDenseScenery).toBe(false);
});
