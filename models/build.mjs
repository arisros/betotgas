import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { availableParallelism } from "node:os";
import { promisify } from "node:util";
import { convert } from "./vendor/bus.mjs";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const outputDir = join(here, "out");
const clientDir = join(here, "../client/src/content/models");
const sculta = join(here, "node_modules/sculta-3d/bin/sculta.mjs");

const MAX_TRIANGLES = {
  matic: 24000,
  matic_far: 2000,
  adventure: 34000,
  adventure_far: 2000,
  matic_sport: 20000,
  matic_sport_far: 2000,
  niaga: 20000,
  niaga_far: 2000,
  ayam_jago: 20000,
  ayam_jago_far: 2000,
  chopper: 20000,
  chopper_far: 2000,
  kilat: 20000,
  kilat_far: 2000,
  trail: 20000,
  trail_far: 2000,
  raja: 20000,
  raja_far: 2000,
  tawon: 20000,
  tawon_far: 2000,
  sepeda: 20000,
  sepeda_far: 2000,
  pengendara: 3900,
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
  resto_rindu_alam: 5000,
  jembatan_riung_gunung: 4000,
  tugu_kecap: 4000,
  warpat: 6000,
  lapak_gemblong: 3500,
  lapak_mochi: 3500,
  lapak_jagung: 2500,
  lapak_buah: 3500,
  lapak_calo: 1500,
  lapak_asongan: 2000,
  gerbang_taman_safari: 4000,
  gerbang_gunung_mas: 2000,
  bukit_paralayang: 4000,
  jemuran: 800,
  masjid_attaawun: 9000,
  gerbang_cemoro_sewu: 5000,
  tugu_ciboleger: 5000,
  rumah_baduy: 4000,
  lapak_sate: 4000,
  lapak_stroberi: 4000,
  lapak_madu: 4000,
  gerbang_coban_rondo: 7500,
  lapak_susu: 4000,
  lapak_sayur: 4000,
  lapak_ruko: 4000,
  lapak_apel: 3500,
  lapak_keripik: 2500,
  lapak_oleholeh: 2500,
  rumah_oleholeh: 4000,
  gerbang_batu: 6000,
  angkot: 4000,
  truk: 4000,
  truk_boks: 4000,
  truk_ayam: 5500,
  pikap_babi: 4500,
  motor_warga: 2500,
  motor_ibu: 2500,
  gerobak_putu: 2500,
  bus: 3000,
  suv: 4000,
  spbu: 9000,
  rest_area: 9000,
};
/** Together with the body above, one of each makes a rider of at most 15,000. */
const MAX_PIECE_TRIANGLES = { jaket: 2850, helm: 5400, sarung: 2600, rambut: 250 };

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

/** Buildings, stalls and traffic, whose corners the client copies into floats. Others are drawn from the file as it is. */
const PACKED = /^(lapak|masjid|gerbang|huruf|tugu|pos_polisi|resto|bukit|jembatan|warpat|rumah_|angkot|truk|pikap|suv|bus)/;
const SHORT = 5122;
const BYTE = 5120;

