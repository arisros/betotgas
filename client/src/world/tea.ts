import * as THREE from "three";
import { FINISH_MARGIN, type Road } from "../sim/road/road";
import { createTeaPickers, type Standing } from "./tea-pickers";
import { createTeaShoots } from "./foliage";
import { createStretch, createWarmUpStandIn } from "./planting";
import { bankAt, lawnShareAt, type Terrain } from "./terrain";

const CHUNK_LENGTH = 70;
const HEDGE_LENGTH = 2.3;
const LEAF_TILE = 1.6;
const ROW_SPACING = 1.5;
const NEAREST_ROW = 6.9;
/** Rows nearer than this, and the metres from the camera where their shoots are gone. */
const SHOOT_ROWS = 14;
const SHOOTS_GONE_AT = 40;
/** The top of the clipped bush in `hedgeGeometry`. */
const HEDGE_TOP = 0.6;
/** Metres from the camera beyond which a hedge has a third of the triangles. */
const PLAIN_HEDGE_FROM = 20;
/** The side of a hedge, from one foot to the other. */
const ROUND_BUSH = [[-0.6, -0.7], [-0.62, 0.3], [-0.34, 0.6], [0.34, 0.6], [0.62, 0.3], [0.6, -0.7]] as const;
const PLAIN_BUSH = [[-0.6, -0.7], [-0.52, 0.56], [0.52, 0.56], [0.6, -0.7]] as const;
/** Beyond this the painted hills take over. */
const FARTHEST_ROW = 30;
const PATH_SPACING = 34;
const PATH_WIDTH = 1.6;
const PAD_CLEARANCE = 7;
const BANK_REACH = 24;
/** Pickers share a mesh for this many metres of road. */
const PICKER_STRETCH = 280;
const PICKER_SHARE = 0.4;
const PICKER_DISTANCES = [8, 20] as const;

const LEAF_GREENS = [0x6f8c41, 0x7e974a, 0x63803d, 0x8b9f51].map((hex) => new THREE.Color(hex));

