import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FINISH_MARGIN, TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { isOnLot } from "../sim/road/roadside";
import { chances } from "../content/noise";
import { framedWindow, gableRoof, house, pick, ROOFS, sideWindows, TANKS } from "./houses";
import { personGeometry, SEAT_HEIGHT, type Placing } from "./people";
import { facingRoad } from "./props";
import { bankAt, ribbon, type Terrain } from "./terrain";
import { treeAt, type TreeAt } from "./town-trees";
import { isKeptClear, townOf, type Town } from "./town-stretch";

/*
 * A town drawn from code, so it adds nothing to the download: houses and shophouses, pavements, street lamps,
 * parked bikes, people, and Alun-Alun Batu at the end. Every shop name is a plain word, never a business.
 */

export const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

const SHOP_SIGNS = [
  "WARUNG MAKAN", "TOKO KELONTONG", "BENGKEL MOTOR", "BAKSO & MIE", "APOTEK", "FOTOKOPI", "PENGINAPAN", "KEDAI KOPI",
  "PULSA & PAKET", "LAUNDRY", "OLEH-OLEH", "SOTO AYAM", "KETAN SUSU", "KOS PUTRI", "TAMBAL BAN", "VILLA KELUARGA",
] as const;
const MOSQUE_SIGN = SHOP_SIGNS.length;
const SQUARE_SIGN = SHOP_SIGNS.length + 1;
const SIGNS = [
  ...SHOP_SIGNS, "MASJID AGUNG AN-NUR", "ALUN-ALUN KOTA BATU", "BALAI KOTA AMONG TANI", "SEKOLAH", "SPBU", "ALUN-ALUN \u2191   BALAI KOTA \u2191",
];
export const SIGN_INDEX = { hall: SQUARE_SIGN + 1, school: SQUARE_SIGN + 2, fuel: SQUARE_SIGN + 3, direction: SQUARE_SIGN + 4 };
export const SIGN_PIXELS = { width: 512, height: 96 };

const WALLS = [0xe6dcc0, 0xd9a58a, 0x9fc3b4, 0xb7c6d8, 0xe2c36b, 0xf0ece2, 0xc98f8f, 0xa9c48a];
const BIKES = [0x1d2f55, 0x8a1c16, 0x20242a, 0xc7c3b8, 0x1f4d33, 0xd07a12];
const SHIRTS = [0xc2392b, 0x2c5aa0, 0xe8e4d8, 0x2f7d4f, 0xd9a520, 0x6b4c9a, 0x33373d];
const GLASS = 0x2b3640;
const LIT_GLASS = 0xffc46b;
const LAMP_GLASS = 0xfff1b8;
/** The share of windows with somebody up behind them. */
const LIT_SHARE = 0.22;
const STEEL = 0x5d646b;

const unitBox = new THREE.BoxGeometry().toNonIndexed();

/** Shapes of one colour each, gathered into one mesh. */
export class Shapes {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly signs: THREE.BufferGeometry[] = [];
  private readonly color = new THREE.Color();
  /** What gives light of its own, drawn without shading. */
  private readonly lit: THREE.BufferGeometry[] = [];
  private readonly windowBlooms: number[] = [];
  private readonly lampBlooms: number[] = [];
  private readonly boardBlooms: number[] = [];
  /** Its own numbers, so that lighting a window moves nothing else in the town. */
  private readonly whoIsUp = random(71);
  readonly frame = new THREE.Matrix4();

  /** Where the next shapes stand: a point on the ground, with their front (+Z) turned by `turn`. */
  at(x: number, y: number, z: number, turn: number): this {
    this.frame.makeRotationY(turn).setPosition(x, y, z);
    return this;
  }

  add(shape: THREE.BufferGeometry, hex: number, into = this.parts): void {
    const part = shape.index ? shape.toNonIndexed() : shape.clone();
    part.deleteAttribute("uv");
    this.color.setHex(hex);
    const colors = new Float32Array(part.getAttribute("position").count * 3);
    for (let at = 0; at < colors.length; at += 3) this.color.toArray(colors, at);
    part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    into.push(part.applyMatrix4(this.frame));
  }

  box(width: number, height: number, depth: number, x: number, y: number, z: number, hex: number): void {
    this.add(unitBox.clone().scale(width, height, depth).translate(x, y, z), hex);
  }

  /** A shape that has its colours already, as `people.ts` makes them. */
  addPainted(part: THREE.BufferGeometry): void {
    this.parts.push(part.applyMatrix4(this.frame));
  }

  /** A flat board facing the front, for a door or a window. */
  pane(width: number, height: number, x: number, y: number, z: number, hex: number): void {
    this.add(new THREE.PlaneGeometry(width, height).translate(x, y, z), hex);
  }

  /** A pane that may have a light behind it. */
  window(width: number, height: number, x: number, y: number, z: number): void {
    if (this.whoIsUp() >= LIT_SHARE) return this.pane(width, height, x, y, z, GLASS);
    this.add(new THREE.PlaneGeometry(width, height).translate(x, y, z), LIT_GLASS, this.lit);
    this.bloomAt(this.windowBlooms, x, y, z + 0.05, 1);
  }

