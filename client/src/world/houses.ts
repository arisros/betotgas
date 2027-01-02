import * as THREE from "three";
import { chances } from "../content/noise";
import type { Shapes } from "./town";

/*
 * Houses of an Indonesian village or town, drawn from code so they add nothing to the download. One stands on its own
 * plot with its front to +Z: a porch or a walled yard in front, then the house under a roof with wide eaves.
 */

const WALLS = [
  0xe6dcc0, 0xd9a58a, 0x9fc3b4, 0xb7c6d8, 0xe2c36b, 0xf0ece2, 0xc98f8f, 0xa9c48a, 0xe8e0d2, 0xcfb48c, 0x8fb0bd, 0xe0b9a0,
];
/** Mostly clay tiles, which `weathered.ts` draws on anything this red. The rest is painted zinc. */
export const ROOFS = [0x8c2f22, 0xa4492c, 0x9a4026, 0x7d3323, 0x8c2f22, 0xa4492c, 0x44546a, 0x2f5d50];
const TRIMS = [0xf1eee4, 0xf1eee4, 0xe3d6bd, 0x5b3a26];
const DOORS = [0x6b4a2e, 0x4c2f1d, 0x3f5f4a, 0x8a5a32];
/** The tiles that cover the foot of a wall, against the splashing rain. */
const SKIRTINGS = [0x6e3b30, 0x59656b, 0x8a7a63, 0x3f5a52];
export const TANKS = [0xd06a1c, 0x2465b5];
const CONCRETE = 0x8d877b;
const FLOOR_TILE = 0xb7a58c;
const IRON = 0x2c3134;
const POT = 0x9a4a2c;
const LEAF = 0x3f6a2c;
const PANEL = 0x2c1d13;

const STOREY = 2.9;
const FLOOR = 0.15;
const EAVES = 0.5;
const TALL_SHARE = 0.3;
const FULL_TURN = Math.PI / 2;

export const pick = <T>(from: readonly T[], next: () => number) => from[Math.floor(next() * from.length)]!;

/** What one house is painted with. */
interface Paint {
  wall: number;
  roof: number;
  trim: number;
  door: number;
  skirting: number;
}

/** The walls of one house, without the porch. */
interface Body {
  width: number;
  depth: number;
  /** Middle, from the middle of the plot. */
  z: number;
  /** Where the walls end and the roof starts. */
  top: number;
}

type RoofForm = "along" | "facing" | "hip";

/** A frame, glass and, near the road, glazing bars and a sill. */
export function framedWindow(shapes: Shapes, width: number, height: number, x: number, y: number, z: number, trim: number, isNear: boolean): void {
  shapes.pane(width + 0.24, height + 0.24, x, y, z + 0.02, trim);
  shapes.window(width, height, x, y, z + 0.05);
  if (!isNear) return;
  shapes.pane(0.07, height, x, y, z + 0.08, trim);
  shapes.pane(width, 0.07, x, y + height * 0.2, z + 0.08, trim);
  shapes.box(width + 0.4, 0.08, 0.2, x, y - height / 2 - 0.14, z + 0.1, trim);
}

function door(shapes: Shapes, x: number, y: number, z: number, { trim, door: wood }: Paint, isNear: boolean): void {
  shapes.pane(1.26, 2.5, x, y + 1.25, z + 0.02, trim);
  shapes.pane(1, 2, x, y + 1, z + 0.05, wood);
  if (!isNear) return;
  // The opening above a door that lets the warm air out.
  shapes.pane(1, 0.24, x, y + 2.2, z + 0.05, PANEL);
  for (const side of [-0.24, 0.24]) for (const [height, up] of [[0.6, 0.45], [0.85, 1.35]] as const) shapes.pane(0.34, height, x + side, y + up, z + 0.08, PANEL);
}

export function sideWindows(shapes: Shapes, { width, z }: Pick<Body, "width" | "z">, y: number, trim: number): void {
  for (const side of [-1, 1]) {
    for (const [wide, high, out, hex] of [[1.34, 1.34, 0.05, trim], [1.1, 1.1, 0.08, 0x2b3640], [0.07, 1.1, 0.11, trim]] as const) {
      shapes.add(new THREE.PlaneGeometry(wide, high).rotateY(side * FULL_TURN).translate(side * (width / 2 + out), y, z), hex);
    }
  }
}

/** Four slopes that meet in a ridge along the longer side. */
function hipRoof(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const [x, z] = [width / 2, depth / 2];
  const along = Math.max(x - z, 0);
  const back = Math.max(z - x, 0);
  const corners = [[-x, 0, z], [x, 0, z], [x, 0, -z], [-x, 0, -z]] as const;
  const [first, last] = [[-along, rise, back], [along, rise, -back]] as const;
  const isLong = along > 0;
  const faces = isLong
    ? [corners[0], corners[1], last, corners[0], last, first, corners[2], corners[3], first, corners[2], first, last, corners[1], corners[2], last, corners[3], corners[0], first]
    : [corners[0], corners[1], first, corners[2], corners[3], last, corners[1], corners[2], last, corners[1], last, first, corners[3], corners[0], first, corners[3], first, last];
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(faces.flat(), 3));
  shape.computeVertexNormals();
  return shape;
}