/** Stores positions in 16 and normals in 8 bits instead of 32, which halves the file. */
function packed(glb) {
  const binaryStart = 20 + glb.readUInt32LE(12) + 8;
  const scene = JSON.parse(glb.toString("utf8", 20, binaryStart - 8));
  const chunks = [];
  let length = 0;
  const store = (bytes, target) => {
    scene.newViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...target });
    const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4);
    chunks.push(bytes, padding);
    length += bytes.length + padding.length;
    return scene.newViews.length - 1;
  };
  scene.newViews = [];
  const startOf = ({ bufferView, byteOffset = 0 }) => binaryStart + (scene.bufferViews[bufferView].byteOffset ?? 0) + byteOffset;
  const floatsOf = (accessor) => {
    const stride = scene.bufferViews[accessor.bufferView].byteStride ?? 12;
    return Array.from({ length: accessor.count }, (_, at) => [0, 4, 8].map((part) => glb.readFloatLE(startOf(accessor) + at * stride + part)));
  };
  const accessors = [];
  const add = (accessor) => accessors.push(accessor) - 1;
  const placements = scene.meshes.map(({ primitives }) => {
    const points = primitives.flatMap(({ attributes }) => floatsOf(scene.accessors[attributes.POSITION]));
    const low = [0, 1, 2].map((axis) => points.reduce((least, point) => Math.min(least, point[axis]), Infinity));
    const high = [0, 1, 2].map((axis) => points.reduce((most, point) => Math.max(most, point[axis]), -Infinity));
    const translation = low.map((least, axis) => (least + high[axis]) / 2);
    const size = Math.max(...low.map((least, axis) => (high[axis] - least) / 2), 1e-3);
    for (const primitive of primitives) {
      const { POSITION, NORMAL, ...others } = primitive.attributes;
      if (Object.keys(others).length || NORMAL === undefined) throw new Error("only positions and normals can be packed");
      const whole = floatsOf(scene.accessors[POSITION]).map((point) => point.map((value, axis) => Math.round(((value - translation[axis]) / size) * 32767)));
      const positions = Buffer.alloc(whole.length * 8);
      whole.forEach((point, at) => point.forEach((value, axis) => positions.writeInt16LE(value, at * 8 + axis * 2)));
      const directions = floatsOf(scene.accessors[NORMAL]);
      const normals = Buffer.alloc(directions.length * 4);
      directions.forEach((normal, at) => normal.forEach((value, axis) => normals.writeInt8(Math.round(value * 127), at * 4 + axis)));
      const indices = scene.accessors[primitive.indices];
      const indexBytes = indices.count * (indices.componentType === 5125 ? 4 : 2);
      primitive.attributes = {
        POSITION: add({
          bufferView: store(positions, { byteStride: 8, target: 34962 }), componentType: SHORT, normalized: true, count: whole.length, type: "VEC3",
          min: [0, 1, 2].map((axis) => whole.reduce((least, point) => Math.min(least, point[axis]), Infinity)),
          max: [0, 1, 2].map((axis) => whole.reduce((most, point) => Math.max(most, point[axis]), -Infinity)),
        }),
        NORMAL: add({ bufferView: store(normals, { byteStride: 4, target: 34962 }), componentType: BYTE, normalized: true, count: directions.length, type: "VEC3" }),
      };
      primitive.indices = add({
        bufferView: store(glb.subarray(startOf(indices), startOf(indices) + indexBytes), { target: 34963 }),
        componentType: indices.componentType, count: indices.count, type: "SCALAR",
      });
    }
    return { translation, scale: [size, size, size] };
  });
  for (const node of [...scene.nodes]) {
    if (node.mesh === undefined) continue;
    scene.nodes.push({ mesh: node.mesh, ...placements[node.mesh] });
    node.children = [...(node.children ?? []), scene.nodes.length - 1];
    delete node.mesh;
  }
  const { newViews, ...rest } = scene;
  const quantized = [...new Set([...(scene.extensionsUsed ?? []), "KHR_mesh_quantization"])];
  const text = Buffer.from(JSON.stringify({
    ...rest, accessors, bufferViews: newViews, buffers: [{ byteLength: length }], extensionsUsed: quantized,
    extensionsRequired: [...(scene.extensionsRequired ?? []), "KHR_mesh_quantization"],
  }));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const header = Buffer.from(glb.subarray(0, 20));
  header.writeUInt32LE(28 + json.length + length, 8);
  header.writeUInt32LE(json.length, 12);
  const binaryHeader = Buffer.from(glb.subarray(binaryStart - 8, binaryStart));
  binaryHeader.writeUInt32LE(length, 0);
  return Buffer.concat([header, json, binaryHeader, ...chunks]);
}

/** Bikes that are large to download. The client turns their normals back into floats, and bends and merges them from there. */
const SMALL_NORMALS = /^(adventure|matic)$/;

