import * as THREE from "three";
import type { Road } from "../sim/road/road";
import { clearOfFork } from "./fork-view";
import { facingRoad } from "./props";
import { house } from "./houses";
import { createJunctions } from "./junctions";
import type { Terrain } from "./terrain";
import { isAtJunction, isKeptClear } from "./town-stretch";
import { SIGN_INDEX, SIGN_PIXELS, Shapes, random, roof } from "./town";
import { treeAt, type TreeAt } from "./town-trees";

/*
 * What stands where on the real road from Pujon to Batu, drawn from code so it adds nothing to the download.
 * Places are metres along the road and beside it, taken from OpenStreetMap. No emblem or brand is copied.
 */

/**
 * Songgoriti and its neighbours below the road: metres along the road, and metres between one house and the next,
 * closer where OpenStreetMap has more buildings on this side. The real ones are mostly 150 to 350 m out, too far to see
 * through the haze, so they stand much nearer here.
 */
const SETTLEMENT = [
  { start: 1400, end: 1750, every: 9 },
  { start: 1750, end: 2600, every: 3.5 },
  { start: 2600, end: 3150, every: 6 },
  { start: 3150, end: 3600, every: 4 },
] as const;
/** The houses stand between these metres from the road. */
const BELOW_ROAD = [30, 105] as const;

/** Balai Kota Among Tani. It stands about 100 m back in the real town, and nearer here so that a rider sees it. */
const HALL = { s: 5815, d: -62 };
const PETROL = { s: 6442, d: -22 };
const SCHOOL = { s: 6510, d: 24 };

const WHITE = 0xe9e7e0;
const HALL_WALL = 0xcfd0cb;
const RED_TILE = 0x8c2f22;
const OLD_STONE = 0x77756a;
const HEDGE = 0x3c6b2b;
const TRUNK = 0x5a4634;
const GLASS = 0x2b3640;
const STEEL = 0x5d646b;

/** Stands the next shapes at metre `s`, `d` metres beside the road, facing it. */
function placing(road: Road, terrain: Terrain, shapes: Shapes) {
  return (s: number, d: number, turn = 0) => {
    const { x, z } = road.toWorld(s, d);
    return shapes.at(x, terrain.groundAt(x, z), z, facingRoad(Math.sign(d)) - road.at(s).heading + turn);
  };
}
type Place = ReturnType<typeof placing>;

function settlement(road: Road, terrain: Terrain, shapes: Shapes, trees: TreeAt[]): void {
  const next = random(53);
  const [near, far] = BELOW_ROAD;
  for (const { start, end, every } of SETTLEMENT) {
    for (let s = start; s < end; s += every * (0.5 + next())) {
      const { x, z } = road.toWorld(s, -(near + (far - near) * next()));
      const width = 6 + next() * 4;
      const facing = next() * Math.PI;
      // Inside a bend the same offset comes near another part of the road.
      if (terrain.distanceToRoad(x, z) < near - 2) continue;
      shapes.at(x, terrain.groundAt(x, z), z, facing);
      house(shapes, width, next);
      if (next() >= 0.4) continue;
      const size = 1.1 + next() * 0.6;
      const at = new THREE.Vector3(width, 0, 4).applyMatrix4(shapes.frame);
      trees.push({ species: trees.length % 3 ? "pohon_kecil" : "glodokan", s, x: at.x, y: at.y, z: at.z, height: size * 5, turn: facing });
    }
  }
}

/** Whether something beside the road would stand in the way of the fork. */
const isOnFork = (road: Road, s: number, d: number) => {
  const { x, z } = road.toWorld(s, d);
  return clearOfFork(road).isOnOtherRoad(x, z, 2);
};

/** A wall or hedge that follows the road, in pieces short enough for the bends. */
function fence(road: Road, place: Place, from: number, to: number, d: number, height: number, hex: number, cap?: number): void {
  for (let s = from; s < to; s += 3) {
    if (isAtJunction(road, s + 1.5, Math.sign(d), 2) || isOnFork(road, s + 1.5, d)) continue;
    const shapes = place(s + 1.5, d);
    shapes.box(3.1, height + 0.6, 0.35, 0, height / 2 - 0.3, 0, hex);
    if (cap !== undefined) shapes.box(3.1, 0.14, 0.5, 0, height + 0.05, 0, cap);
  }
}

/** The white paint at the foot of the trunks along the old road into town. */
function paintedFoot(shapes: Shapes): void {
  shapes.box(0.56, 1.4, 0.56, 0, 0.7, 0, WHITE);
}

