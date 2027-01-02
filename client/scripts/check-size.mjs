import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_FIRST_LOAD_BYTES = 9_800_000;
const dist = fileURLToPath(new URL("../dist", import.meta.url));
const content = fileURLToPath(new URL("../src/content", import.meta.url));
// Browsers that run the game read woff2, so the older woff copies are never downloaded.
const files = readdirSync(dist, { recursive: true })
  .filter((name) => !name.endsWith(".woff") && statSync(join(dist, name)).isFile())
  .map((name) => ({ name, kilobytes: Math.round(statSync(join(dist, name)).size / 1000) }))
  .sort((a, b) => b.kilobytes - a.kilobytes);
const sizeOf = (some) => some.reduce((sum, { kilobytes }) => sum + kilobytes, 0);

/** The files of the models that each source file in a folder names. */
const filesNamedIn = (folder, modelName) => readdirSync(join(content, folder), { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => {
  const models = new Set([...readFileSync(join(content, folder, entry.name), "utf8").matchAll(modelName)].map(([, model]) => model));
  return files.filter(({ name }) => [...models].some((model) => basename(name).startsWith(`${model}-`)));
});
const eachPiece = (prefix) => files.filter(({ name }) => basename(name).startsWith(prefix)).map((file) => [file]);

// A phone starts with one of each and downloads another when somebody picks it, so only the heaviest counts.
const choices = [
  filesNamedIn("bikes", /models\/(\w+)(?<!_far)\.glb/g),
  filesNamedIn("routes", /(?:model|stall): "(\w+)"/g),
  ...["jaket_", "helm_", "sarung_", "rambut_"].map(eachPiece),
  // The first SUV body loads with the traffic, the others after it.
  eachPiece("suv"),
  ["single-cylinder-", "commuter-single-", "sport-single-", "trail-single-", "scooter-two-stroke-", "sport-two-stroke-", "v-twin-", "inline-four-"].flatMap(eachPiece),
  ["bend.avif", "cockpit.avif", "convoy.avif"].flatMap(eachPiece),
];
const menuMusic = eachPiece("campfire-guitar-").flat();
// Loaded when a rider first stops at a place to rest.
const resting = eachPiece("rest-scene-").flat();
const later = new Set(choices.flatMap((options) => {
  const [heaviest = [], ...others] = options.sort((a, b) => sizeOf(b) - sizeOf(a));
  return others.flat().filter((file) => !heaviest.includes(file));
}).concat(menuMusic, resting));
const firstLoad = files.filter((file) => !later.has(file));

console.table(firstLoad.slice(0, 10));
console.log(`Other bikes, clothes, routes, the menu music and the rests are ${sizeOf([...later])} kB, downloaded when they are needed`);
console.log(`First load is ${sizeOf(firstLoad)} kB of ${MAX_FIRST_LOAD_BYTES / 1000} kB, before compression`);
if (sizeOf(firstLoad) * 1000 > MAX_FIRST_LOAD_BYTES) process.exit(1);