  /** The glass of a lamp that is on, and its bloom. */
  lamp(width: number, height: number, depth: number, x: number, y: number, z: number): void {
    this.add(unitBox.clone().scale(width, height, depth).translate(x, y, z), LAMP_GLASS, this.lit);
    this.bloomAt(this.lampBlooms, x, y - height, z, 0);
  }

  private bloomAt(blooms: number[], x: number, y: number, z: number, ahead: 0 | 1): void {
    const at = new THREE.Vector3(x, y, z).applyMatrix4(this.frame);
    const way = new THREE.Vector3(0, 0, ahead).transformDirection(this.frame);
    blooms.push(at.x, at.y, at.z, way.x, way.y, way.z);
  }

  /** What `meshes` needs besides, when something here gives light. */
  private lights(): THREE.Object3D[] {
    if (this.lit.length === 0 && this.boardBlooms.length === 0) return [];
    const found: THREE.Object3D[] = [];
    if (this.lit.length > 0) found.push(new THREE.Mesh(mergeGeometries(this.lit), new THREE.MeshBasicMaterial({ vertexColors: true })));
    for (const [points, color, width, height, strength, reach] of [
      [this.windowBlooms, LIT_GLASS, 2.6, 2.2, 0.6, 90],
      [this.lampBlooms, LAMP_GLASS, 2.4, 2.4, 0.7, 150],
      [this.boardBlooms, 0xfff0d0, 6.5, 2, 0.22, 70],
    ] as const) {
      if (points.length === 0) continue;
      const bloom = new THREE.Object3D();
      bloom.userData.glow = { points, color, width, height, strength, reach, isStill: true };
      found.push(bloom);
    }
    return found;
  }

  sign(index: number, width: number, height: number, x: number, y: number, z: number): void {
    const face = new THREE.PlaneGeometry(width, height).translate(x, y, z);
    const uv = face.getAttribute("uv");
    for (let corner = 0; corner < uv.count; corner++) uv.setY(corner, 1 - (index + 1 - uv.getY(corner)) / SIGNS.length);
    this.signs.push(face.applyMatrix4(this.frame));
  }

  /** A sign that is lit from behind, as over a shop. */
  litSign(index: number, width: number, height: number, x: number, y: number, z: number): void {
    this.sign(index, width, height, x, y, z);
    this.bloomAt(this.boardBlooms, x, y, z + 0.05, 1);
  }

  meshes(): THREE.Object3D[] {
    const solid = new THREE.Mesh(mergeGeometries(this.parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    solid.receiveShadow = true;
    if (this.signs.length === 0) return [solid, ...this.lights()];
    const canvas = document.createElement("canvas");
    canvas.width = SIGN_PIXELS.width;
    canvas.height = SIGN_PIXELS.height * SIGNS.length;
    const context = canvas.getContext("2d")!;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = "800 62px 'Barlow Condensed', sans-serif";
    SIGNS.forEach((text, index) => {
      const top = index * SIGN_PIXELS.height;
      // A sign that points the way is green, as on the real road.
      const tone = text.includes("\u2191") ? 3 : index % 4;
      context.fillStyle = ["#f4efe2", "#14466b", "#8a1c16", "#1f5c38"][tone]!;
      context.fillRect(0, top, SIGN_PIXELS.width, SIGN_PIXELS.height);
      context.fillStyle = tone === 0 ? "#8a1c16" : "#f4efe2";
      context.fillText(text, SIGN_PIXELS.width / 2, top + SIGN_PIXELS.height / 2 + 3, SIGN_PIXELS.width - 24);
    });
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const boards = new THREE.Mesh(
      mergeGeometries(this.signs), new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 }),
    );
    return [solid, boards, ...this.lights()];
  }
}

/** A gable roof whose ridge runs along the front. */
export function roof(width: number, depth: number, height: number, y: number): THREE.BufferGeometry {
  const half = depth / 2 + 0.4;
  const profile = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, height)]);
  const length = width + 0.5;
  return new THREE.ExtrudeGeometry(profile, { depth: length, bevelEnabled: false })
    .rotateY(Math.PI / 2).translate(-length / 2, y, 0);
}

const SHUTTERS = [0x8f979b, 0x7f9aa8, 0xa8a28f, 0x6f8a78];
const GOODS = [0xc2392b, 0xe2c36b, 0x2c5aa0, 0x2f7d4f, 0xe8e4d8, 0xd07a12];