/** Two little pillars with a roof of their own each, beside the warungs before the last bends. */
function gazebos(place: Place): void {
  for (const s of [3730, 3740]) {
    const shapes = place(s, -7.6);
    for (const x of [-0.7, 0.7]) for (const z of [-0.7, 0.7]) shapes.box(0.16, 2.3, 0.16, x, 1.1, z, TRUNK);
    shapes.box(1.8, 0.2, 1.8, 0, 0.1, 0, OLD_STONE);
    shapes.add(new THREE.ConeGeometry(1.6, 1, 4).rotateY(Math.PI / 4).translate(0, 2.75, 0), RED_TILE);
  }
}

/** The tree-lined stretch, the walled compound and the houses with hedges where the town begins. */
function intoTown(road: Road, terrain: Terrain, place: Place, trees: TreeAt[]): void {
  const next = random(61);
  for (let s = 4020; s < 4640; s += 12) {
    for (const side of [-1, 1]) {
      // The side lanes stay open, and nothing stands before the stalls.
      if (isAtJunction(road, s, side, 6) || isOnFork(road, s, side * 7.4) || road.route.stops.some((stop) => stop.side === side && Math.abs(stop.s - s) < 10)) continue;
      const size = 0.85 + next() * 0.3;
      paintedFoot(place(s, side * 7.4));
      trees.push(treeAt(road, terrain, "pohon_rimbun", s, side * 7.4, size * 7.5, s + side));
    }
  }
  fence(road, place, 4040, 4230, -8.8, 1.1, OLD_STONE);
  fence(road, place, 4670, 4850, -9, 2.2, 0xd8d2c4, 0x8d877b);
  for (const [from, to, side] of [
    [4890, 4970, -1], [5020, 5100, -1], [4660, 4800, 1], [5020, 5220, 1], [5240, 5760, -1], [5880, 6400, -1], [5240, 6100, 1],
  ] as const) {
    fence(road, place, from, to, side * 9.2, 0.8, HEDGE);
  }
  for (let s = 4650; s < 6420; s += 27) {
    for (const side of [-1, 1]) {
      const at = s + next() * 8;
      if (isKeptClear(road, at, side) || isOnFork(road, at, side * 10.2) || (side < 0 && at > 4670 && at < 4850)) continue;
      const size = 0.7 + next() * 0.4;
      paintedFoot(place(at, side * 10.2));
      const species = (["pinus", "pohon_rimbun", "pohon_kecil"] as const)[trees.length % 3]!;
      trees.push(treeAt(road, terrain, species, at, side * 10.2, size * (species === "pinus" ? 9.5 : 7.5), at + side));
    }
  }
}

/** A hipped roof over a block of this width and depth. */
function hipRoof(shapes: Shapes, width: number, depth: number, height: number, x: number, y: number, z: number): void {
  const cone = new THREE.ConeGeometry(Math.SQRT1_2, height, 4).rotateY(Math.PI / 4);
  shapes.add(cone.scale(width + 1.4, 1, depth + 1.4).translate(x, y + height / 2, z), RED_TILE);
}

function cityHall(place: Place, trees: TreeAt[]): void {
  const shapes = place(HALL.s, HALL.d);
  // A wide grey-white block of four floors, a taller middle and two wings, all under red tiles.
  for (const [width, height, depth, x, z] of [[52, 13, 14, 0, -2], [18, 17, 18, 0, 0], [12, 11, 20, -30, 0], [12, 11, 20, 30, 0]] as const) {
    shapes.box(width, height + 2, depth, x, height / 2 - 1, z, HALL_WALL);
    hipRoof(shapes, width, depth, 4.5, x, height, z);
    for (let floor = 0; floor < Math.floor(height / 3.2); floor++) {
      shapes.box(width + 0.3, 0.25, depth + 0.3, x, floor * 3.2 + 3.2, z, WHITE);
      for (let at = -width / 2 + 2; at <= width / 2 - 1.5; at += 3) shapes.pane(1.7, 1.8, x + at, floor * 3.2 + 1.7, z + depth / 2 + 0.04, GLASS);
    }
  }
  // The porch with its columns, a plain gold disc where the state emblem hangs, and the name.
  shapes.box(13, 0.6, 6, 0, 9, 11.5, WHITE);
  for (const x of [-5.5, -2, 2, 5.5]) shapes.box(0.7, 9, 0.7, x, 4.5, 13.8, WHITE);
  shapes.add(new THREE.CircleGeometry(1.2, 14).translate(0, 14.6, 9.06), 0xd9a520);
  shapes.box(12, 2.3, 0.3, 0, 10.4, 14.4, 0x14466b);
  shapes.sign(SIGN_INDEX.hall, 11.6, (11.6 * SIGN_PIXELS.height) / SIGN_PIXELS.width, 0, 10.4, 14.6);
  // Broad steps, the paved square before them and the flag.
  for (let step = 0; step < 4; step++) shapes.box(18 - step, 0.25, 6 - step * 1.3, 0, 0.1 + step * 0.25, 17 - step * 0.65, 0xaaa59a);
  shapes.box(44, 0.12, 34, 0, 0.02, 36, 0xa89a82);
  shapes.box(0.14, 11, 0.14, 0, 5.5, 34, WHITE);
  shapes.box(2.1, 0.7, 0.05, 1.1, 10.55, 34, 0xc0140f);
  shapes.box(2.1, 0.7, 0.05, 1.1, 9.85, 34, WHITE);
  // Tall conifers beside the porch and palms round the square.
  const stand = (species: "pinus" | "palem_raja", x: number, z: number, height: number) => {
    const at = new THREE.Vector3(x, 0, z).applyMatrix4(shapes.frame);
    trees.push({ species, s: HALL.s, x: at.x, y: at.y, z: at.z, height, turn: x + z });
  };
  for (const x of [-20, -15, 15, 20]) stand("pinus", x, 18, 10.5);
  for (const x of [-23, 23]) for (const z of [30, 42, 52]) stand("palem_raja", x, z, 8);
}