export function gableRoof(shapes: Shapes, { width, depth, z, top }: Body, rise: number, isFacing: boolean, { wall, roof, trim }: Pick<Paint, "wall" | "roof" | "trim">, isNear: boolean): void {
  // Drawn with the ridge along X and turned for a gable that faces the road.
  const [length, across] = isFacing ? [depth, width] : [width, depth];
  const set = (shape: THREE.BufferGeometry, hex: number) =>
    shapes.add((isFacing ? shape.rotateY(FULL_TURN) : shape).translate(0, top, z), hex);
  const half = across / 2;
  const gable = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, rise)]);
  set(new THREE.ExtrudeGeometry(gable, { depth: length, bevelEnabled: false }).rotateY(FULL_TURN).translate(-length / 2, 0, 0), wall);
  const slope = Math.atan2(rise, half);
  const run = Math.hypot(half, rise) + EAVES;
  for (const side of [-1, 1]) {
    const tilted = (shape: THREE.BufferGeometry) => shape.rotateX(side * slope).translate(0, rise + 0.06, 0);
    set(tilted(new THREE.BoxGeometry(length + 2 * EAVES, 0.1, run).translate(0, 0, (side * run) / 2)), roof);
    if (isNear) set(tilted(new THREE.BoxGeometry(length + 2 * EAVES + 0.04, 0.2, 0.06).translate(0, -0.03, side * run)), trim);
  }
  if (isNear) set(new THREE.BoxGeometry(length + 2 * EAVES, 0.14, 0.26).translate(0, rise + 0.1, 0), roof);
}

function addRoof(shapes: Shapes, body: Body, form: RoofForm, rise: number, paint: Paint, isNear: boolean): void {
  if (form !== "hip") return gableRoof(shapes, body, rise, form === "facing", paint, isNear);
  const [width, depth] = [body.width + 2 * EAVES, body.depth + 2 * EAVES];
  shapes.box(width, 0.16, depth, 0, body.top + 0.02, body.z, paint.trim);
  shapes.add(hipRoof(width + 0.1, depth + 0.1, rise).translate(0, body.top + 0.1, body.z), paint.roof);
}

/** A roof on posts over the steps, and a low wall that leaves the way to the door open. */
function porch(shapes: Shapes, width: number, wallAt: number, edge: number, doorAt: number, paint: Paint, isNear: boolean): void {
  const reach = edge - wallAt;
  const [high, low] = [2.85, 2.4];
  const slope = Math.atan2(high - low, reach);
  const length = reach / Math.cos(slope) + 0.3;
  shapes.add(new THREE.BoxGeometry(width + 0.3, 0.1, length).translate(0, 0, length / 2).rotateX(slope).translate(0, high, wallAt), paint.roof);
  const posts = isNear && width > 6.5 ? [-0.5, -0.17, 0.17, 0.5] : [-0.5, 0.5];
  for (const at of posts) shapes.box(0.16, low + 0.05, 0.16, at * (width - 0.3), low / 2, edge - 0.15, paint.trim);
  if (isNear) lowWall(shapes, width, edge - 0.15, doorAt, 0.55, paint.wall, paint.trim);
}

/** From one side of the plot to the other, with an opening in front of the door. */
function lowWall(shapes: Shapes, width: number, z: number, doorAt: number, height: number, hex: number, cap: number): void {
  for (const [from, to] of [[-width / 2, doorAt - 0.7], [doorAt + 0.7, width / 2]] as const) {
    if (to - from < 0.3) continue;
    const middle = (from + to) / 2;
    shapes.box(to - from, height, 0.12, middle, FLOOR + height / 2, z, hex);
    shapes.box(to - from, 0.07, 0.2, middle, FLOOR + height + 0.03, z, cap);
  }
}

/** A small yard behind a wall with an iron gate, and a shade over the door. */
function yard(shapes: Shapes, width: number, wallAt: number, edge: number, doorAt: number, paint: Paint): void {
  shapes.box(1.9, 0.12, 0.95, doorAt, FLOOR + 2.65, wallAt + 0.47, paint.roof);
  lowWall(shapes, width, edge - 0.12, doorAt, 0.85, paint.wall, paint.trim);
  for (const side of [-0.8, 0.8]) {
    shapes.box(0.28, 1.35, 0.28, doorAt + side, FLOOR + 0.67, edge - 0.14, paint.skirting);
    shapes.box(0.38, 0.1, 0.38, doorAt + side, FLOOR + 1.4, edge - 0.14, paint.trim);
  }
  for (const y of [0.25, 1]) shapes.box(1.3, 0.05, 0.05, doorAt, FLOOR + y, edge - 0.12, IRON);
  for (let bar = -0.5; bar <= 0.5; bar += 0.25) shapes.pane(0.04, 0.9, doorAt + bar, FLOOR + 0.62, edge - 0.09, IRON);
}