/** Stores normals in 8 bits instead of 32, which saves a third of every corner and moves nothing. */
function withSmallNormals(glb) {
  const binaryStart = 20 + glb.readUInt32LE(12) + 8;
  const scene = JSON.parse(glb.toString("utf8", 20, binaryStart - 8));
  const normals = new Set(scene.meshes.flatMap(({ primitives }) => primitives.map(({ attributes }) => attributes.NORMAL)));
  const chunks = [];
  const bufferViews = [];
  let length = 0;
  const accessors = scene.accessors.map(({ bufferView, byteOffset = 0, ...accessor }, index) => {
    const view = scene.bufferViews[bufferView];
    const start = binaryStart + (view.byteOffset ?? 0) + byteOffset;
    const isCorner = accessor.type === "VEC3";
    const size = accessor.count * (isCorner ? 12 : accessor.componentType === 5125 ? 4 : 2);
    let bytes = glb.subarray(start, start + size);
    if (normals.has(index)) {
      bytes = Buffer.alloc(accessor.count * 4);
      for (let part = 0; part < accessor.count * 3; part++) {
        bytes.writeInt8(Math.round(glb.readFloatLE(start + part * 4) * 127), Math.floor(part / 3) * 4 + (part % 3));
      }
    }
    bufferViews.push({
      buffer: 0, byteOffset: length, byteLength: bytes.length, target: isCorner ? 34962 : 34963, ...(normals.has(index) && { byteStride: 4 }),
    });
    const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4);
    chunks.push(bytes, padding);
    length += bytes.length + padding.length;
    return { ...accessor, bufferView: bufferViews.length - 1, ...(normals.has(index) && { componentType: BYTE, normalized: true, min: undefined, max: undefined }) };
  });
  const text = Buffer.from(JSON.stringify({
    ...scene, accessors, bufferViews, buffers: [{ byteLength: length }],
    extensionsUsed: ["KHR_mesh_quantization"], extensionsRequired: ["KHR_mesh_quantization"],
  }));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const header = Buffer.from(glb.subarray(0, 20));
  header.writeUInt32LE(28 + json.length + length, 8);
  header.writeUInt32LE(json.length, 12);
  const binaryHeader = Buffer.from(glb.subarray(binaryStart - 8, binaryStart));
  binaryHeader.writeUInt32LE(length, 0);
  return Buffer.concat([header, json, binaryHeader, ...chunks]);
}

/** Outside models, which are repainted from their own file instead of built from code. */
const OUTSIDE = { bus: convert };

async function buildModel(name) {
  const glb = join(outputDir, `${name}.glb`);
  const preview = join(outputDir, `${name}.png`);
  const source = join(here, "src", `${name}.sculta`);
  if (name in OUTSIDE) await writeFile(glb, OUTSIDE[name](await readFile(join(here, "vendor", `${name}.glb`))));
  else {
    await run(process.execPath, [
      sculta, "eval", "--strict", "--scene", "--out", glb, "--render", preview, "--size", "1000", source,
    ]);
  }
  const triangles = await countTriangles(glb);
  const limit = MAX_TRIANGLES[name] ?? MAX_PIECE_TRIANGLES[name.split("_")[0]];
  if (limit === undefined) throw new Error(`${name}: add a triangle budget to build.mjs`);
  if (triangles > limit) throw new Error(`${name}: ${triangles} triangles, budget is ${limit}`);
  const slim = withoutExtras(await readFile(glb));
  await writeFile(join(clientDir, `${name}.glb`), PACKED.test(name) ? packed(slim) : SMALL_NORMALS.test(name) ? withSmallNormals(slim) : slim);
  return `${name}: ${triangles} of ${limit} triangles`;
}

const requested = process.argv.slice(2);
const names = requested.length
  ? requested
  : [...(await readdir(join(here, "src"))).map((file) => file.replace(/\.sculta$/, "")), ...Object.keys(OUTSIDE)];

await mkdir(outputDir, { recursive: true });
await mkdir(clientDir, { recursive: true });
// One build takes a few hundred MB, so all of them at once run a CI machine out of memory.
const results = [];
const queue = names.entries();
await Promise.all(Array.from({ length: availableParallelism() }, async () => {
  for (const [index, name] of queue) [results[index]] = await Promise.allSettled([buildModel(name)]);
}));
for (const result of results) {
  if (result.status === "fulfilled") console.log(result.value);
  else console.error(result.reason.stderr || result.reason.message);
}
if (results.some(({ status }) => status === "rejected")) process.exitCode = 1;