function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** Young leaves on top of older dark ones. */
function hedgeTexture(random: () => number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#23261f";
  context.fillRect(0, 0, 256, 256);
  for (let leaf = 0; leaf < 2400; leaf++) {
    const shade = 42 + (leaf / 2400) ** 1.5 * 165 + random() * 48;
    // The newest leaves on top are the yellowest.
    context.fillStyle = `rgb(${shade} ${shade} ${shade * (0.95 - (leaf / 2400) * 0.3)})`;
    context.beginPath();
    context.ellipse(random() * 256, random() * 256, 4 + random() * 5, 1.8 + random() * 1.6, random() * Math.PI, 0, Math.PI * 2);
    context.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** One clipped bush. It runs along x and reaches below the ground, so it also fits a steep slope. */
function hedgeGeometry(outline: readonly (readonly [z: number, y: number])[], hasEnds: boolean): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const add = (x: number, y: number, z: number, u: number, v: number) => {
    const light = y < 0 ? 0.16 : y < 0.5 ? 0.72 : 1.2;
    positions.push(x, y, z);
    uvs.push(u / LEAF_TILE, v / LEAF_TILE);
    colors.push(light, light, light);
  };
  for (const x of [-HEDGE_LENGTH / 2, HEDGE_LENGTH / 2]) {
    let around = 0;
    outline.forEach(([z, y], index) => {
      const previous = outline[index - 1];
      if (previous) around += Math.hypot(z - previous[0], y - previous[1]);
      add(x, y, z, x, around);
    });
  }
  for (let corner = 0; corner + 1 < outline.length; corner++) {
    const across = corner + outline.length;
    indices.push(corner, corner + 1, across, corner + 1, across + 1, across);
  }
  for (const end of hasEnds ? [-1, 1] : []) {
    const first = positions.length / 3;
    for (const [z, y] of outline) add((end * HEDGE_LENGTH) / 2 + (y < 0 ? end * 0.16 : 0), y, z, z, y);
    for (let index = 1; index + 1 < outline.length; index++) {
      indices.push(first, ...(end > 0 ? [first + index, first + index + 1] : [first + index + 1, first + index]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Small groups on the footpaths between the hedges. */
function pickersOf(road: Road, terrain: Terrain): Standing[][] {
  const random = seededRandom(53);
  const groups: Standing[][] = [];
  for (let path = PATH_SPACING / 2; path < road.length; path += PATH_SPACING) {
    const group = (groups[Math.floor(path / PICKER_STRETCH)] ??= []);
    for (const side of [-1, 1]) {
      if (random() > PICKER_SHARE) continue;
      const count = 1 + Math.floor(random() * 3);
      const [nearest, farthest] = PICKER_DISTANCES;
      const first = nearest + random() * (farthest - nearest);
      for (let picker = 0; picker < count; picker++) {
        const distance = first + picker * 1.9;
        const at = path - distance * 0.4 + (random() - 0.5) * 0.5;
        const turn = random() * Math.PI * 2;
        const stretch = 1 - side * distance * road.at(at).curvature;
        const isOnStop = road.pads.some((pad) => pad.side === side && Math.abs(pad.s - at) < PAD_CLEARANCE);
        if (stretch < 0.25 || isOnStop || road.teaShareAt(at) < 0.9) continue;
        const { x, y, z } = road.toWorld(at, side * distance);
        if (terrain.distanceToRoad(x, z) < distance - 2 || lawnShareAt(road, at, side * distance) > 0.25) continue;
        group.push({ x, y: Math.max(y + bankAt(road, at, side * distance), terrain.heightAt(x, z)), z, turn });
      }
    }
  }
  return groups;
}

interface Hedge {
  matrix: THREE.Matrix4;
  color: THREE.Color;
  /** Metres from the middle of the road. */
  distance: number;
}

/** Rows of tea that follow the road over the slopes, with footpaths for the pickers. */
export function plantTea(road: Road, terrain: Terrain): { tea: THREE.Group; shoots: THREE.Group } {
  const tea = new THREE.Group();
  const shoots = new THREE.Group();
  if (!road.route.tea?.length) return { tea, shoots };
  const shoot = createTeaShoots(HEDGE_LENGTH, HEDGE_TOP, SHOOTS_GONE_AT);
  const random = seededRandom(19);
  const geometry = hedgeGeometry(ROUND_BUSH, true);
  const plain = { geometry: hedgeGeometry(PLAIN_BUSH, false), from: PLAIN_HEDGE_FROM };
  const material = new THREE.MeshLambertMaterial({ map: hedgeTexture(random), vertexColors: true });
  const stops = road.pads;
  const placement = new THREE.Object3D();
  const color = new THREE.Color();

  const plantRow = (start: number, side: number, distance: number, chunk: Hedge[]) => {
    for (let s = start; s < Math.min(start + CHUNK_LENGTH, road.length); ) {
      const { curvature, heading } = road.at(s);
      const stretch = 1 - side * distance * curvature;
      const step = HEDGE_LENGTH / Math.max(stretch, 0.25);
      const at = s + step / 2;
      s += step;
      if (stretch < 0.25 || random() > road.teaShareAt(at)) continue;
      const toPath = Math.abs((((at + distance * 0.4) % PATH_SPACING) + PATH_SPACING) % PATH_SPACING - PATH_SPACING / 2);
      if (toPath < PATH_WIDTH / 2 + HEDGE_LENGTH / 2) continue;
      if (Math.min(Math.abs(at - 28), Math.abs(at - road.length + FINISH_MARGIN)) < 2 && distance < 8) continue;
      if (distance < 15 && stops.some((stop) => stop.side === side && Math.abs(stop.s - at) < PAD_CLEARANCE)) continue;
      const { x, y, z } = road.toWorld(at, side * distance);
      if (distance > 14 && terrain.distanceToRoad(x, z) < distance - 2) continue;
      if (lawnShareAt(road, at, side * distance) > 0.25) continue;
      const bank = distance < BANK_REACH ? y + bankAt(road, at, side * distance) : -Infinity;
      placement.position.set(x, Math.max(bank, terrain.heightAt(x, z)), z);
      placement.rotation.set(0, Math.PI / 2 - heading + (random() - 0.5) * 0.08, 0);
      placement.scale.set(1.04, 0.85 + random() * 0.3, 0.95 + random() * 0.2);
      placement.updateMatrix();
      color.copy(LEAF_GREENS[Math.floor(random() * LEAF_GREENS.length)]!).multiplyScalar(1.5 + random() * 0.3);
      chunk.push({ matrix: placement.matrix.clone(), color: color.clone(), distance });
    }
  };

  for (let start = 0; start < road.length; start += CHUNK_LENGTH) {
    for (const side of [-1, 1]) {
      const hedges: Hedge[] = [];
      for (let distance = NEAREST_ROW; distance < FARTHEST_ROW; distance += ROW_SPACING) plantRow(start, side, distance, hedges);
      if (hedges.length === 0) continue;
      const { x, y, z } = road.at(Math.min(start + CHUNK_LENGTH / 2, road.length));
      const middle = new THREE.Vector3(x, y, z);
      const aroundMiddle = (rows: Hedge[]) =>
        rows.map(({ matrix }) => matrix.clone().setPosition(new THREE.Vector3().setFromMatrixPosition(matrix).sub(middle)));
      const colorsOf = (rows: Hedge[]) => rows.map((hedge) => hedge.color);
      tea.add(createStretch({ geometry, material, far: plain }, middle, aroundMiddle(hedges), colorsOf(hedges)));

      const near = hedges.filter(({ distance }) => distance < SHOOT_ROWS);
      if (near.length > 0) shoots.add(createStretch(shoot, middle, aroundMiddle(near), colorsOf(near)));
    }
  }
  tea.add(...createTeaPickers(pickersOf(road, terrain)));
  tea.add(createWarmUpStandIn({ geometry, material }));
  shoots.add(createWarmUpStandIn(shoot));
  return { tea, shoots };
}