/** The flat roof of the porch as a balcony, with a railing and a door to it. */
function balcony(shapes: Shapes, width: number, wallAt: number, edge: number, paint: Paint): void {
  const reach = edge - wallAt;
  shapes.box(width + 0.1, 0.18, reach, 0, STOREY, wallAt + reach / 2, paint.trim);
  for (const side of [-0.5, 0.5]) shapes.box(0.22, STOREY, 0.22, side * (width - 0.3), STOREY / 2, edge - 0.2, paint.wall);
  for (const y of [0.45, 0.9]) shapes.box(width, 0.06, 0.06, 0, STOREY + y, edge - 0.08, paint.trim);
  for (let x = -width / 2 + 0.1; x <= width / 2; x += 0.6) shapes.pane(0.06, 0.9, x, STOREY + 0.45, edge - 0.04, paint.trim);
}

function pots(shapes: Shapes, width: number, z: number, doorAt: number, own: () => number): void {
  for (let x = -width / 2 + 0.5; x < width / 2 - 0.3; x += 0.7) {
    if (Math.abs(x - doorAt) < 0.95 || own() < 0.55) continue;
    shapes.box(0.28, 0.3, 0.28, x, FLOOR + 0.15, z, POT);
    shapes.add(new THREE.IcosahedronGeometry(0.28 + own() * 0.12, 0).translate(x, FLOOR + 0.52, z), LEAF);
  }
}

/**
 * One house. It takes five numbers from `next` whatever it looks like, so that what comes after it stays in place.
 * `isNear` is for a house that riders pass closely. Without it only the outline, door and windows are drawn.
 */
export function house(shapes: Shapes, width: number, next: () => number, isNear = false): void {
  const plot = 6 + next() * 2;
  const isTall = next() < TALL_SHARE;
  const own = chances(Math.floor(next() * 2 ** 32));
  const rise = 1.5 + next() * 0.8;
  const roofed = next();
  const paint: Paint = {
    wall: pick(WALLS, own), roof: ROOFS[Math.floor(roofed * ROOFS.length)]!, trim: pick(TRIMS, own), door: pick(DOORS, own), skirting: pick(SKIRTINGS, own),
  };
  const form = pick<RoofForm>(["along", "along", "facing", "hip", "hip"], own);
  const front = own();
  const doorAt = (own() < 0.5 ? -1 : 1) * width * 0.25;

  const reach = 1.5 + own() * 0.3;
  const edge = plot / 2;
  const wallAt = edge - reach;
  const body: Body = { width, depth: plot - reach, z: -reach / 2, top: FLOOR + STOREY * (isTall ? 2 : 1) };
  // Down into the ground, because a slope falls away under it.
  shapes.box(width, 1.15, plot, 0, FLOOR - 0.575, 0, CONCRETE);
  shapes.box(body.width, body.top, body.depth, 0, body.top / 2, body.z, paint.wall);
  addRoof(shapes, body, form, rise, paint, isNear);

  // In front of the tiles at the foot of the wall.
  const face = wallAt + 0.03;
  door(shapes, doorAt, FLOOR, face, paint, isNear);
  const windowWidth = Math.min(width * 0.28, 1.9);
  framedWindow(shapes, windowWidth, 1.25, -doorAt, FLOOR + 1.6, face, paint.trim, isNear);
  const hasBalcony = isTall && front < 0.5;
  if (isTall) {
    const up = FLOOR + STOREY;
    if (hasBalcony) door(shapes, doorAt, up, face, paint, isNear);
    else framedWindow(shapes, 1.2, 1.2, doorAt, up + 1.5, face, paint.trim, isNear);
    framedWindow(shapes, windowWidth, 1.2, -doorAt, up + 1.5, face, paint.trim, isNear);
  }
  if (!isNear) {
    if (front < 0.6) porch(shapes, width, wallAt, edge, doorAt, paint, false);
    return;
  }

  shapes.add(new THREE.PlaneGeometry(width, reach).rotateX(-FULL_TURN).translate(0, FLOOR + 0.02, wallAt + reach / 2), FLOOR_TILE);
  shapes.box(width + 0.06, 0.7, body.depth + 0.06, 0, FLOOR + 0.35, body.z, paint.skirting);
  sideWindows(shapes, body, FLOOR + 1.65, paint.trim);
  if (isTall) sideWindows(shapes, body, FLOOR + STOREY + 1.5, paint.trim);
  if (hasBalcony) balcony(shapes, width, wallAt, edge, paint);
  else if (front < 0.6) porch(shapes, width, wallAt, edge, doorAt, paint, true);
  else yard(shapes, width, wallAt, edge, doorAt, paint);
  pots(shapes, width, edge - 0.5, doorAt, own);
  if (isTall && own() < 0.5) {
    const [x, z] = [-doorAt, body.z - body.depth / 4];
    shapes.box(1, rise + 0.5, 1, x, body.top + rise / 2, z, CONCRETE);
    shapes.add(new THREE.CylinderGeometry(0.5, 0.55, 1.2, 8).translate(x, body.top + rise + 0.85, z), pick(TANKS, own));
  }
}
