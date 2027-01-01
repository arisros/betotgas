/** Repaints "Bus" by Poly by Google (CC-BY 3.0, see CREDITS.md) in our livery, at the size the game draws its bus. */
import { inflateSync } from "node:zlib";

const COLORS = {
  blue: [0.04, 0.17, 0.58],
  white: [0.88, 0.89, 0.9],
  pane: [0.15, 0.22, 0.28],
  dark: [0.07, 0.07, 0.075],
  metal: [0.58, 0.59, 0.6],
  lamp: [0.95, 0.93, 0.8],
  amber: [0.9, 0.42, 0.06],
  brake: [0.6, 0.03, 0.03],
};
/** From units of the source to metres: 2.45 wide, 3.15 high and 11.05 long. Its front looks along +Z, as ours does. */
const SCALE = [0.0544, 0.0646, 0.0702];
/** A white band low on each side, between the wheels: metres from the middle, above the road and towards the front. */
const STRIPE = { out: 1.235, low: 0.72, high: 0.84, back: -2.8, front: 2.2 };

const parse = (glb) => {
  const jsonLength = glb.readUInt32LE(12);
  return { scene: JSON.parse(glb.toString("utf8", 20, 20 + jsonLength)), binary: glb.subarray(28 + jsonLength) };
};

function read(scene, binary, index) {
  const { bufferView, byteOffset = 0, componentType, count, type } = scene.accessors[index];
  const view = scene.bufferViews[bufferView];
  const parts = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
  const [size, get] = { 5123: [2, "readUInt16LE"], 5125: [4, "readUInt32LE"], 5126: [4, "readFloatLE"] }[componentType];
  const start = (view.byteOffset ?? 0) + byteOffset;
  const stride = view.byteStride ?? size * parts;
  return Array.from({ length: count }, (_, at) => Array.from({ length: parts }, (_, part) => binary[get](start + at * stride + part * size)));
}

/** The red channel of the palette, which tells its four colours apart. Reads 8 bit RGB PNG only. */
function redOf(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const chunks = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString("ascii", at + 4, at + 8) === "IDAT") chunks.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 3;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x >= 3 ? pixels[y * stride + x - 3] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const corner = x >= 3 && y > 0 ? pixels[(y - 1) * stride + x - 3] : 0;
      const guess = left + up - corner;
      const [a, b, c] = [left, up, corner].map((value) => Math.abs(guess - value));
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter];
      pixels[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predicted) & 255;
    }
  }
  return (u, v) => pixels[Math.min(Math.floor(v * height), height - 1) * stride + Math.min(Math.floor(u * width), width - 1) * 3];
}

/** Which of our colours a triangle of the source gets, from its palette colour and where it is. */
function paintOf(red, corners) {
  const middle = [0, 1, 2].map((axis) => (corners[0][axis] + corners[1][axis] + corners[2][axis]) / 3);
  const [x, y, z] = middle;
  if (red === 67) return "dark";
  if (red === 191) return "pane";
  if (red === 255) return "amber";
  if (Math.abs(x) > 19.5 && y < 11.5 && corners.every((corner) => corner[1] < 11.5 && Math.abs(corner[0]) > 19.5)) return "metal";
  const isLamp = Math.abs(x) > 11.5 && corners.every((corner) => Math.abs(corner[2]) > 75.5 && corner[1] > 10.5 && corner[1] < 15.5 && Math.abs(corner[0]) < 18.5);
  if (isLamp) return z > 0 ? "lamp" : "brake";
  return y > 46.5 ? "white" : "blue";
}

function stripes() {
  const { out, low, high, back, front } = STRIPE;
  return [1, -1].flatMap((side) => {
    const [near, far] = side > 0 ? [front, back] : [back, front];
    const corners = [[side * out, low, near], [side * out, low, far], [side * out, high, far], [side * out, high, near]];
    return [[0, 1, 2], [0, 2, 3]].map((face) => face.map((at) => ({ position: corners[at], normal: [side, 0, 0] })));
  });
}

function normalOf([a, b, c]) {
  const [p, q] = [b, c].map((corner) => corner.map((value, axis) => value - a[axis]));
  const normal = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const length = Math.hypot(...normal) || 1;
  return normal.map((value) => value / length);
}

export function convert(source) {
  const { scene, binary } = parse(source);
  const { attributes, indices } = scene.meshes[0].primitives[0];
  const [positions, uvs] = [attributes.POSITION, attributes.TEXCOORD_0].map((index) => read(scene, binary, index));
  const order = read(scene, binary, indices).map(([index]) => index);
  const view = scene.bufferViews[scene.images[0].bufferView];
  const red = redOf(binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));

  const triangles = Object.fromEntries(Object.keys(COLORS).map((name) => [name, []]));
  for (let at = 0; at < order.length; at += 3) {
    const corners = order.slice(at, at + 3);
    const [u, v] = [0, 1].map((axis) => corners.reduce((sum, index) => sum + uvs[index][axis], 0) / 3);
    const placed = corners.map((index) => positions[index].map((value, axis) => value * SCALE[axis]));
    // The source has no normals, and its flat faces want one each.
    const normal = normalOf(placed);
    triangles[paintOf(red(u, v), corners.map((index) => positions[index]))].push(placed.map((position) => ({ position, normal })));
  }
  triangles.white.push(...stripes());
  return write(triangles);
}

function write(triangles) {
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  let length = 0;
  const add = (bytes, target, accessor) => {
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target });
    const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4);
    chunks.push(bytes, padding);
    length += bytes.length + padding.length;
    return accessors.push({ bufferView: bufferViews.length - 1, ...accessor }) - 1;
  };
  const vectors = (values) => {
    const bytes = Buffer.alloc(values.length * 12);
    values.forEach((value, at) => value.forEach((part, axis) => bytes.writeFloatLE(part, at * 12 + axis * 4)));
    const edge = (pick) => [0, 1, 2].map((axis) => values.reduce((found, value) => pick(found, Math.fround(value[axis])), values[0][axis]));
    return add(bytes, 34962, { componentType: 5126, count: values.length, type: "VEC3", min: edge(Math.min), max: edge(Math.max) });
  };
  const used = Object.entries(triangles).filter(([, list]) => list.length > 0);
  const meshes = used.map(([name, list], material) => {
    const corners = list.flat();
    const bytes = Buffer.alloc(corners.length * 2);
    corners.forEach((_, at) => bytes.writeUInt16LE(at, at * 2));
    const POSITION = vectors(corners.map(({ position }) => position));
    const NORMAL = vectors(corners.map(({ normal }) => normal));
    const indices = add(bytes, 34963, { componentType: 5123, count: corners.length, type: "SCALAR" });
    return { name, primitives: [{ attributes: { POSITION, NORMAL }, indices, material }] };
  });
  const materials = used.map(([name]) => ({
    name, pbrMetallicRoughness: { baseColorFactor: [...COLORS[name], 1], metallicFactor: 0, roughnessFactor: 0.5 },
  }));
  const text = Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: used.map((_, at) => at) }], nodes: used.map(([name], mesh) => ({ name, mesh })),
    meshes, materials, accessors, bufferViews, buffers: [{ byteLength: length }],
  }));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const header = Buffer.alloc(20);
  header.write("glTF", 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + length, 8);
  header.writeUInt32LE(json.length, 12);
  header.write("JSON", 16);
  const binaryHeader = Buffer.alloc(8);
  binaryHeader.writeUInt32LE(length, 0);
  binaryHeader.write("BIN\0", 4);
  return Buffer.concat([header, json, binaryHeader, ...chunks]);
}
