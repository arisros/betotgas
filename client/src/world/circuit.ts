import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FINISH_MARGIN, TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import type { Stretch } from "../sim/road/route";
import { circuitView } from "./circuit-view";
import { facingRoad } from "./props";
import { ribbon, type Terrain } from "./terrain";
import { random, Shapes } from "./town";

/*
 * What stands around a race track, drawn from code so it adds nothing to the download: kerbs, gravel, fences, boards,
 * the pits and the grandstands. Offsets along the track itself count as on a road, see `circuit-view.ts`. Those of
 * buildings are real metres from the centre line.
 */

interface Stand {
  s: number;
  d: number;
  length: number;
  rows: number;
  hasRoof?: boolean;
}

interface Site {
  /** The building with the garages, from `start` to `end` along the track. */
  pits: Stretch & { d: number; depth: number };
  pitLane: readonly Stretch[];
  stands: readonly Stand[];
}

const small = (s: number, d: number): Stand => ({ s, d, length: 34, rows: 7 });

/** Measured from OpenStreetMap along the track. The track there has no heights, so those are our own. */
const SITES: Record<string, Site> = {
  mandalika: {
    pits: { start: 3900, end: 4202, d: -40, depth: 20 },
    pitLane: [{ start: 3830, end: 4210 }, { start: -80, end: 205 }],
    stands: [
      { s: 4134, d: 47, length: 150, rows: 13, hasRoof: true }, { s: 4010, d: 49, length: 44, rows: 11, hasRoof: true },
      { s: 3915, d: 66, length: 120, rows: 11, hasRoof: true },
      ...[
        [323, 52], [363, 57], [405, 61], [444, 65], [772, 67], [811, 63], [911, 60], [951, 46], [1041, 46], [1084, 56], [1167, 56], [1210, 58],
        [1364, 51], [1399, 47], [1458, 52], [1487, 61], [2245, 85], [2390, 77], [2502, 60], [3200, -72], [3242, -69], [3279, -66], [3564, -74],
      ].map(([s, d]) => small(s!, d!)),
    ],
  },
};

const BEND = 1 / 300;
const SHARP_BEND = 1 / 95;
const KERB = { from: TARMAC_HALF_WIDTH - 0.12, to: TARMAC_HALF_WIDTH + 0.95, stripe: 2, lead: 14 };
const GRAVEL = { from: 5.6, to: 15, lead: 10 };
const FENCE_OFFSET = 16.4;
const FENCE_POST_SPACING = 4;
const PIT_WALL_OFFSET = 10.8;
const PIT_LANE = { from: 11.6, to: 21 };

const WHITE = 0xf0efe9;
const RED = 0xc4231c;
const STEEL = 0x8d9698;
const CONCRETE = 0xb5b2a8;
const DARK = 0x23282c;
const SEATS = [0x1f5fa8, 0xc4231c, 0xe8e6de];
const SHIRTS = [0xe2c36b, 0xf0ece2, 0xc2392b, 0x2c5aa0, 0x2f7d4f, 0x23272b, 0xd07a12];
const BOARDS = ["BETOT GAS", "MANDALIKA", "LOMBOK", "GAS POL, REM POL", "SALAM SATU ASPAL", "START", "FINISH"] as const;
const BOARD_COLORS = ["#b3271e", "#14466b", "#1f5c38", "#23272b", "#c9871f", "#1b1c1e", "#1b1c1e"] as const;
const START_BOARD = 5;
const FINISH_BOARD = 6;
const FENCE_BOARDS = 5;

/** The stretches where `isWanted` holds, each longer by `lead` metres at both ends. */
function stretchesWhere(road: Road, isWanted: (curvature: number) => boolean, lead: number): Stretch[] {
  const found: Stretch[] = [];
  for (let s = road.start; s < road.end; s += 2) {
    if (!isWanted(road.at(s).curvature)) continue;
    const last = found.at(-1);
    const [start, end] = [Math.max(s - lead, road.start), Math.min(s + 2 + lead, road.end)];
    if (last && start <= last.end) last.end = end;
    else found.push({ start, end });
  }
  return found;
}

const paintedStrip = (view: Road, from: number, to: number, start: number, end: number, y: number, hex: number, spacing = 2) => {
  const { r, g, b } = new THREE.Color(hex);
  const ends = [from, to].sort((one, other) => one - other);
  return ribbon(view, ends.map((d) => ({ d, y })), start, end, spacing, { color: () => [r, g, b] });
};

function createKerbs(view: Road): THREE.BufferGeometry[] {
  return stretchesWhere(view, (curvature) => Math.abs(curvature) > BEND, KERB.lead).flatMap(({ start, end }) =>
    [-1, 1].flatMap((side) => Array.from({ length: Math.floor((end - start) / KERB.stripe) }, (_, index) => {
      const from = start + index * KERB.stripe;
      return paintedStrip(view, side * KERB.from, side * KERB.to, from, from + KERB.stripe, 0.03, index % 2 ? WHITE : RED, KERB.stripe);
    })));
}