/** An open shop with goods on its shelves, or a shutter of steel slats, between two posts. */
function shopFront(shapes: Shapes, from: number, to: number, z: number, own: () => number, isNear: boolean): void {
  const [width, middle] = [to - from, (from + to) / 2];
  if (own() < 0.35) {
    shapes.pane(width, 2.5, middle, 1.25, z, pick(SHUTTERS, own));
    if (isNear) for (let y = 0.3; y < 2.5; y += 0.3) shapes.pane(width, 0.05, middle, y, z + 0.03, 0x4f575b);
    return;
  }
  shapes.pane(width, 2.5, middle, 1.25, z, 0x3a3128);
  if (!isNear) return;
  for (const y of [0.55, 1.2, 1.85]) {
    shapes.pane(width - 0.2, 0.07, middle, y, z + 0.03, 0x8a7a63);
    for (let x = from + 0.3; x < to - 0.25; x += 0.42) if (own() < 0.75) shapes.pane(0.3, 0.2 + own() * 0.25, x, y + 0.2, z + 0.03, pick(GOODS, own));
  }
}

/** A shop with homes above. It takes as many numbers from `next` whatever it looks like. */
export function shophouse(shapes: Shapes, width: number, next: () => number, isNear = false): void {
  const floors = 2 + (next() < 0.3 ? 1 : 0);
  const top = floors * 3.1;
  const depth = 7;
  const painted = next();
  const wall = WALLS[Math.floor(painted * WALLS.length)]!;
  const own = chances(Math.floor(painted * 2 ** 32));
  const trim = own() < 0.7 ? 0xf1eee4 : 0x8d877b;
  const front = depth / 2 + 0.03;
  shapes.box(width, top + 1, depth, 0, top / 2 - 0.5, 0, wall);

  const middle = width > 6.4 ? 0 : width / 2 - 0.3;
  shopFront(shapes, -width / 2 + 0.3, middle - (middle ? 0 : 0.12), front, own, isNear);
  if (!middle) shopFront(shapes, 0.12, width / 2 - 0.3, front, own, isNear);
  shapes.box(width - 0.3, 0.14, 1.5, 0, 2.75, depth / 2 + 0.65, pick(ROOFS, next));
  for (let floor = 1; floor < floors; floor++) {
    for (let x = -width / 2 + 1.3; x < width / 2 - 0.8; x += 2) framedWindow(shapes, 1.2, 1.3, x, floor * 3.1 + 1.7, front, trim, isNear);
    if (!isNear) continue;
    shapes.box(width + 0.12, 0.16, depth + 0.12, 0, floor * 3.1, 0, trim);
    for (const z of [-1.8, 1.4]) sideWindows(shapes, { width, z }, floor * 3.1 + 1.6, trim);
  }
  const board = Math.min(width - 0.6, 5);
  shapes.litSign(Math.floor(next() * SHOP_SIGNS.length), board, (board * SIGN_PIXELS.height) / SIGN_PIXELS.width, 0, 3.3, depth / 2 + 0.16);

  if (own() < 0.45) return gableRoof(shapes, { width, depth, z: 0, top }, 1.5 + own() * 0.5, own() < 0.4, { wall, roof: pick(ROOFS, own), trim }, isNear);
  // A flat roof behind a parapet, with a water tank on it.
  shapes.box(width + 0.2, 0.9, 0.25, 0, top + 0.35, depth / 2 - 0.05, wall);
  shapes.box(width + 0.35, 0.14, 0.4, 0, top + 0.85, depth / 2 - 0.05, trim);
  shapes.box(width + 0.2, 0.3, depth + 0.1, 0, top + 0.1, -0.1, 0x8d877b);
  if (isNear && own() < 0.6) {
    const x = (own() - 0.5) * (width - 2);
    shapes.box(1, 0.7, 1, x, top + 0.6, -0.8, STEEL);
    shapes.add(new THREE.CylinderGeometry(0.5, 0.55, 1.2, 8).translate(x, top + 1.55, -0.8), pick(TANKS, own));
  }
}

function scooter(shapes: Shapes, x: number, z: number, hex: number): void {
  for (const end of [-0.55, 0.55]) shapes.add(new THREE.CylinderGeometry(0.25, 0.25, 0.14, 8).rotateZ(Math.PI / 2).translate(x, 0.25, z + end), 0x17181a);
  shapes.box(0.3, 0.35, 0.95, x, 0.55, z - 0.1, hex);
  shapes.box(0.26, 0.12, 0.62, x, 0.8, z - 0.25, 0x17181a);
  shapes.box(0.28, 0.65, 0.2, x, 0.72, z + 0.45, hex);
  shapes.box(0.62, 0.07, 0.07, x, 1.07, z + 0.45, STEEL);
}

/** One person, where the next shapes stand. One number from `next` settles the look, so the rest of the town stays put. */
function person(shapes: Shapes, placing: Placing, next: () => number): void {
  const own = random(Math.floor(next() * 2 ** 32));
  // The first numbers of near seeds are alike.
  own();
  shapes.addPainted(personGeometry(placing, own));
}