/** The kerb in front of the city hall, painted black and white. */
function hallKerb(place: Place): void {
  for (let s = HALL.s - 48, block = 0; s < HALL.s + 48; s += 1.5, block++) {
    place(s, -5).box(1.5, 0.3, 0.3, 0, 0.1, 0, block % 2 ? 0x1b1c1e : WHITE);
  }
}

function petrolStation(place: Place): void {
  const shapes = place(PETROL.s, PETROL.d);
  shapes.box(22, 0.12, 20, 0, 0.02, 4, 0x55575a);
  for (const x of [-7, 7]) shapes.box(0.45, 5, 0.45, x, 2.5, 4, WHITE);
  shapes.box(18, 0.8, 9, 0, 5.2, 4, WHITE);
  shapes.box(18.1, 0.25, 9.1, 0, 4.9, 4, 0xc0140f);
  for (const x of [-4, 0, 4]) {
    shapes.box(0.8, 1.6, 0.5, x, 0.8, 4, 0xc0140f);
    shapes.pane(0.5, 0.4, x, 1.25, 4.27, GLASS);
  }
  shapes.box(12, 4, 5, 0, 1.8, -7, WHITE);
  shapes.pane(8, 2.4, 0, 1.3, -4.46, GLASS);
  shapes.sign(SIGN_INDEX.fuel, 4.2, (4.2 * SIGN_PIXELS.height) / SIGN_PIXELS.width, 0, 5.2, 8.6);
}

function school(road: Road, place: Place): void {
  for (let s = 6476; s < 6546; s += 1.2) place(s, 8.4).box(0.09, 1.7, 0.09, 0, 0.75, 0, 0x2f5d43);
  fence(road, place, 6476, 6546, 8.4, 0.5, WHITE);
  const shapes = place(SCHOOL.s, SCHOOL.d);
  shapes.box(46, 8, 9, 0, 3, 0, 0xe6dcc0);
  shapes.add(roof(46, 9, 2.6, 7), RED_TILE);
  for (const y of [1.6, 5]) for (let x = -20; x <= 20; x += 4) shapes.pane(2.4, 1.5, x, y, 4.54, GLASS);
  shapes.box(46, 0.2, 1.6, 0, 3.4, 5.2, STEEL);
  shapes.sign(SIGN_INDEX.school, 6, (6 * SIGN_PIXELS.height) / SIGN_PIXELS.width, 0, 6.6, 4.7);
}

/** What stands beside the road into town. Its trees are added to `trees`, to be drawn with the others. */
export function createSights(road: Road, terrain: Terrain, trees: TreeAt[] = []): THREE.Group {
  const root = new THREE.Group();
  if (road.route.id !== "batu") return root;
  const shapes = new Shapes();
  const place = placing(road, terrain, shapes);
  settlement(road, terrain, shapes, trees);
  gazebos(place);
  intoTown(road, terrain, place, trees);
  cityHall(place, trees);
  hallKerb(place);
  petrolStation(place);
  school(road, place);
  root.add(createJunctions(road, terrain, shapes), ...shapes.meshes());
  return root;
}