/** Gravel on the outside of the sharp bends. */
function createTraps(view: Road): THREE.BufferGeometry[] {
  return [-1, 1].flatMap((side) => stretchesWhere(view, (curvature) => curvature * -side > SHARP_BEND, GRAVEL.lead)
    .map(({ start, end }) => paintedStrip(view, side * GRAVEL.from, side * GRAVEL.to, start, end, -0.06, 0xb9a883)));
}

/** The line that ends the lap, and the places on the grid before it. */
function createGrid(view: Road): THREE.BufferGeometry[] {
  const finish = view.length - FINISH_MARGIN;
  const squares = Array.from({ length: 32 }, (_, index) => {
    const from = -TARMAC_HALF_WIDTH + ((index % 16) * TARMAC_HALF_WIDTH) / 8;
    const row = Math.floor(index / 16);
    return paintedStrip(view, from, from + TARMAC_HALF_WIDTH / 8, finish + row * 0.8, finish + (row + 1) * 0.8, 0.014, (index + row) % 2 ? WHITE : 0x1b1c1e, 0.8);
  });
  const places = Array.from({ length: 18 }, (_, index) => {
    const [s, middle] = [finish - 8 - index * 6, (index % 3 - 1) * 1.9];
    return paintedStrip(view, middle - 0.45, middle + 0.45, s, s + 0.2, 0.014, WHITE, 0.2);
  });
  return [...squares, ...places];
}

function boardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 64 * BOARDS.length;
  const context = canvas.getContext("2d")!;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "italic 800 50px 'Barlow Condensed', sans-serif";
  BOARDS.forEach((text, index) => {
    context.fillStyle = BOARD_COLORS[index]!;
    context.fillRect(0, index * 64, 512, 64);
    context.fillStyle = "#fff6dc";
    context.fillText(text, 256, index * 64 + 35, 480);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

function board(index: number, width: number, height: number): THREE.BufferGeometry {
  const face = new THREE.PlaneGeometry(width, height);
  const uv = face.getAttribute("uv");
  for (let corner = 0; corner < uv.count; corner++) uv.setY(corner, 1 - (index + 1 - uv.getY(corner)) / BOARDS.length);
  return face;
}

/** Steps with seats, and a crowd on them. Its front looks along +Z. */
function grandstand(shapes: Shapes, { length, rows, hasRoof }: Stand, next: () => number): void {
  const [deep, high, depth] = [0.85, 0.48, rows * 0.85];
  const stepAt = (row: number) => ({ y: 1.3 + row * high, z: depth / 2 - (row + 0.5) * deep });
  const block = length / Math.max(Math.round(length / 12), 1);
  for (let row = 0; row < rows; row++) {
    const { y, z } = stepAt(row);
    shapes.box(length, y + 3, deep, 0, (y - 3) / 2, z, CONCRETE);
    for (let x = -length / 2 + block / 2, index = 0; x < length / 2; x += block, index++) {
      shapes.pane(block - 1, 0.34, x, y + 0.2, z + 0.1, SEATS[index % SEATS.length]!);
    }
    for (let x = -length / 2 + 0.6; x < length / 2 - 0.4; x += 0.75) {
      if (next() > 0.5) continue;
      shapes.pane(0.42, 0.55, x, y + 0.6, z + 0.16, SHIRTS[Math.floor(next() * SHIRTS.length)]!);
      shapes.pane(0.2, 0.24, x, y + 1.0, z + 0.16, 0x9a6b4c);
    }
  }
  shapes.box(length, 0.9, 0.08, 0, 1.75, depth / 2 + 0.05, WHITE);
  if (!hasRoof) return;
  const top = stepAt(rows).y + 3.4;
  shapes.add(new THREE.BoxGeometry(length + 1, 0.22, depth + 2.4).rotateX(-0.09).translate(0, top, 0.6), WHITE);
  for (let x = -length / 2 + 0.5; x <= length / 2; x += (length - 1) / Math.round(length / 12)) {
    shapes.box(0.3, top + 3, 0.3, x, (top - 3) / 2, -depth / 2 + 0.2, STEEL);
  }
}

/** Garages below, a row of glass above them and a deck on the roof. */
function pitBuilding(shapes: Shapes, length: number, depth: number): void {
  const front = depth / 2;
  shapes.box(length, 13, depth, 0, 3.5, 0, WHITE);
  shapes.box(length + 2, 0.4, depth + 5, 0, 5.1, 1.5, 0xd9d8d2);
  shapes.box(length + 2, 0.5, depth + 6, 0, 10.2, 2, 0xd9d8d2);
  shapes.pane(length - 2, 3.2, 0, 7.6, front + 0.05, 0x1d3340);
  const bays = Math.round(length / 7);
  for (let bay = 0; bay < bays; bay++) {
    const x = ((bay + 0.5) / bays - 0.5) * length;
    shapes.pane(5.4, 3.7, x, 1.95, front + 0.04, bay % 4 === 3 ? 0x9aa2a6 : DARK);
    shapes.pane(5.4, 0.6, x, 4.2, front + 0.06, bay % 2 ? RED : 0x14466b);
    shapes.pane(0.14, 3.2, x, 7.6, front + 0.08, WHITE);
    if (bay % 3 === 0) shapes.box(0.35, 5, 0.35, x + 3.4, 2.5, front + 3.6, STEEL);
  }
}

export function createCircuit(road: Road, terrain: Terrain): THREE.Object3D[] {
  const { circuit, id } = road.route;
  if (!circuit) return [];
  const view = circuitView(road);
  const site = SITES[id];
  const shapes = new Shapes();
  const faces: THREE.BufferGeometry[] = [];
  const next = random(83);
  const placeAt = (s: number, d: number, turn = facingRoad(Math.sign(d)), y?: number) => {
    const { x, y: height, z } = road.toWorld(s, d);
    return shapes.at(x, y ?? Math.max(height - 0.12, terrain.heightAt(x, z)), z, turn - road.at(s).heading);
  };
  const face = (index: number, width: number, height: number, y: number, z = 0) =>
    faces.push(board(index, width, height).translate(0, y, z).applyMatrix4(shapes.frame));

  // The fence, with a board on it now and then.
  const inPits = (s: number, side: number) => side < 0 && (site?.pitLane.some(({ start, end }) => s > start - 4 && s < end + 4) ?? false);
  const outwards = circuit.halfWidth - TARMAC_HALF_WIDTH;
  for (let s = road.start, post = 0; s < road.end; s += FENCE_POST_SPACING, post++) {
    for (const side of [-1, 1]) {
      const d = side * ((inPits(s, side) ? PIT_WALL_OFFSET : FENCE_OFFSET) + outwards);
      const [from, to] = [road.toWorld(s, d), road.toWorld(s + FENCE_POST_SPACING, d)];
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      shapes.at((from.x + to.x) / 2, from.y - 0.12, (from.z + to.z) / 2, Math.atan2(-(to.z - from.z), to.x - from.x));
      shapes.box(length + 0.05, 0.95, 0.22, 0, 0.47, 0, inPits(s, side) ? WHITE : CONCRETE);
      if (inPits(s, side)) continue;
      shapes.box(0.09, 2.6, 0.09, -length / 2, 1.9, 0, STEEL);
      for (const y of [1.6, 2.3, 3.1]) shapes.box(length, 0.03, 0.03, 0, y, 0, STEEL);
      if (post % 9 !== 4) continue;
      placeAt(s, d - side * 0.3, facingRoad(side), from.y);
      shapes.box(8.2, 1.1, 0.06, 0, 0.75, -0.05, WHITE);
      face((post * 7 + side) % FENCE_BOARDS, 8, 0.95, 0.75);
    }
  }

  // The gantries over the start and the finish.
  const half = circuit.halfWidth + 2.6;
  for (const [s, index] of [[28, START_BOARD], [road.length - FINISH_MARGIN, FINISH_BOARD]] as const) {
    placeAt(s, 0, 0, road.at(s).y);
    for (const side of [-1, 1]) shapes.box(0.6, 8, 0.6, side * half, 3.4, 0, DARK);
    shapes.box(half * 2 + 0.6, 1.9, 0.7, 0, 6.6, 0, DARK);
    for (let x = -half + 1; x < half; x += 1.1) shapes.pane(0.55, 0.3, x, 5.9, 0.37, (Math.round(x / 1.1) & 1) === 0 ? WHITE : RED);
    face(index, 9, 1.15, 6.85, 0.38);
  }

  if (site) {
    const { pits, stands } = site;
    const middle = (pits.start + pits.end) / 2;
    placeAt(middle, pits.d);
    pitBuilding(shapes, pits.end - pits.start, pits.depth);
    for (const at of [-90, 30]) faces.push(board(1, 26, 3.2).translate(at, 12.2, pits.depth / 2 + 3).applyMatrix4(shapes.frame));
    for (const at of [-90, 30]) shapes.box(26.4, 3.6, 0.3, at, 12.2, pits.depth / 2 + 2.8, DARK);
    for (const stand of stands) {
      placeAt(stand.s, stand.d);
      grandstand(shapes, stand, next);
    }
  }

  const flat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 });
  const ground = [
    ...createKerbs(view), ...createTraps(view), ...createGrid(view),
    ...(site?.pitLane ?? []).map(({ start, end }) => paintedStrip(view, -PIT_LANE.from, -PIT_LANE.to, start, Math.min(end, road.end), -0.07, 0x5d5d60)),
  ];
  const map = boardTexture();
  const painted = new THREE.Mesh(mergeGeometries(ground), flat);
  painted.receiveShadow = true;
  return [
    painted, ...shapes.meshes(),
    new THREE.Mesh(mergeGeometries(faces), new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.2 })),
  ];
}
