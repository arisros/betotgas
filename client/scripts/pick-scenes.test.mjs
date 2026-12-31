import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CORE, FEATURE_SCENES, pickScenes } from "./pick-scenes.mjs";

const scenes = JSON.parse(readFileSync(new URL("./scenes.json", import.meta.url), "utf8"));
const all = scenes.map(({ name }) => name);
const picked = (...files) => pickScenes(files, scenes).map(({ scene }) => scene.name);
const beyondCore = (...files) => picked(...files).filter((name) => !CORE.includes(name));

describe("pickScenes", () => {
  it("has a core set of scenes that exist", () => {
    expect(all).toEqual(expect.arrayContaining(CORE));
    expect(CORE.length).toBeLessThanOrEqual(12);
  });

  it("takes the core set for a change that no picture shows", () => {
    const core = all.filter((name) => CORE.includes(name));
    expect(picked("README.md", "server/src/main.rs", "client/src/audio/sound.ts", "client/src/sim/road/road.test.ts")).toEqual(core);
  });

  it("adds the scenes of a changed route", () => {
    const lawu = scenes.filter(({ route }) => route === "lawu").map(({ name }) => name);
    expect(picked("client/src/content/routes/lawu.ts")).toEqual(expect.arrayContaining(lawu));
    expect(beyondCore("client/src/content/routes/lawu.ts")).toEqual(lawu.filter((name) => !CORE.includes(name)));
    expect(picked("client/src/content/routes/shapes/lawu.ts")).toEqual(picked("client/src/content/routes/lawu.ts"));
  });

  it("adds the scenes of a changed bike and its models", () => {
    const expected = ["chopper", "chopper-cockpit"];
    expect(beyondCore("client/src/content/bikes/chopper.ts")).toEqual(expected);
    expect(beyondCore("client/src/content/models/chopper_far.glb", "models/src/chopper.sculta")).toEqual(expected);
  });

  it("adds the scenes of a feature with its own screens", () => {
    expect(beyondCore("client/src/features/drone/index.ts")).toEqual(["drone-follow", "drone-orbit", "drone-free"]);
    for (const [feature, shows] of Object.entries(FEATURE_SCENES)) {
      expect(scenes.filter(shows).length, feature).toBeGreaterThan(0);
    }
  });

  it("adds up the scenes of several changes", () => {
    expect(beyondCore("client/src/content/bikes/raja.ts", "client/src/features/photographer/spots.ts"))
      .toEqual(["raja", "raja-cockpit", "photographer"]);
  });

  it.each([
    "client/src/render/sky.ts",
    "client/src/world/terrain.ts",
    "client/src/game/shell.css",
    "client/src/sim/ride/bike.ts",
    "client/src/features/speedometer/index.ts",
    "client/src/content/routes/selorejo.ts",
    "client/src/content/routes/shapes/selorejo_rivers.ts",
    "client/src/content/models/warung.glb",
    "client/scripts/screenshots.mjs",
    "client/scripts/scenes.json",
    "client/package-lock.json",
    ".github/workflows/screenshots.yaml",
    "somewhere/new.txt",
    "client/src/features/constructor/index.ts",
  ])("takes every scene for %s", (file) => {
    expect(picked("README.md", file)).toEqual(all);
  });

  it("takes every scene when it finds no changed file", () => {
    expect(picked()).toEqual(all);
  });

  it("says why each scene was taken", () => {
    const [first] = pickScenes(["client/src/content/bikes/chopper.ts"], scenes).filter(({ scene }) => scene.name === "chopper");
    expect(first.why).toBe('"client/src/content/bikes/chopper.ts"');
    expect(pickScenes(["a\n::error::x"], scenes)[0].why).not.toContain("\n");
  });
});
