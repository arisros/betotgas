import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const outputDir = join(here, "out");
const clientDir = join(here, "../client/src/content/models");
const sculta = join(here, "node_modules/sculta-3d/bin/sculta.mjs");

const MAX_TRIANGLES = {
  matic: 20000,
  matic_far: 2000,
  adventure: 20000,
  adventure_far: 2000,
  matic_sport: 20000,
  matic_sport_far: 2000,
  ayam_jago: 20000,
  ayam_jago_far: 2000,
  pengendara: 1400,
  warung: 4000,
  gapura: 4000,
  gapura_tiba: 4000,
  rambu: 800,
  rumah: 4000,
  pos_ronda: 4000,
  saung: 4000,
  huruf_puncak: 4000,
  gerbang_telaga_warna: 4000,
  tugu_puncak_pass: 4000,
  pos_polisi: 4000,
  resto_lereng: 4000,
  bukit_paralayang: 4000,
  jemuran: 800,
  masjid_attaawun: 9000,
  gerbang_cemoro_sewu: 5000,
  lapak_sate: 4000,
  lapak_stroberi: 4000,
  gerbang_coban_rondo: 7500,
  lapak_susu: 4000,
  lapak_sayur: 4000,
  lapak_ruko: 4000,
  angkot: 2500,
  truk: 2500,
  truk_boks: 2500,
  motor_warga: 2500,
  bus: 3000,
  spbu: 9000,
  rest_area: 9000,
};
/** Together with the body above, one of each makes a rider of at most 12,900. */
const MAX_PIECE_TRIANGLES = { jaket: 2850, helm: 5800, sarung: 2600, rambut: 250 };

async function countTriangles(glbPath) {
  const glb = await readFile(glbPath);
  const { meshes, accessors, nodes } = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  const perMesh = meshes.map(({ primitives }) =>
    primitives.reduce((sum, part) => sum + accessors[part.indices].count / 3, 0),
  );
  return nodes.reduce((sum, node) => sum + (node.mesh === undefined ? 0 : perMesh[node.mesh]), 0);
}

/** Sculta describes every surface in `extras`. The game never reads that, and it is half of the file. */
function withoutExtras(glb) {
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const scene = JSON.parse(glb.toString("utf8", 20, jsonEnd), (key, value) => (key === "extras" ? undefined : value));
  const text = Buffer.from(JSON.stringify(scene));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const header = Buffer.from(glb.subarray(0, 20));
  header.writeUInt32LE(20 + json.length + glb.length - jsonEnd, 8);
  header.writeUInt32LE(json.length, 12);
  return Buffer.concat([header, json, glb.subarray(jsonEnd)]);
}

async function buildModel(name) {
  const glb = join(outputDir, `${name}.glb`);
  const preview = join(outputDir, `${name}.png`);
  const source = join(here, "src", `${name}.sculta`);
  await run(process.execPath, [
    sculta, "eval", "--strict", "--scene", "--out", glb, "--render", preview, "--size", "1000", source,
  ]);
  const triangles = await countTriangles(glb);
  const limit = MAX_TRIANGLES[name] ?? MAX_PIECE_TRIANGLES[name.split("_")[0]];
  if (limit === undefined) throw new Error(`${name}: add a triangle budget to build.mjs`);
  if (triangles > limit) throw new Error(`${name}: ${triangles} triangles, budget is ${limit}`);
  await writeFile(join(clientDir, `${name}.glb`), withoutExtras(await readFile(glb)));
  return `${name}: ${triangles} of ${limit} triangles`;
}

const requested = process.argv.slice(2);
const names = requested.length
  ? requested
  : (await readdir(join(here, "src"))).map((file) => file.replace(/\.sculta$/, ""));

await mkdir(outputDir, { recursive: true });
await mkdir(clientDir, { recursive: true });
const results = await Promise.allSettled(names.map(buildModel));
for (const result of results) {
  if (result.status === "fulfilled") console.log(result.value);
  else console.error(result.reason.stderr || result.reason.message);
}
if (results.some(({ status }) => status === "rejected")) process.exitCode = 1;
