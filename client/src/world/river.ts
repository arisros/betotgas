import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BARRIER_OFFSET, TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { createBoulders, type Boulder } from "./boulders";
import { moveWind } from "./foliage";
import { BUND_GREEN, bundGrass, paddyWater, plantMaize, plantRice, RICE_GREENS, type Planted } from "./paddy";
import { riverLand, type RiverData, type RiverLand } from "./river-land";
import { waterMaterial } from "./stream-surface";
import { bankAt, noise, ribbon, type Terrain } from "./terrain";

const DECK_EDGE = BARRIER_OFFSET + 0.8;
const SLAB_DEPTH = 0.36;
const DECK_DEPTH = 1.45;
const ABUTMENT_HEIGHT = 4;
/** Metres from the centre of the road. */
const GIRDERS = [-4, -2, 0, 2, 4];
const RAILING = BARRIER_OFFSET + 0.35;
const WATER_STEP = 5;

const CONCRETE = new THREE.Color(0x9b998f);
const SHADED_CONCRETE = new THREE.Color(0x77756d);
const GUTTER = new THREE.Color(0x55534e);
const METAL = new THREE.Color(0x8d9698);
const WHITE = new THREE.Color(0xd9dcd6);
const BLACK = new THREE.Color(0x222426);
const DOOR = new THREE.Color(0x2463a8);
const ROOF = new THREE.Color(0xa9522f);
const WALLS = [0xd8d2bf, 0xbfd0c4, 0xe0c9a0].map((hex) => new THREE.Color(hex));
const SOIL = new THREE.Color(0x6d5a3d);
/** Metres beyond the water that stones lie on the bank. */
const STONY_BANK = 6;

