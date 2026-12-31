import { readdirSync, readFileSync } from "node:fs";

/** Taken for every change, to show the ride, both screen shapes, the menus over it, rain and the roads. */
export const CORE = [
  "start", "bend", "cockpit", "portrait", "pause-wide", "settings-upright", "rain",
  "traffic-angkot", "puncak-climb", "lawu-climb", "batu-alun-alun",
];
export const DEFAULT_ROUTE = "bukit-kopi";
export const DEFAULT_BIKE = "matic";

// Only features that show on their own screens. Any other can show on every scene.
export const FEATURE_SCENES = {
  drone: ({ name }) => name.startsWith("drone-"),
  "helmet-view": ({ keys = [] }) => keys.includes("KeyC"),
  opening: ({ name }) => name === "opening",
  orbit: ({ name }) => name.startsWith("pause-"),
  pause: ({ name }) => /^(pause|settings)-/.test(name),
  photographer: ({ name }) => name === "photographer",
  settings: ({ name }) => /^(pause|settings)-/.test(name),
  spotlights: ({ feature }) => feature === "spotlights",
};

// Changes that cannot alter a picture, so the core set is enough.
const UNSEEN = [
  /^[^/]+\.md$/, /^(docs|server|\.claude)\//, /^LICENSE$/,
  /^\.github\/(ISSUE_TEMPLATE\/|CODEOWNERS$|pull_request_template\.md$)/,
  /^client\/src\/audio\//, /^client\/src\/.*\.test\.ts$/,
];

const routesFolder = new URL("../src/content/routes/", import.meta.url);
const sourceFolder = new URL("../src/", import.meta.url);

/** The routes that use a shape, or nothing when other code uses it too. */
function routesWithShape(shape) {
  const users = readdirSync(sourceFolder, { recursive: true })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
    .filter((path) => new RegExp(`["'][./]+[\\w/-]*shapes/${shape}["']`).test(readFileSync(new URL(path, sourceFolder), "utf8")));
  if (users.some((path) => !/^content\/routes\/[\w-]+\.ts$/.test(path))) return [];
  return users.map((path) => path.slice("content/routes/".length, -".ts".length));
}

/** The scenes one changed file needs, or null when it could show anywhere. */
function scenesFor(file, scenes) {
  if (UNSEEN.some((pattern) => pattern.test(file))) return [];
  const onRoutes = (ids) => ids.map((id) => scenes.filter(({ route }) => (route || DEFAULT_ROUTE) === id));
  const onBike = (id) => scenes.filter(({ bike = DEFAULT_BIKE }) => bike === id);
  let groups = [];
  let match;
  if ((match = /^client\/src\/content\/routes\/([\w-]+)\.ts$/.exec(file))) {
    groups = onRoutes([match[1]]);
  } else if ((match = /^client\/src\/content\/routes\/shapes\/(\w+)\.ts$/.exec(file))) {
    groups = onRoutes(routesWithShape(match[1]));
  } else if ((match = /^client\/src\/content\/bikes\/([\w-]+)\.ts$/.exec(file))) {
    groups = [onBike(match[1])];
  } else if ((match = /^(?:client\/src\/content\/models\/(\w+)\.glb|models\/src\/(\w+)\.sculta)$/.exec(file))) {
    // A model that no bike is named after finds no scene, so it takes them all.
    groups = [onBike((match[1] ?? match[2]).replace(/_far$/, "").replaceAll("_", "-"))];
  } else if ((match = /^client\/src\/features\/([\w-]+)\//.exec(file))) {
    groups = Object.hasOwn(FEATURE_SCENES, match[1]) ? [scenes.filter(FEATURE_SCENES[match[1]])] : [];
  }
  // A route or bike that no scene shows cannot be checked by a part of the set.
  return groups.length > 0 && groups.every((group) => group.length > 0) ? groups.flat() : null;
}

/** The scenes to take for these changed files, in the order of scenes.json, each with why. */
export function pickScenes(files, scenes) {
  const everything = (why) => scenes.map((scene) => ({ scene, why }));
  if (files.length === 0) return everything("no changed file was found");
  const reasons = new Map(scenes.filter(({ name }) => CORE.includes(name)).map(({ name }) => [name, ["core"]]));
  for (const file of files) {
    const needed = scenesFor(file, scenes);
    // Quoted, so that a strange file name cannot write its own lines into the log.
    if (needed === null) return everything(`${JSON.stringify(file)} could show in any scene`);
    for (const { name } of needed) reasons.set(name, [...(reasons.get(name) ?? []), JSON.stringify(file)]);
  }
  return scenes.filter(({ name }) => reasons.has(name)).map((scene) => ({ scene, why: reasons.get(scene.name).join(", ") }));
}