/** What a few people do together on the pavement. The frame faces the road, so the road runs along X. */
function pavementGroup(shapes: Shapes, next: () => number): void {
  const members: { z: number; seed: number }[] = [];
  // Draws as many numbers as the group of boxes did, so the bikes and houses after it stay where they were.
  for (let one = 0; one < 1 + next() * 2; one++) members.push({ z: next() * 0.8, seed: Math.floor(next() * 2 ** 32) });
  const own = random(members[0]!.seed);
  own();
  const [count, z] = [members.length, members[0]!.z];
  const doing = own();
  const way = own() < 0.5 ? -Math.PI / 2 : Math.PI / 2;
  for (let one = 0; one < count; one++) {
    const x = one * 0.75;
    if (doing < 0.35) person(shapes, { x, z: z + one * 0.2, turn: way, pose: "walk" }, own);
    // Face to face.
    else if (doing < 0.6) person(shapes, { x: x * 1.3, z, turn: count > 1 ? (one % 2 ? -1 : 1) * (Math.PI / 2 - 0.3) : 0 }, own);
    else if (doing < 0.75) {
      shapes.box(0.4, SEAT_HEIGHT - 0.04, 0.32, x, (SEAT_HEIGHT - 0.04) / 2, z - 0.4, 0x2f5f8a);
      person(shapes, { x, z: z - 0.4, turn: (own() - 0.5) * 0.5, pose: "sit" }, own);
    } else person(shapes, { x, z, turn: (own() - 0.5) * 1.2 }, own);
  }
  // Now and then a child is with them.
  if (own() < 0.2) person(shapes, { x: -0.6, z, turn: doing < 0.35 ? way : 0, pose: doing < 0.35 ? "walk" : "stand", isChild: true }, own);
}

function lamp(shapes: Shapes): void {
  shapes.box(0.14, 5.6, 0.14, 0, 2.8, 0, STEEL);
  shapes.box(0.08, 0.08, 1.2, 0, 5.55, 0.6, STEEL);
  shapes.lamp(0.28, 0.14, 0.5, 0, 5.5, 1.25);
}

/** Circles of ground that are taken. */
class Taken {
  private readonly cells = new Map<string, { x: number; z: number; radius: number }[]>();

  private key = (x: number, z: number) => `${Math.floor(x / 24)},${Math.floor(z / 24)}`;

  add(x: number, z: number, radius: number): void {
    const key = this.key(x, z);
    const cell = this.cells.get(key);
    if (cell) cell.push({ x, z, radius });
    else this.cells.set(key, [{ x, z, radius }]);
  }

  has(x: number, z: number, radius: number): boolean {
    for (let dx = -24; dx <= 24; dx += 24) {
      for (let dz = -24; dz <= 24; dz += 24) {
        for (const other of this.cells.get(this.key(x + dx, z + dz)) ?? []) {
          if (Math.hypot(x - other.x, z - other.z) < radius + other.radius) return true;
        }
      }
    }
    return false;
  }
}

/** The corners of the square, taken from the road that goes round three of its sides. */
function squareOutline(road: Road, { square = [] }: Town): THREE.Vector2[] {
  return square.flatMap(({ start, end }) =>
    Array.from({ length: Math.ceil((end - start) / 8) + 1 }, (_, index) => {
      const { x, z } = road.toWorld(Math.min(start + index * 8, end), -7.5);
      return new THREE.Vector2(x, z);
    }));
}