function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function paint(geometry: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  const colors = Array.from({ length: plain.getAttribute("position").count }, () => color.toArray()).flat();
  plain.deleteAttribute("uv");
  return plain.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

/** The Kali Konto under its bridge, the irrigation channel, and the fields and houses around them. */
export function createRiver(road: Road, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  const land = riverLand(road);
  if (!land) return group;
  const random = seededRandom(23);
  const painted: THREE.BufferGeometry[] = [];
  /** A box standing at a place of the road, turned with it. */
  const stand = (size: [number, number, number], s: number, d: number, y: number, color: THREE.Color) => {
    const world = road.toWorld(s, d);
    painted.push(paint(new THREE.BoxGeometry(...size).rotateY(-road.at(s).heading).translate(world.x, world.y + y, world.z), color));
  };

  buildBridge(road, land, painted, stand);
  buildChannel(land.data, terrain, group, painted, stand);
  buildHouses(road, land.data, stand, painted);
  group.add(createWaterStrip(land), createRocks(land, road, terrain, random), ...createFields(road, land.data, random));
  group.add(new THREE.Mesh(mergeGeometries(painted), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  return group;
}

type Stand = (size: [number, number, number], s: number, d: number, y: number, color: THREE.Color) => void;

/** A slab on concrete girders, from one abutment to the other over two piers, with a parapet and posts at its ends. */
function buildBridge(road: Road, land: RiverLand, painted: THREE.BufferGeometry[], stand: Stand): void {
  const { start, end } = land.data.river.bridge;
  const along = (from: [number, number], to: [number, number], color: THREE.Color) =>
    painted.push(paint(ribbon(road, [{ d: from[0], y: from[1] }, { d: to[0], y: to[1] }], start, end, 2), color));
  const beam = (d: number, width: number, low: number, high: number, color: THREE.Color) => {
    const [left, right] = [d - width / 2, d + width / 2];
    along([left, high], [right, high], color);
    along([right, low], [left, low], color);
    along([left, low], [left, high], color);
    along([right, high], [right, low], color);
  };
  along([-DECK_EDGE, -SLAB_DEPTH], [DECK_EDGE, -SLAB_DEPTH], SHADED_CONCRETE);
  for (const d of GIRDERS) beam(d, 0.5, -DECK_DEPTH, -SLAB_DEPTH, CONCRETE);
  for (const d of GIRDERS) beam(d, 0.8, -DECK_DEPTH, -DECK_DEPTH + 0.22, CONCRETE);
  for (let s = start + 4; s < end; s += 8) stand([GIRDERS.at(-1)! * 2, 0.6, 0.3], s, 0, -SLAB_DEPTH - 0.3, SHADED_CONCRETE);
  for (const s of [start, end]) {
    stand([DECK_EDGE * 2, ABUTMENT_HEIGHT, 1.4], s + (s === start ? -0.5 : 0.5), 0, -0.06 - ABUTMENT_HEIGHT / 2, CONCRETE);
    stand([TARMAC_HALF_WIDTH * 2 + 0.3, 0.02, 0.2], s, 0, 0.003, BLACK);
    for (const side of [-1, 1]) {
      stand([0.5, ABUTMENT_HEIGHT - 1, 6], s + (s === start ? -3.6 : 3.6), side * (DECK_EDGE - 0.25), -0.06 - (ABUTMENT_HEIGHT - 1) / 2, CONCRETE);
    }
  }
  for (const side of [-1, 1]) {
    along([side * TARMAC_HALF_WIDTH, 0.002], [side * (TARMAC_HALF_WIDTH + 0.22), 0.002], GUTTER);
    along([side * (TARMAC_HALF_WIDTH + 0.22), 0.002], [side * DECK_EDGE, 0.002], CONCRETE);
    along([side * DECK_EDGE, -SLAB_DEPTH], [side * DECK_EDGE, 0.14], CONCRETE);
    beam(side * (DECK_EDGE + 0.05), 0.14, -SLAB_DEPTH - 0.12, -SLAB_DEPTH + 0.08, CONCRETE);
    beam(side * (RAILING + 0.02), 0.34, 0, 0.34, CONCRETE);
    beam(side * (RAILING + 0.02), 0.4, 0.34, 0.4, WHITE);
    for (const y of [0.66, 0.98]) beam(side * (RAILING + 0.02), 0.08, y, y + 0.08, METAL);
    for (let s = start; s <= end; s += 2) stand([0.2, 1.14, 0.2], s, side * (RAILING + 0.02), 0.57, CONCRETE);
    for (let s = start + 3; s < end; s += 6) stand([0.1, 0.5, 0.1], s, side * (DECK_EDGE - 0.3), -SLAB_DEPTH - 0.25, BLACK);
    for (const [from, direction] of [[start, -1], [end, 1]] as const) {
      for (let post = 1; post <= 3; post++) {
        const s = from + direction * post * 1.3;
        stand([0.16, 0.6, 0.16], s, side * RAILING, 0.3, WHITE);
        stand([0.17, 0.2, 0.17], s, side * RAILING, 0.7, BLACK);
      }
    }
  }

  const middle = (start + end) / 2;
  for (const s of [middle - 13, middle + 13]) {
    const { x, y, z } = road.toWorld(s, 0);
    const depth = y - land.levelAt(x, z) + BED_UNDER;
    stand([DECK_EDGE * 2 - 1, 0.7, 1.9], s, 0, -DECK_DEPTH - 0.35, CONCRETE);
    stand([DECK_EDGE * 2 - 3, depth - DECK_DEPTH, 1.2], s, 0, -(depth + DECK_DEPTH) / 2, CONCRETE);
    stand([DECK_EDGE * 2 - 2, 1.6, 2], s, 0, -depth + 1.2, SHADED_CONCRETE);
  }
}

const BED_UNDER = 1.5;

/** Two stone walls with water between them, and a low parapet on each side where the road crosses. */
function buildChannel(data: RiverData, terrain: Terrain, group: THREE.Group, painted: THREE.BufferGeometry[], stand: Stand): void {
  const { points, halfWidth, bridge } = data.channel;
  const water: number[] = [];
  for (let at = 0; at + 1 < points.length; at++) {
    const [fromX, fromZ] = points[at]!;
    const [toX, toZ] = points[at + 1]!;
    const length = Math.hypot(toX - fromX, toZ - fromZ);
    const steps = Math.ceil(length / 2);
    const [alongX, alongZ] = [(toX - fromX) / length, (toZ - fromZ) / length];
    for (let step = 0; step < steps; step++) {
      const [x, z] = [fromX + alongX * step * (length / steps), fromZ + alongZ * step * (length / steps)];
      const [nextX, nextZ] = [x + alongX * (length / steps), z + alongZ * (length / steps)];
      // The road goes over the channel.
      if (terrain.distanceToRoad(x, z) < DECK_EDGE + 0.5) continue;
      const [y, nextY] = [terrain.groundAt(x, z) + 0.06, terrain.groundAt(nextX, nextZ) + 0.06];
      const [acrossX, acrossZ] = [-alongZ * halfWidth, alongX * halfWidth];
      const corners = [
        [x - acrossX, y, z - acrossZ], [x + acrossX, y, z + acrossZ],
        [nextX - acrossX, nextY, nextZ - acrossZ], [nextX + acrossX, nextY, nextZ + acrossZ],
      ];
      for (const corner of [0, 1, 2, 1, 3, 2]) water.push(...corners[corner]!);
      for (const side of [-1, 1]) {
        const wall = new THREE.BoxGeometry(length / steps + 0.1, 0.45, 0.25)
          .rotateY(Math.atan2(-alongZ, alongX))
          .translate((x + nextX) / 2 + side * acrossX, (y + nextY) / 2 + 0.08, (z + nextZ) / 2 + side * acrossZ);
        painted.push(paint(wall, CONCRETE));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(water, 3));
  geometry.computeVertexNormals();
  group.add(new THREE.Mesh(geometry, waterMaterial({ color: 0x33402f, tile: 1.6, ripples: 0.12, speed: 0.5 }, "still")));
  for (const side of [-1, 1]) {
    for (let s = bridge.start + 1; s < bridge.end; s += 2) {
      stand([0.3, 0.6, 1.96], s, side * RAILING, 0.3, WHITE);
      stand([0.32, 0.14, 1.96], s, side * RAILING, 0.66, BLACK);
    }
  }
}

/** A small utility hut with a blue door in a wire fence, and village houses with tiled roofs. */
function buildHouses(road: Road, { hut, houses }: RiverData, stand: Stand, painted: THREE.BufferGeometry[]): void {
  const floor = (s: number, d: number) => bankAt(road, s, d);
  const ground = floor(hut.s, hut.d);
  const towardsRoad = -Math.sign(hut.d);
  stand([2, 2.3, 2.2], hut.s, hut.d, ground + 1.15, WHITE);
  stand([2.4, 0.15, 2.6], hut.s, hut.d, ground + 2.35, CONCRETE);
  stand([0.08, 1.8, 0.9], hut.s, hut.d + towardsRoad * 1.01, ground + 0.9, DOOR);
  for (let shift = -2.2; shift <= 2.2; shift += 1.1) {
    for (const edge of [-2.2, 2.2]) {
      stand([0.06, 1.3, 0.06], hut.s + shift, hut.d + edge, ground + 0.65, METAL);
      stand([0.06, 1.3, 0.06], hut.s + edge, hut.d + shift, ground + 0.65, METAL);
    }
  }
  for (const y of [0.5, 1.2]) {
    for (const edge of [-2.2, 2.2]) {
      stand([0.02, 0.02, 4.4], hut.s, hut.d + edge, ground + y, METAL);
      stand([4.4, 0.02, 0.02], hut.s + edge, hut.d, ground + y, METAL);
    }
  }
  houses.forEach(({ s, d }, index) => {
    const y = floor(s, d);
    const towards = -Math.sign(d);
    stand([5, 2.7, 6], s, d, y + 1.35, WALLS[index % WALLS.length]!);
    stand([0.08, 2, 1], s, d + towards * 2.51, y + 1, SOIL);
    stand([5.16, 0.5, 6.16], s, d, y + 0.2, SOIL);
    stand([0.06, 2.16, 1.2], s, d + towards * 2.5, y + 1.05, WHITE);
    for (const shift of [-2, 2]) {
      stand([0.06, 1.16, 1.3], s + shift, d + towards * 2.5, y + 1.6, WHITE);
      for (const half of [-0.27, 0.27]) stand([0.08, 0.98, 0.5], s + shift + half, d + towards * 2.51, y + 1.6, BLACK);
      stand([0.1, 2.2, 0.1], s + shift, d + towards * 3.7, y + 1.1, WHITE);
    }
    stand([1.5, 0.1, 5.2], s, d + towards * 3.2, y + 2.25, ROOF);
    stand([1.6, 0.16, 5.2], s, d + towards * 3.3, y + 0.06, CONCRETE);
    const world = road.toWorld(s, d);
    // A prism with its ridge along the road.
    const roof = new THREE.CylinderGeometry(1, 1, 7, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI).scale(3.6, 1.6, 1);
    painted.push(paint(roof.rotateY(-road.at(s).heading).translate(world.x, world.y + y + 3.5, world.z), ROOF));
  });
}

function createWaterStrip({ river, data }: RiverLand): THREE.Mesh {
  const reach = data.river.halfWidth + 3.5;
  const fine: { x: number; y: number; z: number }[] = [];
  const curve = new THREE.CatmullRomCurve3(river.map(({ x, y, z }) => new THREE.Vector3(x, y, z)), false, "centripetal", 0.5);
  const steps = Math.ceil(curve.getLength() / WATER_STEP);
  for (let step = 0; step <= steps; step++) fine.push(curve.getPointAt(step / steps));
  const positions: number[] = [];
  const places: number[] = [];
  const foams: number[] = [];
  const indices: number[] = [];
  const columns = 13;
  fine.forEach(({ x, y, z }, row) => {
    const before = fine[Math.max(row - 1, 0)]!;
    const after = fine[Math.min(row + 1, fine.length - 1)]!;
    const length = Math.hypot(after.x - before.x, after.z - before.z);
    // Rapids come and go along the river, and the water breaks along the stones of both banks.
    const rapids = THREE.MathUtils.smoothstep(noise(row * 0.23, 3.7), 0.42, 0.8);
    for (let column = 0; column < columns; column++) {
      const share = (column / (columns - 1) - 0.5) * 2;
      const across = share * reach;
      positions.push(x - ((after.z - before.z) / length) * across, y, z + ((after.x - before.x) / length) * across);
      places.push(across, row * WATER_STEP);
      const bank = THREE.MathUtils.smoothstep(Math.abs(share), 0.5, 0.8) * 0.16;
      foams.push(Math.min(0.1 + rapids * 1.1 * noise(row * 0.8, column * 0.9) + bank, 1));
      if (row + 1 < fine.length && column + 1 < columns) {
        const corner = row * columns + column;
        indices.push(corner, corner + 1, corner + columns, corner + 1, corner + columns + 1, corner + columns);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(places, 2));
  geometry.setAttribute("foam", new THREE.Float32BufferAttribute(foams, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const water = new THREE.Mesh(geometry, waterMaterial({ color: 0x2b3a30, tile: 5, ripples: 0.55, speed: 1.7 }, "stream"));
  water.onBeforeRender = moveWind;
  return water;
}

/** Boulders in the bed, thickest near the bridge where a rider looks down on them. */
function createRocks({ river, data }: RiverLand, road: Road, terrain: Terrain, random: () => number): THREE.Group {
  const bridge = road.toWorld((data.river.bridge.start + data.river.bridge.end) / 2, 0);
  const places: Boulder[] = [];
  const reach = data.river.halfWidth + STONY_BANK;
  for (let at = 0; at + 1 < river.length; at++) {
    const [from, to] = [river[at]!, river[at + 1]!];
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const isNear = Math.hypot(from.x - bridge.x, from.z - bridge.z) < 90;
    for (let walked = 0; walked < length; walked += isNear ? 0.16 : 1.6) {
      const share = walked / length;
      // Most stones lie along the banks, where a flood leaves them.
      const across = Math.sign(random() - 0.5) * random() ** 0.45 * reach;
      const x = THREE.MathUtils.lerp(from.x, to.x, share) - ((to.z - from.z) / length) * across;
      const z = THREE.MathUtils.lerp(from.z, to.z, share) + ((to.x - from.x) / length) * across;
      if (terrain.distanceToRoad(x, z) < DECK_EDGE + 1) continue;
      const level = THREE.MathUtils.lerp(from.y, to.y, share);
      const isInWater = Math.abs(across) < data.river.halfWidth;
      places.push({ x, y: isInWater ? level : Math.max(level, terrain.heightAt(x, z)), z, size: 0.16 + random() ** 4 * 1.7 });
    }
  }
  return createBoulders(places, random);
}

/** Paddies with low earth edges, and maize in rows. */
function createFields(road: Road, { fields, channel }: RiverData, random: () => number): THREE.Object3D[] {
  const earth: THREE.BufferGeometry[] = [];
  const water: THREE.BufferGeometry[] = [];
  const edges: THREE.Vector3[] = [];
  const plants = { rice: [] as Planted[], maize: [] as Planted[] };
  const growGrass = (s: number, d: number) => {
    const { x, y, z } = road.toWorld(s + (random() - 0.5) * 0.3, d + (random() - 0.5) * 0.4);
    edges.push(new THREE.Vector3(x, y + bankAt(road, s, d) + 0.1, z));
  };
  const placement = new THREE.Object3D();
  const plant = (crop: "rice" | "maize", s: number, d: number, size: number, color: THREE.Color) => {
    // The irrigation channel runs between the plots.
    if (s > channel.bridge.start - 4 && s < channel.bridge.end + 4) return;
    const { x, y, z } = road.toWorld(s, d);
    placement.position.set(x, y + bankAt(road, s, d), z);
    placement.rotation.y = random() * Math.PI * 2;
    placement.scale.setScalar(size);
    placement.updateMatrix();
    plants[crop].push({ matrix: placement.matrix.clone(), color });
  };
  for (const { crop, from, to, near, far } of fields) {
    const width = far - near;
    const across = [0, 0.25, 0.5, 0.75, 1].map((share) => ({ d: near + width * share, y: 0 }));
    const field = ribbon(road, across, from, to, 2, { height: (s, d) => bankAt(road, s, d) + 0.06 });
    if (crop === "maize") earth.push(paint(field, SOIL));
    else {
      water.push(field);
      const onBank = { height: (s: number, d: number) => bankAt(road, s, d) };
      for (const d of [near, near + width / 2, far]) {
        const outline = [[-0.32, 0], [-0.17, 0.16], [0.17, 0.16], [0.32, 0]].map(([shift, y]) => ({ d: d + shift!, y: y! }));
        earth.push(paint(ribbon(road, outline, from, to, 2, onBank), BUND_GREEN));
        for (let s = from; s < to; s += 0.3) growGrass(s, d);
      }
      for (let s = from; s <= to; s += 12) {
        earth.push(paint(ribbon(road, across.map(({ d }) => ({ d, y: 0.15 })), s, s + 0.4, 0.4, onBank), BUND_GREEN));
        for (let d = near; d < far; d += 0.3) growGrass(s + 0.2, d);
      }
    }
    const [row, gap, edge] = crop === "rice" ? [0.55, 0.46, 0.55] : [1.1, 0.75, 0.4];
    for (let d = near + edge; d < far - edge; d += row) {
      for (let s = from + 0.6; s < to - 0.4; s += gap) {
        if (crop === "maize") {
          plant(crop, s + (random() - 0.5) * 0.2, d + (random() - 0.5) * 0.2, 0.8 + random() * 0.35, WHITE);
          continue;
        }
        // Each paddy between two bunds was planted on its own day.
        const paddy = Math.floor((s - from) / 12) * 2 + (d > near + width / 2 ? 1 : 0);
        if ((s - from) % 12 < 0.5 || Math.abs(d - near - width / 2) < 0.45) continue;
        const isYoung = paddy % 4 === 1;
        const size = (isYoung ? 0.4 : 0.82) + random() * 0.16;
        plant(crop, s + (random() - 0.5) * 0.08, d + (random() - 0.5) * 0.08, size, RICE_GREENS[(paddy * 3) % RICE_GREENS.length]!);
      }
    }
  }
  const pond = new THREE.Mesh(mergeGeometries(water), paddyWater());
  pond.onBeforeRender = moveWind;
  return [
    new THREE.Mesh(mergeGeometries(earth), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })),
    pond, plantRice(plants.rice), plantMaize(plants.maize), bundGrass(edges, random),
  ];
}
