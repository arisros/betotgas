import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BARRIER_OFFSET, TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { rubbleTexture } from "./dam-crest";
import { createCrops, moveWind } from "./foliage";
import { riverLand, type RiverData, type RiverLand } from "./river-land";
import { bankAt, noise, ribbon, type Terrain } from "./terrain";

const DECK_EDGE = BARRIER_OFFSET + 0.8;
const DECK_DEPTH = 0.9;
const RAILING = BARRIER_OFFSET + 0.35;
const WATER_STEP = 5;

const CONCRETE = new THREE.Color(0x9b998f);
const METAL = new THREE.Color(0x8d9698);
const WHITE = new THREE.Color(0xd9dcd6);
const BLACK = new THREE.Color(0x222426);
const DOOR = new THREE.Color(0x2463a8);
const ROOF = new THREE.Color(0xa9522f);
const WALLS = [0xd8d2bf, 0xbfd0c4, 0xe0c9a0].map((hex) => new THREE.Color(hex));
const ROCKS = [0x8b877b, 0x6e6b62, 0xa29d90].map((hex) => new THREE.Color(hex));
const BUND = new THREE.Color(0x8b9444);
const PADDY = new THREE.Color(0x6f7a45);
const SOIL = new THREE.Color(0x6d5a3d);
const RICE = [0xb4d450, 0xcbd658, 0x9ccb4c].map((hex) => new THREE.Color(hex));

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

  buildBridge(road, land, group, painted, stand);
  buildChannel(land.data, terrain, group, painted, stand);
  buildHouses(road, land.data, stand, painted);
  group.add(createWaterStrip(land), createRocks(land, road, random), ...createFields(road, land.data, random));
  group.add(new THREE.Mesh(mergeGeometries(painted), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  return group;
}

type Stand = (size: [number, number, number], s: number, d: number, y: number, color: THREE.Color) => void;

/** A concrete deck with a low railing, black and white posts at its ends and stone walls down to the water. */
function buildBridge(road: Road, land: RiverLand, group: THREE.Group, painted: THREE.BufferGeometry[], stand: Stand): void {
  const { start, end } = land.data.river.bridge;
  const along = (from: [number, number], to: [number, number], color: THREE.Color) =>
    painted.push(paint(ribbon(road, [{ d: from[0], y: from[1] }, { d: to[0], y: to[1] }], start, end, 2), color));
  along([-DECK_EDGE, -DECK_DEPTH], [DECK_EDGE, -DECK_DEPTH], CONCRETE);
  for (const side of [-1, 1]) {
    along([side * TARMAC_HALF_WIDTH, -0.01], [side * DECK_EDGE, -0.01], CONCRETE);
    along([side * DECK_EDGE, -DECK_DEPTH], [side * DECK_EDGE, 0.12], CONCRETE);
    along([side * DECK_EDGE, 0.12], [side * RAILING, 0.24], CONCRETE);
    along([side * RAILING, 0.24], [side * (RAILING - 0.12), 0], CONCRETE);
    for (const y of [0.6, 0.95]) along([side * RAILING, y], [side * RAILING, y + 0.09], METAL);
    for (let s = start; s <= end; s += 2) stand([0.14, 0.95, 0.14], s, side * (RAILING + 0.02), 0.55, CONCRETE);
    for (const [from, direction] of [[start, -1], [end, 1]] as const) {
      for (let post = 1; post <= 3; post++) {
        const s = from + direction * post * 1.3;
        stand([0.16, 0.6, 0.16], s, side * RAILING, 0.3, WHITE);
        stand([0.17, 0.2, 0.17], s, side * RAILING, 0.7, BLACK);
      }
    }
  }

  const stone = new THREE.MeshLambertMaterial({ map: rubbleTexture(), side: THREE.DoubleSide });
  const middle = (start + end) / 2;
  for (const s of [middle - 13, middle + 13]) {
    const { x, y, z } = road.toWorld(s, 0);
    const bottom = land.levelAt(x, z) - BED_UNDER;
    const height = y - DECK_DEPTH - bottom;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(DECK_EDGE * 2, height, 2.4), stone);
    wall.position.set(x, bottom + height / 2, z);
    wall.rotation.y = -road.at(s).heading;
    group.add(wall);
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
  group.add(new THREE.Mesh(geometry, new THREE.MeshPhongMaterial({ color: 0x55695f, shininess: 80, side: THREE.DoubleSide })));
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
    for (const shift of [-2, 2]) stand([0.08, 0.9, 1], s + shift, d + towards * 2.51, y + 1.6, BLACK);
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
  const colors: number[] = [];
  const indices: number[] = [];
  const water = new THREE.Color(0x56685c);
  const foam = new THREE.Color(0xb9c4ba);
  const columns = 7;
  fine.forEach(({ x, y, z }, row) => {
    const before = fine[Math.max(row - 1, 0)]!;
    const after = fine[Math.min(row + 1, fine.length - 1)]!;
    const length = Math.hypot(after.x - before.x, after.z - before.z);
    for (let column = 0; column < columns; column++) {
      const across = (column / (columns - 1) - 0.5) * 2 * reach;
      positions.push(x - ((after.z - before.z) / length) * across, y, z + ((after.x - before.x) / length) * across);
      const white = Math.max(noise(row * 0.9, column * 2.3) - 0.62, 0) * 2;
      colors.push(...water.clone().lerp(foam, white).toArray());
      if (row + 1 < fine.length && column + 1 < columns) {
        const corner = row * columns + column;
        indices.push(corner, corner + 1, corner + columns, corner + 1, corner + columns + 1, corner + columns);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x667066, shininess: 70, side: THREE.DoubleSide });
  return new THREE.Mesh(geometry, material);
}

/** Boulders in the bed, thickest near the bridge where a rider looks down on them. */
function createRocks({ river, data }: RiverLand, road: Road, random: () => number): THREE.InstancedMesh {
  const bridge = road.toWorld((data.river.bridge.start + data.river.bridge.end) / 2, 0);
  const places: { x: number; y: number; z: number; size: number }[] = [];
  for (let at = 0; at + 1 < river.length; at++) {
    const [from, to] = [river[at]!, river[at + 1]!];
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const isNear = Math.hypot(from.x - bridge.x, from.z - bridge.z) < 90;
    for (let walked = 0; walked < length; walked += isNear ? 0.8 : 3.5) {
      const share = walked / length;
      const across = (random() - 0.5) * 2 * data.river.halfWidth;
      places.push({
        x: THREE.MathUtils.lerp(from.x, to.x, share) - ((to.z - from.z) / length) * across,
        y: THREE.MathUtils.lerp(from.y, to.y, share),
        z: THREE.MathUtils.lerp(from.z, to.z, share) + ((to.x - from.x) / length) * across,
        size: 0.3 + random() ** 3 * 1.6,
      });
    }
  }
  const rocks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), places.length,
  );
  const placement = new THREE.Object3D();
  places.forEach(({ x, y, z, size }, index) => {
    placement.position.set(x, y, z);
    placement.rotation.set(random() * 3, random() * 3, random() * 3);
    placement.scale.set(size, size * 0.55, size * (0.7 + random() * 0.6));
    placement.updateMatrix();
    rocks.setMatrixAt(index, placement.matrix);
    rocks.setColorAt(index, ROCKS[Math.floor(random() * ROCKS.length)]!);
  });
  return rocks;
}

/** Paddies with low earth edges, and maize in rows. */
function createFields(road: Road, { fields, channel }: RiverData, random: () => number): THREE.Object3D[] {
  const earth: THREE.BufferGeometry[] = [];
  const plants = { rice: [] as { matrix: THREE.Matrix4; color: THREE.Color }[], maize: [] as { matrix: THREE.Matrix4; color: THREE.Color }[] };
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
    const color = crop === "rice" ? PADDY : SOIL;
    earth.push(paint(ribbon(road, across, from, to, 2, { height: (s, d) => bankAt(road, s, d) + 0.04 }), color));
    if (crop === "rice") {
      const bund = (d: number, start: number, end: number) => earth.push(paint(
        ribbon(road, [{ d: d - 0.2, y: 0.14 }, { d: d + 0.2, y: 0.14 }], start, end, 2, { height: (s, at) => bankAt(road, s, at) }), BUND,
      ));
      for (const d of [near, near + width / 2, far]) bund(d, from, to);
      for (let s = from; s <= to; s += 12) {
        earth.push(paint(ribbon(road, across.map(({ d }) => ({ d, y: 0.14 })), s, s + 0.4, 0.4, { height: (at, d) => bankAt(road, at, d) }), BUND));
      }
    }
    const [row, gap, edge] = crop === "rice" ? [0.7, 0.6, 0.5] : [1.1, 0.75, 0.4];
    for (let d = near + edge; d < far - edge; d += row) {
      for (let s = from + 0.6; s < to - 0.4; s += gap) {
        const tint = crop === "rice" ? RICE[Math.floor(noise(s / 12, d / 8) * RICE.length) % RICE.length]! : WHITE;
        plant(crop, s + (random() - 0.5) * 0.2, d + (random() - 0.5) * 0.2, 0.8 + random() * 0.35, tint);
      }
    }
  }
  const crops = createCrops();
  const planted = (["rice", "maize"] as const).map((crop) => {
    const { geometry, material } = crops[crop];
    const mesh = new THREE.InstancedMesh(geometry, material, plants[crop].length);
    plants[crop].forEach(({ matrix, color }, index) => {
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, color);
    });
    mesh.onBeforeRender = moveWind;
    return mesh;
  });
  return [new THREE.Mesh(mergeGeometries(earth), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), ...planted];
}