function isInside(outline: readonly THREE.Vector2[], x: number, z: number): boolean {
  let inside = false;
  for (let index = 0; index < outline.length; index++) {
    const a = outline[index]!;
    const b = outline[(index || outline.length) - 1]!;
    if (a.y > z !== b.y > z && x < ((b.x - a.x) * (z - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Leaves room for the buildings that the route names. */
const takeBuildings = (road: Road, taken: Taken) => {
  for (const { s, d, radius } of road.route.buildings ?? []) {
    const { x, z } = road.toWorld(s, d);
    taken.add(x, z, radius + 1);
  }
};

/** Where An-Nur stands: north of the square, on the right of a rider who comes along Jalan Gajah Mada. */
const MOSQUE = { s: 8140, d: 33, radius: 17 };

/** Houses and shophouses in two rows on both sides, with what stands on the pavement in front of them. */
function createStreets(road: Road, terrain: Terrain, shapes: Shapes, town: Town, outline: THREE.Vector2[]): void {
  const next = random(29);
  const taken = new Taken();
  takeBuildings(road, taken);
  const mosque = road.toWorld(MOSQUE.s, MOSQUE.d);
  taken.add(mosque.x, mosque.z, MOSQUE.radius);
  const isFree = (x: number, z: number, radius: number) =>
    !taken.has(x, z, radius) && !isInside(outline, x, z) && terrain.distanceToRoad(x, z) > radius + 6.2;
  const isByStop = (s: number, side: number, reach: number) =>
    road.route.stops.some((stop) => stop.side === side && Math.abs(stop.s - s) < reach) ||
    Object.values(road.plazas).some((plaza) => plaza.side === side && s > plaza.start - 6 && s < plaza.end + 6);
  const end = Math.min(town.end, road.end);
  const lots = road.lots;
  /** Nothing stands between the road and a building that the route names. */
  const isInFront = (s: number, side: number, from: number) =>
    (road.route.buildings ?? []).some((named) => Math.sign(named.d) === side && from < Math.abs(named.d) && Math.abs(named.s - s) < named.radius + 4);
  const place = (s: number, d: number, turn = 0) => {
    const { x, z } = road.toWorld(s, d);
    return shapes.at(x, terrain.groundAt(x, z), z, facingRoad(Math.sign(d)) - road.at(s).heading + turn);
  };
  // The front row first, then the rows behind, so the front never gives way.
  for (const { from, spread, shops } of [{ from: 10, spread: 1.5, shops: 0.65 }, { from: 20, spread: 4, shops: 0.2 }, { from: 33, spread: 10, shops: 0 }]) {
    for (const side of [-1, 1]) {
      for (let s = town.start + (from > 10 ? 6 : 2); s < end; s += 8.5 + next() * 3 + (from > 30 ? 5 : 0)) {
        // At the edge of town the houses stand apart, and no third row yet.
        const isEdge = s < (town.dense ?? town.start);
        if (isEdge && (from > 30 || next() < 0.35)) continue;
        if (isKeptClear(road, s, side)) continue;
        const width = 5.5 + next() * 2.5;
        const d = side * (from + 3.5 + next() * spread);
        const { x, z } = road.toWorld(s, d);
        if ((from < 30 && isByStop(s, side, 9)) || isInFront(s, side, from) || !isFree(x, z, width / 2 + 0.3)) continue;
        taken.add(x, z, width / 2);
        place(s, d, (next() - 0.5) * (from > 10 ? 0.4 : 0));
        if (next() < (isEdge ? 0 : shops)) shophouse(shapes, width, next, from === 10);
        else house(shapes, width, next, from === 10);
      }
    }
  }
  for (const side of [-1, 1]) {
    for (let s = town.start + 5; s < end; s += 4) {
      if (isByStop(s, side, 8) || isKeptClear(road, s, side) || isOnLot(lots, s, side, 7, 1)) continue;
      // Few people and parked bikes before the shops start.
      const roll = next() + (s < (town.dense ?? town.start) ? 0.22 : 0);
      const d = side * (7 + next() * 1.6);
      const { x, z } = road.toWorld(s, d);
      if (terrain.distanceToRoad(x, z) < 6.2 || isInside(outline, x, z)) continue;
      place(s, d);
      // Parked with the back wheel to the road.
      if (roll < 0.18) for (let bike = 0; bike < 1 + next() * 3; bike++) scooter(shapes, bike * 0.75, -0.4, pick(BIKES, next));
      else if (roll < 0.3) pavementGroup(shapes, next);
    }
    for (let s = town.start + (side > 0 ? 12 : 28); s < end; s += 32) {
      const d = side * 5.9;
      const { x, z } = road.toWorld(s, d);
      if (terrain.distanceToRoad(x, z) < 5.4 || isByStop(s, side, 7) || isKeptClear(road, s, side) || isOnLot(lots, s, side, 6, 0.5)) continue;
      place(s, d);
      lamp(shapes);
    }
  }
}

const FOUNTAIN = { s: 8388, d: -30 };
/** Radians a second. */
const RUNNING = 0.35;
/** Metres from the middle of the fountain to the children who run round it. */
const RING = 5.6;

/** Children running round the fountain: one mesh that only turns, so it moves at no cost and has to stay out of the scenery. */
export function createPlayground(road: Road, terrain: Terrain): { root: THREE.Object3D; update(seconds: number): void } | null {
  if (!townOf(road)?.square) return null;
  const { x, z } = road.toWorld(FOUNTAIN.s, FOUNTAIN.d);
  const y = terrain.groundAt(x, z) + 0.08;
  const next = random(53);
  const children = [0, 0.7, 2.2, 3.1, 4.5].map((at) => {
    const [across, along] = [Math.sin(at) * RING, Math.cos(at) * RING];
    const rise = terrain.groundAt(x + across, z + along) + 0.08 - y;
    return personGeometry({ x: across, y: rise, z: along, turn: at + Math.PI / 2, pose: "run", isChild: true }, next);
  });
  const root = new THREE.Mesh(mergeGeometries(children), new THREE.MeshLambertMaterial({ vertexColors: true }));
  root.name = "playground";
  root.position.set(x, y, z);
  return { root, update: (seconds) => (root.rotation.y = (root.rotation.y + seconds * RUNNING) % (Math.PI * 2)) };
}

const BANK_POINTS = [4.6, 5.8, 6.6, 7.5, 8.7];

function createPavements(road: Road, town: Town): THREE.Mesh {
  const end = Math.min(town.end, road.end);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1 });
  const strips: THREE.BufferGeometry[] = [];
  const lots = road.lots;
  for (const side of [-1, 1]) {
    // Concrete where the country has a grass verge, then a kerb, then paving as far as the doors.
    for (const [from, to, shade, lift] of [[TARMAC_HALF_WIDTH, 4.75, 0.2, 0.012], [4.75, 5, 0.72, 0.1], [5, 9.6, 0.42, 0.05]] as const) {
      // The points of the bank in between, so no grass comes through.
      const offsets = [from, ...BANK_POINTS.filter((d) => d > from && d < to), to];
      const across = side > 0 ? offsets : offsets.map((d) => -d).reverse();
      strips.push(ribbon(road, across.map((d) => ({ d, y: 0 })), town.start, end, 3, {
        // Flat before a shop, under its lot, so a bike rolls off the road with no kerb in the way.
        height: (at, d) => bankAt(road, at, d) + (isOnLot(lots, at, side, Math.abs(d), 0) ? 0.012 : lift), color: (s) => Array<number>(3).fill(shade + (Math.floor(s / 3) % 2) * 0.03),
      }));
    }
  }
  return new THREE.Mesh(mergeGeometries(strips), material);
}

/** A sign, the mosque, and everything on the square that a visitor knows it by. */
function createSquare(road: Road, terrain: Terrain, shapes: Shapes, outline: THREE.Vector2[], trees: TreeAt[]): THREE.Object3D[] {
  const next = random(41);
  // For those who were not there before, so the trees, carts and umbrellas stay as they were.
  const more = random(67);
  /** Stands the next shapes at metre `s`, `d` metres beside the road, facing it. */
  const place = (s: number, d: number, turn = 0) => {
    const { x, z } = road.toWorld(s, d);
    return shapes.at(x, terrain.groundAt(x, z) + 0.08, z, facingRoad(Math.sign(d)) - road.at(s).heading + turn);
  };
  const stand = (x: number, z: number, turn = 0) => shapes.at(x, terrain.groundAt(x, z) + 0.08, z, turn);

  // Paving in squares of 3 metres, with beds of grass.
  const xs = outline.map(({ x }) => x);
  const zs = outline.map(({ y }) => y);
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const SIZE = 3;
  for (let x = Math.min(...xs); x < Math.max(...xs); x += SIZE) {
    for (let z = Math.min(...zs); z < Math.max(...zs); z += SIZE) {
      if (!isInside(outline, x + SIZE / 2, z + SIZE / 2)) continue;
      const column = Math.floor(x / SIZE);
      const row = Math.floor(z / SIZE);
      const isBed = column % 7 < 3 && row % 6 < 2;
      color.setHex(isBed ? 0x4f7a2c : (column + row) % 2 ? 0xb9ab92 : 0xa89a82);
      for (const [u, v] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const [atX, atZ] = [x + u * SIZE, z + v * SIZE];
        positions.push(atX, terrain.groundAt(atX, atZ) + 0.08, atZ);
        colors.push(color.r, color.g, color.b);
      }
    }
  }
  const paving = new THREE.BufferGeometry();
  paving.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  paving.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  paving.computeVertexNormals();
  const ground = new THREE.Mesh(paving, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true;

  // Trees and benches round the edge. The trees leave the ferris wheel and the sign in view.
  for (const { start, end } of townOf(road)!.square!) {
    for (let s = start + 6; s < end - 6; s += 14) {
      place(s, -13);
      if (s < 8280) {
        const size = 0.9 + next() * 0.4;
        // A rain tree shades each end of the square.
        const isShade = s === start + 6 && start !== townOf(road)!.square![1]?.start;
        trees.push(treeAt(road, terrain, isShade ? "trembesi" : "pohon_rimbun", s, -15, size * (isShade ? 10 : 6), s));
      }
      if (isOnLot(road.lots, s, -1, 13, 5)) continue;
      shapes.box(1.8, 0.1, 0.5, 4, 0.45, 0, 0x8a5a32);
      shapes.box(1.8, 0.45, 0.08, 4, 0.75, -0.24, 0x8a5a32);
      for (const leg of [3.3, 4.7]) shapes.box(0.1, 0.45, 0.4, leg, 0.22, 0, STEEL);
      if (next() < 0.7) {
        person(shapes, { x: 3.6, z: 0.02, pose: "sit" }, next);
        if (s % 28 < 14) person(shapes, { x: 4.45, z: 0.02, pose: "sit" }, more);
      }
    }
  }
  // Sellers with their carts along the pavement of the square.
  for (let s = 8070; s < 8290; s += 19) {
    if (isOnLot(road.lots, s, -1, 8.6, 1)) continue;
    place(s, -8.6, Math.PI / 2);
    shapes.box(1.5, 0.9, 0.8, 0, 0.85, 0, pick(WALLS, next));
    for (const x of [-0.5, 0.5]) shapes.add(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 8).rotateX(Math.PI / 2).translate(x, 0.3, 0.45), 0x222426);
    shapes.box(0.06, 1.3, 0.06, 0, 1.9, 0, STEEL);
    shapes.add(new THREE.ConeGeometry(1.25, 0.55, 8).translate(0, 2.7, 0), pick(SHIRTS, next));
    // Behind the cart's end, over the food.
    person(shapes, { x: 0.98, turn: -Math.PI / 2, pose: "sell" }, next);
    // A buyer at every other cart.
    if (s % 38 === 8070 % 38) person(shapes, { x: -0.1, z: 0.85, turn: Math.PI }, more);
  }

  // The apple in the middle of the square.
  const centre = road.toWorld(8356, -27);
  stand(centre.x, centre.z);
  shapes.add(new THREE.CylinderGeometry(2.6, 3.2, 0.9, 12).translate(0, 0.45, 0), 0xd8d2c4);
  shapes.add(new THREE.SphereGeometry(3.3, 14, 10).scale(1, 0.9, 1).translate(0, 3.8, 0), 0xc0140f);
  shapes.add(new THREE.CylinderGeometry(0.12, 0.16, 1.1, 6).rotateZ(-0.25).translate(0.15, 7.2, 0), 0x5a3b22);
  shapes.add(new THREE.SphereGeometry(1.1, 8, 5).scale(1, 0.16, 0.5).translate(1.3, 7.1, 0), 0x4f9a24);

  // The apple and strawberry building beside the ferris wheel: toilets and information.
  place(8318, -44, -0.3);
  shapes.add(new THREE.SphereGeometry(3.4, 14, 10).scale(1, 0.92, 1).translate(0, 2.8, 0), 0x86b81c);
  shapes.add(new THREE.CylinderGeometry(0.16, 0.2, 1, 6).translate(0, 6.3, 0), 0x5a3b22);
  shapes.pane(1.3, 2.2, 0, 1.1, 3.4, GLASS);
  shapes.add(new THREE.SphereGeometry(2.7, 12, 8).scale(1, 1.05, 1).translate(7.5, 2.4, 0), 0xd4202c);
  shapes.add(new THREE.ConeGeometry(1.7, 1.1, 7).translate(7.5, 5.5, 0), 0x3f8a24);
  for (let seed = 0; seed < 22; seed++) {
    const turn = seed * 2.4;
    const up = ((seed % 7) - 3) * 0.55;
    const out = Math.sqrt(Math.max(2.75 ** 2 - up ** 2, 0.5));
    shapes.box(0.16, 0.22, 0.16, 7.5 + Math.sin(turn) * out, 2.4 + up, Math.cos(turn) * out, 0xf2d548);
  }
  shapes.pane(1.2, 2, 7.5, 1, 2.75, GLASS);

  // The fountain in the play area, with its coloured jets.
  const fountain = road.toWorld(FOUNTAIN.s, FOUNTAIN.d);
  stand(fountain.x, fountain.z);
  shapes.add(new THREE.CylinderGeometry(4.6, 4.8, 0.45, 18).translate(0, 0.22, 0), 0xcfc8b8);
  shapes.add(new THREE.CylinderGeometry(4.1, 4.1, 0.05, 18).translate(0, 0.47, 0), 0x3f8fb8);
  for (let jet = 0; jet < 10; jet++) {
    const turn = (jet / 10) * Math.PI * 2;
    shapes.add(new THREE.ConeGeometry(0.14, 1.6, 5).translate(Math.sin(turn) * 3, 1.3, Math.cos(turn) * 3), [0xbfe8ff, 0xffd0e8, 0xfff0a8][jet % 3]!);
  }
  shapes.add(new THREE.ConeGeometry(0.35, 3.6, 7).translate(0, 2.3, 0), 0xdcf2ff);
  // Children and their parents about the fountain. Those who run round it are apart, as they move.
  for (let one = 0; one < 7; one++) {
    const turn = one * 0.9;
    const [x, z] = [Math.sin(turn) * 7.4, Math.cos(turn) * 7.4];
    person(shapes, { x, z, turn: turn + Math.PI + (one % 3) - 1, pose: one % 4 === 3 ? "walk" : "stand", isChild: one % 3 !== 2 }, next);
  }

  // The name of the square, turned to the riders on their way to the finish.
  place(road.length - FINISH_MARGIN - 8, -11.5, -0.6);
  shapes.box(9.4, 2.1, 0.25, 0, 2.15, -0.15, 0xc0140f);
  shapes.sign(SQUARE_SIGN, 9, (9 * SIGN_PIXELS.height) / SIGN_PIXELS.width, 0, 2.15, 0);
  for (const x of [-3.8, 3.8]) shapes.box(0.3, 1.2, 0.3, x, 0.6, -0.15, STEEL);

  // Tugu Buah Apel, at the corner where the road turns along the square.
  place(8044, 11);
  shapes.box(2.2, 2.4, 2.2, 0, 1.2, 0, 0xd8d2c4);
  shapes.add(new THREE.SphereGeometry(1.3, 12, 8).translate(0, 3.6, 0), 0xc0140f);
  shapes.add(new THREE.SphereGeometry(0.45, 8, 5).scale(1, 0.2, 0.55).translate(0.45, 4.95, 0), 0x4f9a24);

  // Masjid Agung An-Nur, with a green dome and one minaret.
  place(MOSQUE.s, MOSQUE.d);
  shapes.box(24, 9, 16, 0, 3.5, 0, 0xf1ede0);
  shapes.box(24.6, 0.5, 16.6, 0, 8.2, 0, 0x1f6b48);
  for (let x = -9; x <= 9; x += 3.6) {
    shapes.pane(1.8, 3.4, x, 1.7, 8.03, 0x2b3a34);
    shapes.add(new THREE.CircleGeometry(0.9, 10, 0, Math.PI).translate(x, 3.4, 8.03), 0x2b3a34);
    shapes.pane(1.2, 1.2, x, 6.4, 8.03, GLASS);
  }
  const dome = (radius: number, x: number, y: number, z: number) => {
    shapes.add(new THREE.SphereGeometry(radius, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.15, 1).translate(x, y, z), 0x1f7a50);
    shapes.box(0.18, radius * 0.6, 0.18, x, y + radius * 1.4, z, 0xd9b13b);
  };
  shapes.add(new THREE.CylinderGeometry(5.2, 5.2, 1.8, 16).translate(0, 9.3, -1), 0xf1ede0);
  dome(5.4, 0, 10.2, -1);
  for (const x of [-10, 10]) dome(1.8, x, 8.4, 5);
  shapes.add(new THREE.CylinderGeometry(1.1, 1.5, 24, 8).translate(14, 11, 4), 0xf1ede0);
  shapes.add(new THREE.CylinderGeometry(1.7, 1.7, 0.6, 8).translate(14, 20, 4), 0x1f6b48);
  dome(1.4, 14, 23, 4);
  shapes.box(11, 2.4, 0.3, 0, 9.3, 8.1, 0x1f5c38);
  shapes.sign(MOSQUE_SIGN, 10.6, (10.6 * SIGN_PIXELS.height) / SIGN_PIXELS.width, 0, 9.3, 8.3);

  return [ground, ...createFerrisWheel(road, terrain)];
}

const WHEEL = { s: 8332, d: -22, radius: 9.5, hub: 11.5, cabins: 17 };
const CABIN_COLORS = [0xc0140f, 0xf2b90f, 0x2465b5, 0x2f8f4e, 0xd6488f];

/** The ferris wheel of the square, with its seventeen cabins. It stands still, turned to the riders who come into town. */
function createFerrisWheel(road: Road, terrain: Terrain): THREE.Object3D[] {
  const shapes = new Shapes();
  const { x, z } = road.toWorld(WHEEL.s, WHEEL.d);
  const { radius, hub, cabins } = WHEEL;
  shapes.at(x, terrain.groundAt(x, z), z, facingRoad(-1) - road.at(WHEEL.s).heading - 1);
  for (const face of [-0.9, 0.9]) {
    shapes.add(new THREE.TorusGeometry(radius, 0.14, 5, cabins * 2).translate(0, hub, face), 0xe8e6e0);
    shapes.add(new THREE.TorusGeometry(radius * 0.55, 0.08, 4, cabins).translate(0, hub, face), 0xf2b90f);
    for (let spoke = 0; spoke < cabins; spoke++) {
      shapes.add(new THREE.BoxGeometry(0.09, radius, 0.09).translate(0, radius / 2, 0).rotateZ((spoke / cabins) * Math.PI * 2).translate(0, hub, face), 0xc9c6bd);
    }
    for (const lean of [-1, 1]) {
      shapes.add(new THREE.BoxGeometry(0.35, hub / Math.cos(0.36), 0.35).rotateZ(lean * 0.36).translate((lean * hub * Math.tan(0.36)) / 2, hub / 2, face * 1.5), 0x2465b5);
    }
  }
  shapes.add(new THREE.CylinderGeometry(0.5, 0.5, 3.4, 10).rotateX(Math.PI / 2).translate(0, hub, 0), 0xc0140f);
  for (let cabin = 0; cabin < cabins; cabin++) {
    const turn = (cabin / cabins) * Math.PI * 2 + 0.09;
    const [across, up] = [Math.sin(turn) * radius, hub - Math.cos(turn) * radius];
    const hex = CABIN_COLORS[cabin % CABIN_COLORS.length]!;
    shapes.box(1.4, 0.75, 1.2, across, up - 1, 0, hex);
    shapes.box(1.6, 0.18, 1.4, across, up, 0, hex);
    for (const post of [-0.6, 0.6]) shapes.box(0.08, 0.7, 0.08, across + post, up - 0.4, 0, STEEL);
  }
  return shapes.meshes();
}

/** The town itself. Where its trees stand is added to `trees`, to be drawn with the others. */
export function createTown(road: Road, terrain: Terrain, trees: TreeAt[] = []): THREE.Group {
  const root = new THREE.Group();
  const town = townOf(road);
  if (!town) return root;
  const shapes = new Shapes();
  const outline = squareOutline(road, town);
  createStreets(road, terrain, shapes, town, outline);
  if (town.square) root.add(...createSquare(road, terrain, shapes, outline, trees));
  root.add(createPavements(road, town), ...shapes.meshes());
  return root;
}
