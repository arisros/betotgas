import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  BARRIER_OFFSET, CENTER_LINE, EDGE_LINE_OFFSET, LINE_WIDTH, RAIL_POST_SPACING, TARMAC_HALF_WIDTH, type Road,
} from "../sim/road/road";
import { landslidesOf } from "../content/routes/hazards/landslides";
import { LEVEL_DEPTH, SHOP_FRONT } from "../sim/road/roadside";
import { PUDDLE_TILE, drawData, switchRoughness, switchWetMaps, tileNoise } from "../content/surfaces";
import { hillMaterial } from "./hill-surface";
import { landMaterial } from "./land-surface";
import type { Stretch } from "../sim/road/route";
import { buildingLand } from "./building-land";
import { clearOfFork, clearOfRoad, forkView, type Clearance } from "./fork-view";
import { reflected, reflectOnRoad } from "./reflections";
import { riverLand } from "./river-land";
import { junctionsOf, townOf } from "./town-stretch";
import { waterLand } from "./water-land";

const GRID_SPACING = 9;
const TERRAIN_MARGIN = 170;
/** Land farther from the road than this is past the draw distance, so it gets no triangles. */
const DRAWN_REACH = 420;
const NOT_DRAWN = { height: 0, distance: Infinity, tea: 0, lawn: 0, built: 0 };
const ROAD_SAMPLE_SPACING = 5;
const RAIL_OFFSET = BARRIER_OFFSET + 0.35;
const RAIL_BOTTOM = 0.38;
const RAIL_TOP = 0.72;

const GRASS = new THREE.Color(0x4f5a2c);
const FOREST = new THREE.Color(0x36452a);
const TEA = new THREE.Color(0x66753a);
const TEA_ROWS = new THREE.Color(0x7c9348);
const LAWN = new THREE.Color(0x5d7a30);
/** The yards and alleys between the houses of a town. */
const YARD = new THREE.Color(0x77705e);
/** Metres from the road where a town starts to give way to the hills, and how far the land lies below its streets. */
const TOWN_REACH = [110, 240] as const;
const TOWN_DEPTH = 0.7;
/** Keeps the coarse hills under the lawn that is drawn beside the road. */
const LAWN_DEPTH = 0.25;

const PAD_HALF_LENGTH = 7;
const PAD_BLEND_LENGTH = 9;
/** Metres across which the land behind a pad goes back to its own slope. */
const PAD_SLOPE = 5;

export interface RoadsidePad {
  s: number;
  side: -1 | 1;
  depth?: number;
}

/** Height above the road for each distance from its centre. */
const CLIFF: readonly (readonly [number, number])[] = [[5.8, -0.1], [7.5, 0.7], [10, 3.2], [14, 6], [19, 7.5], [25, 4.5]];
const VALLEY: readonly (readonly [number, number])[] = [[5.8, -0.1], [8, -0.9], [12, -4], [20, -9.5]];
/** A cliff that stands over the rail. Its corners are at `BANK_OFFSETS`, so the face needs no more triangles. */
const CLOSE_CLIFF: typeof CLIFF = [[5.8, -0.1], [6.6, 0.15], [7.5, 3.4], [8.7, 5], [10, 5.4], [12, 7.8], [14, 8.4], [19, 9.4], [25, 6]];
/** Metres over which a close cliff rises from the usual bank and sinks back into it. */
const CLOSE_BLEND = 14;
const PAD_HEIGHT = -0.12;
/** Where the land is level with the road, the hills wait this far before they rise. */
const FLAT_RISE = [30, 90] as const;
/** Around a circuit, where the stands need level ground. */
const CIRCUIT_RISE = [110, 230] as const;
/** Metres that lift the coarse land up to just under level ground. */
const FLAT_LIFT = 1.6;
/** Metres from the centre line to where the drawn banks end. */
const BANK_REACH = 25;

const CLIFF_ROUGHNESS = 1.1;

const smoothstep = THREE.MathUtils.smoothstep;

function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function latticeValue(x: number, y: number): number {
  let hash = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth noise from 0 to 1 with one bump per unit. It tiles after `period` units. */
export function noise(x: number, y: number, period = 65536): number {
  const column = Math.floor(x);
  const row = Math.floor(y);
  const x1 = x - column;
  const y1 = y - row;
  const across = x1 * x1 * (3 - 2 * x1);
  const along = y1 * y1 * (3 - 2 * y1);
  const left = ((column % period) + period) % period;
  const top = ((row % period) + period) % period;
  const right = left + 1 === period ? 0 : left + 1;
  const bottom = top + 1 === period ? 0 : top + 1;
  const upper = latticeValue(left, top) * (1 - across) + latticeValue(right, top) * across;
  const lower = latticeValue(left, bottom) * (1 - across) + latticeValue(right, bottom) * across;
  return upper * (1 - along) + lower * along;
}

export interface Terrain {
  mesh: THREE.Mesh;
  heightAt(x: number, z: number): number;
  /** The highest of the land, the road and the banks beside it. */
  groundAt(x: number, z: number): number;
  distanceToRoad(x: number, z: number): number;
}

function padShare(pads: readonly RoadsidePad[], s: number, side: number, distance: number): number {
  let share = 0;
  for (const pad of pads) {
    if (pad.side !== side) continue;
    const along = Math.abs(s - pad.s);
    if (along >= PAD_HALF_LENGTH + PAD_BLEND_LENGTH) continue;
    const { depth = LEVEL_DEPTH } = pad;
    const across = 1 - smoothstep(distance, depth, depth + PAD_SLOPE);
    share = Math.max(share, across * (1 - smoothstep(along, PAD_HALF_LENGTH, PAD_HALF_LENGTH + PAD_BLEND_LENGTH)));
  }
  return share;
}

function profileHeight(profile: typeof CLIFF, distance: number): number {
  for (let index = 1; index < profile.length; index++) {
    const [from, fromHeight] = profile[index - 1]!;
    const [to, toHeight] = profile[index]!;
    if (distance > to) continue;
    return THREE.MathUtils.lerp(fromHeight, toHeight, Math.max((distance - from) / (to - from), 0));
  }
  return profile.at(-1)![1];
}

/** The slope beside the road, flattened where a pad carries a building. */
export function bankHeight(
  pads: readonly RoadsidePad[], s: number, d: number, cliffShare = d < 0 ? 0 : 1, flatShare = 0,
): number {
  const side = Math.sign(d) || 1;
  const distance = Math.abs(d);
  const roughShare = smoothstep(distance, 6, 9) * (1 - smoothstep(distance, 19, 25));
  const roughness = (noise(s / 9, distance / 6) - 0.5) * CLIFF_ROUGHNESS * roughShare;
  const slope = THREE.MathUtils.lerp(profileHeight(VALLEY, distance), profileHeight(CLIFF, distance) + roughness, cliffShare);
  const height = THREE.MathUtils.lerp(slope, PAD_HEIGHT, flatShare);
  return THREE.MathUtils.lerp(height, PAD_HEIGHT, padShare(pads, s, side, distance));
}

/** Metres of the ground above the road beside it, with the pads and the land of large buildings. */
export function bankAt(road: Road, s: number, d: number): number {
  const usual = bankHeight(road.pads, s, d, road.cliffShareAt(s, d), road.flatShareAt(s, d));
  const close = closeCliffShare(road, s, d);
  const bank = close === 0 ? usual : THREE.MathUtils.lerp(usual, closeCliffHeight(s, Math.abs(d)), close);
  const river = riverLand(road);
  if (!road.route.buildings && !river) return bank;
  const { x, y, z } = road.toWorld(s, d);
  const garden = road.route.buildings ? THREE.MathUtils.lerp(bank, gardenHeight(Math.abs(d)), gardenShareAt(road, s, d) * (1 - restShare(road, s, d))) : bank;
  const level = road.route.buildings
    ? THREE.MathUtils.lerp(buildingLand(road).level(x, z, y + garden), y + garden, lotShare(road, s, d))
    : y + garden;
  // The open valley of the river stops at the fence of a view.
  return (river ? THREE.MathUtils.lerp(river.shape(x, z, level), level, restShare(road, s, d)) : level) - y;
}

/** From 0 to 1 where a close cliff stands, so the land rises and sinks without a step. */
export function closeCliffShare(road: Road, s: number, d: number): number {
  let share = 0;
  for (const { start, end, side } of landslidesOf(road.route.id)) {
    if (side * d > 0) share = Math.max(share, 1 - smoothstep(Math.max(start - s, s - end), 0, CLOSE_BLEND));
  }
  return share;
}

function closeCliffHeight(s: number, distance: number): number {
  const rough = (noise(s / 5, distance / 3) - 0.5) * 1.8 * smoothstep(distance, 6.6, 8);
  return profileHeight(CLOSE_CLIFF, distance) + rough;
}

/** From 0 to 1 on a lot, which keeps to the road on a slope while the land under a building lies level. */
function lotShare(road: Road, s: number, d: number, isForShops = true): number {
  let share = 0;
  for (const { kind, start, end, side, depth } of road.lots) {
    if (side * d < 0 || s < start - 10 || s > end + 10 || (kind === "shop" && !isForShops)) continue;
    const level = kind === "shop" ? SHOP_FRONT : depth;
    const across = 1 - smoothstep(Math.abs(d), level, level + 3);
    share = Math.max(share, across * (1 - smoothstep(Math.max(start - s, s - end), 4, 10)));
  }
  return share;
}

const restShare = (road: Road, s: number, d: number) => lotShare(road, s, d, false);

const gardenHeight = (distance: number) => 0.1 * Math.max(distance - 5.8, 0) - 0.1;

/** A garden replaces cliffs only, so a valley across the road stays. */
function gardenShareAt(road: Road, s: number, d: number): number {
  const { x, z } = road.toWorld(s, d);
  return buildingLand(road).gardenAt(x, z) * road.cliffShareAt(s, d);
}

/** From 0 to 1 where short grass grows around a large building. */
export function lawnShareAt(road: Road, s: number, d: number): number {
  if (!road.route.buildings) return 0;
  // Nothing grows between the road and a shop, or nobody would see it.
  const isFrontage = road.route.buildings.some((building) =>
    building.plot && building.d * d > 0 && Math.abs(d) < Math.abs(building.d) && Math.abs(building.s - s) < building.radius);
  if (isFrontage) return 1;
  const { x, z } = road.toWorld(s, d);
  return Math.max(buildingLand(road).shareAt(x, z), gardenShareAt(road, s, d));
}

function hills(x: number, z: number): number {
  return (
    16 * Math.sin(x / 71 + 1.3) * Math.cos(z / 83) +
    7 * Math.sin(x / 29 - z / 37) +
    2 * Math.sin(x / 11 + 2) * Math.sin(z / 13)
  );
}

const PACKED_NUMBERS = 9;
const SAMPLES_IN_STRETCH = 12;
/** A stretch counts as one point when it is this many times, or this many metres, farther away than the nearest road. */
const FAR_STRETCH = 4;
const FAR_METRES = 300;

interface SampleStretch {
  /** The average of its samples. */
  middle: Float64Array;
  radius: number;
  from: number;
  to: number;
}

/** Groups the road samples, so land far from most of the road does not read them one by one. */
function stretchesOf(packed: Float64Array): SampleStretch[] {
  const stretches: SampleStretch[] = [];
  const size = SAMPLES_IN_STRETCH * PACKED_NUMBERS;
  for (let from = 0; from < packed.length; from += size) {
    const to = Math.min(from + size, packed.length);
    const middle = new Float64Array(PACKED_NUMBERS);
    for (let at = from; at < to; at++) middle[(at - from) % PACKED_NUMBERS]! += (packed[at]! * PACKED_NUMBERS) / (to - from);
    let radius = 0;
    for (let at = from; at < to; at += PACKED_NUMBERS) {
      radius = Math.max(radius, Math.hypot(packed[at]! - middle[0]!, packed[at + 2]! - middle[2]!));
    }
    stretches.push({ middle, radius, from, to });
  }
  return stretches;
}

export function createTerrain(road: Road): Terrain {
  const samplesOf = (way: Road) =>
    Array.from({ length: Math.floor((way.end - way.start) / ROAD_SAMPLE_SPACING) + 1 }, (_, index) => {
      const s = way.start + index * ROAD_SAMPLE_SPACING;
      return {
        ...way.at(s), way, s, leftCliff: way.cliffShareAt(s, -1), rightCliff: way.cliffShareAt(s, 1), tea: way.teaShareAt(s),
        leftFlat: way.flatShareAt(s, -1), rightFlat: way.flatShareAt(s, 1),
      };
    });
  const ofRoad = samplesOf(road);
  const branch = forkView(road);
  const samples = branch ? [...ofRoad, ...samplesOf(branch)] : ofRoad;

  // Every point of the land reads every sample, so they lie side by side as plain numbers.
  const packed = Float64Array.from(samples.flatMap(({ x, y, z, heading, leftCliff, rightCliff, leftFlat, rightFlat }) =>
    [x, y, z, Math.cos(heading), Math.sin(heading), leftCliff, rightCliff - leftCliff, leftFlat, rightFlat - leftFlat]));
  // The two ways are grouped apart, since the end of one is nowhere near the start of the other.
  const ofRoadNumbers = ofRoad.length * PACKED_NUMBERS;
  const stretches = [
    ...stretchesOf(packed.subarray(0, ofRoadNumbers)),
    ...stretchesOf(packed.subarray(ofRoadNumbers)).map((s) => ({ ...s, from: s.from + ofRoadNumbers, to: s.to + ofRoadNumbers })),
  ];
  const land = buildingLand(road);
  const lake = waterLand(road);
  const river = riverLand(road);
  const town = townOf(road);
  const townShare = ({ way, s }: (typeof samples)[number]) =>
    town && way === road ? smoothstep(s, town.start - 60, town.start + 60) : 0;
  const [flatTo, risenAt] = road.route.circuit ? CIRCUIT_RISE : FLAT_RISE;
  const surfaceAt = (x: number, z: number) => {
    let nearest = Infinity;
    let nearestSample = 0;
    let weightSum = 0;
    let heightSum = 0;
    let cliffSum = 0;
    let flatSum = 0;
    let reach = Infinity;
    for (const { middle, radius } of stretches) {
      reach = Math.min(reach, Math.sqrt((x - middle[0]!) ** 2 + (z - middle[2]!) ** 2) + radius);
    }
    reach = Math.min(reach * FAR_STRETCH, reach + FAR_METRES);
    for (const { middle, radius, from, to } of stretches) {
      const isFar = (x - middle[0]!) ** 2 + (z - middle[2]!) ** 2 > (reach + radius) ** 2;
      const numbers = isFar ? middle : packed;
      const count = isFar ? (to - from) / PACKED_NUMBERS : 1;
      const end = isFar ? PACKED_NUMBERS : to;
      for (let at = isFar ? 0 : from; at < end; at += PACKED_NUMBERS) {
        const right = x - numbers[at]!;
        const forward = z - numbers[at + 2]!;
        const squared = right * right + forward * forward;
        if (!isFar && squared < nearest) {
          nearest = squared;
          nearestSample = at / PACKED_NUMBERS;
        }
        const softened = squared + 4;
        const weight = count / (softened * softened);
        weightSum += weight;
        heightSum += weight * numbers[at + 1]!;
        const d = right * numbers[at + 3]! + forward * numbers[at + 4]!;
        const rightShare = d >= 6 ? 1 : d <= -6 ? 0 : (d / 6 + 1) / 2;
        cliffSum += weight * (numbers[at + 5]! + numbers[at + 6]! * rightShare);
        flatSum += weight * (numbers[at + 7]! + numbers[at + 8]! * rightShare);
      }
    }
    const { tea } = samples[nearestSample]!;
    const built = townShare(samples[nearestSample]!) * (1 - smoothstep(Math.sqrt(nearest), ...TOWN_REACH));
    const distance = Math.sqrt(nearest);
    const wild = road.route.circuit ? smoothstep(distance, flatTo, risenAt) : smoothstep(distance, 20, 95);
    const garden = land.gardenAt(x, z);
    const flat = flatSum / weightSum;
    const rise = THREE.MathUtils.lerp(smoothstep(distance, 10, 32), smoothstep(distance, flatTo, risenAt), flat);
    const slope = THREE.MathUtils.lerp(
      -13 * smoothstep(distance, 9, 34) + wild * (hills(x, z) * 0.5 - 6),
      THREE.MathUtils.lerp(11 * rise + FLAT_LIFT * flat + wild * (hills(x, z) + 16), gardenHeight(distance), garden),
      cliffSum / weightSum,
    );
    const lawn = Math.max(land.shareAt(x, z), (garden * cliffSum) / weightSum);
    // A town lies level with its streets, well past the last house.
    const rolling = land.level(x, z, heightSum / weightSum - 2 + slope) - lawn * LAWN_DEPTH;
    const ground = THREE.MathUtils.lerp(rolling, heightSum / weightSum - TOWN_DEPTH, built);
    const shored = lake ? lake.shape(x, z, ground, samples[nearestSample]!.y) : ground;
    const height = river ? river.shape(x, z, shored) : shored;
    return { distance, tea: tea * (1 - lawn), lawn, height, built };
  };

  const distanceToRoad = (x: number, z: number) => {
    let nearest = Infinity;
    for (const { middle, radius, from, to } of stretches) {
      if ((x - middle[0]!) ** 2 + (z - middle[2]!) ** 2 > (nearest + radius) ** 2) continue;
      for (let at = from; at < to; at += PACKED_NUMBERS) {
        nearest = Math.min(nearest, Math.sqrt((x - packed[at]!) ** 2 + (z - packed[at + 2]!) ** 2));
      }
    }
    return nearest;
  };

  /** Where a point lies beside a sample, or null when it is beside another one or too far away. */
  const besideSample = (sample: (typeof samples)[number], x: number, z: number, farthest: number, halfLength = ROAD_SAMPLE_SPACING / 2) => {
    const right = x - sample.x;
    const forward = z - sample.z;
    if (right ** 2 + forward ** 2 > (farthest + ROAD_SAMPLE_SPACING) ** 2) return null;
    const d = right * Math.cos(sample.heading) + forward * Math.sin(sample.heading);
    const along = right * Math.sin(sample.heading) - forward * Math.cos(sample.heading);
    // Beside a bend the samples fan out, so each one covers more ground on the outside.
    const reach = halfLength * (1 + Math.abs(d * sample.curvature)) + 0.5;
    return Math.abs(d) > farthest || Math.abs(along) > reach ? null : { d, along };
  };

  const dam = road.route.water?.dam;
  const damSamples = samples.flatMap((sample) => {
    const { s, way } = sample;
    return lake && dam && way === road && s >= dam.start && s <= dam.end ?[{ sample, top: lake.damFace(s, 0), toe: lake.damFace(s, 1) }] : [];
  });
  /** The higher of the two samples around a point, so it is never below the face that is drawn between them. */
  const damHeightAt = (x: number, z: number) => {
    let height = -Infinity;
    for (const { sample, top, toe } of damSamples) {
      const across = (besideSample(sample, x, z, toe.d, ROAD_SAMPLE_SPACING)?.d ?? 0) * dam!.side;
      if (across < top.d) continue;
      height = Math.max(height, sample.y + THREE.MathUtils.mapLinear(across, top.d, toe.d, top.y, toe.y));
    }
    return height;
  };

  const clearances = new Map<Road, Clearance>([[road, clearOfFork(road)]]);
  if (branch) clearances.set(branch, clearOfRoad(road));

  const groundAt = (x: number, z: number) => {
    const waterHeight = lake && lake.outside(x, z) <= 0 ? lake.level : -Infinity;
    const riverHeight = river && river.outside(x, z) <= 0 ? river.levelAt(x, z) : -Infinity;
    let height = Math.max(surfaceAt(x, z).height, hillAt(x, z), waterHeight, riverHeight, damHeightAt(x, z));
    const readSample = (sample: (typeof samples)[number]) => {
      const beside = besideSample(sample, x, z, BANK_REACH);
      if (!beside) return;
      const { d, along } = beside;
      const s = sample.s + along;
      const bank = bankAt(sample.way, s, d);
      const { y } = sample.way.at(s);
      height = Math.max(height, Math.abs(d) < BARRIER_OFFSET ? y : Math.min(y + bank, clearances.get(sample.way)!.ceiling(x, z)));
    };
    for (const { middle, radius, from, to } of stretches) {
      if (Math.hypot(x - middle[0]!, z - middle[2]!) > radius + BANK_REACH + ROAD_SAMPLE_SPACING) continue;
      for (let index = from / PACKED_NUMBERS; index < to / PACKED_NUMBERS; index++) readSample(samples[index]!);
    }
    return height;
  };

  const xs = samples.map(({ x }) => x);
  const zs = samples.map(({ z }) => z);
  const left = Math.min(...xs) - TERRAIN_MARGIN;
  const back = Math.min(...zs) - TERRAIN_MARGIN;
  const columns = Math.ceil((Math.max(...xs) + TERRAIN_MARGIN - left) / GRID_SPACING) + 1;
  const rows = Math.ceil((Math.max(...zs) + TERRAIN_MARGIN - back) / GRID_SPACING) + 1;

  const positions: number[] = [];
  const colors: number[] = [];
  const teaShares: number[] = [];
  const wildShares: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();
  const isFar: boolean[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = left + column * GRID_SPACING;
      const z = back + row * GRID_SPACING;
      const toRoad = distanceToRoad(x, z);
      isFar.push(toRoad > DRAWN_REACH);
      const { height, distance, tea, lawn, built } = toRoad > DRAWN_REACH + 2 * GRID_SPACING ? NOT_DRAWN : surfaceAt(x, z);
      positions.push(x, height, z);
      teaShares.push(tea);
      wildShares.push(smoothstep(distance, 22, 80) * (1 - 0.95 * tea) * (1 - lawn) * (1 - built));
      const patch = 0.5 + 0.5 * Math.sin(x / 38) * Math.sin(z / 44);
      color.copy(GRASS).lerp(TEA, patch * 0.8).lerp(FOREST, smoothstep(distance, 45, 120)).lerp(TEA_ROWS, tea).lerp(LAWN, lawn).lerp(YARD, built * 0.6);
      colors.push(color.r, color.g, color.b);
    }
  }
  for (let row = 0; row + 1 < rows; row++) {
    for (let column = 0; column + 1 < columns; column++) {
      const corner = row * columns + column;
      if ([corner, corner + 1, corner + columns, corner + columns + 1].every((at) => isFar[at])) continue;
      indices.push(corner, corner + columns, corner + 1, corner + 1, corner + columns, corner + columns + 1);
    }
  }

  /** The height of the drawn triangles, which cut across steep edges. */
  const hillAt = (x: number, z: number) => {
    const across = (x - left) / GRID_SPACING;
    const along = (z - back) / GRID_SPACING;
    const [column, row] = [Math.floor(across), Math.floor(along)];
    const corner = row * columns + column;
    const isOnGrid = column >= 0 && row >= 0 && column + 1 < columns && row + 1 < rows;
    if (!isOnGrid || [corner, corner + 1, corner + columns, corner + columns + 1].some((at) => isFar[at])) return -Infinity;
    const [u, v] = [across - column, along - row];
    const y = (at: number) => positions[at * 3 + 1]!;
    if (u + v <= 1) return y(corner) * (1 - u - v) + y(corner + 1) * u + y(corner + columns) * v;
    return y(corner + columns + 1) * (u + v - 1) + y(corner + 1) * (1 - v) + y(corner + columns) * (1 - u);
  };

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.setAttribute("teaShare", new THREE.Float32BufferAttribute(teaShares, 1));
  geometry.setAttribute("wild", new THREE.Float32BufferAttribute(wildShares, 1));
  return {
    mesh: reflected(new THREE.Mesh(geometry, hillMaterial())),
    heightAt: (x, z) => surfaceAt(x, z).height,
    groundAt,
    distanceToRoad,
  };
}

interface RibbonPoint {
  d: number;
  y: number;
}

interface RibbonOptions {
  height?: (s: number, d: number) => number;
  /** Red, green, blue and, for a see-through material, alpha. */
  color?: (s: number, d: number) => number[];
  /** Metres across and along by default, so a texture sets its own size with `repeat`. */
  uv?: (s: number, across: number) => [number, number];
}

export function ribbon(
  road: Road, points: RibbonPoint[], from: number, to: number, spacing: number,
  { height = () => 0, color, uv = (s, across) => [across, s] }: RibbonOptions = {},
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const steps = Math.ceil((to - from) / spacing);
  const width = points.length;
  for (let step = 0; step <= steps; step++) {
    const s = Math.min(from + step * spacing, to);
    let across = 0;
    let previous: RibbonPoint | undefined;
    points.forEach(({ d, y }, index) => {
      const world = road.toWorld(s, d);
      const point = { d, y: y + height(s, d) };
      if (previous) across += Math.hypot(point.d - previous.d, point.y - previous.y);
      previous = point;
      positions.push(world.x, world.y + point.y, world.z);
      uvs.push(...uv(s, across));
      if (color) colors.push(...color(s, d));
      if (step < steps && index + 1 < width) {
        const corner = step * width + index;
        indices.push(corner, corner + 1, corner + width, corner + 1, corner + width + 1, corner + width);
      }
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (color) geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, (colors.length * 3) / positions.length));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

type Paint = (context: CanvasRenderingContext2D, random: () => number) => void;

export function paintTexture(width: number, height: number, metres: readonly [number, number], paint: Paint): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext("2d", { willReadFrequently: true })!, seededRandom(width + height));
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / metres[0], 1 / metres[1]);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Sets every pixel from a function of its place, where both sides run from 0 to 1. */
export function fillPixels(context: CanvasRenderingContext2D, pixel: (u: number, v: number) => readonly number[]): void {
  const { width, height } = context.canvas;
  const image = context.createImageData(width, height);
  for (let index = 0; index < width * height; index++) {
    const color = pixel((index % width) / width, Math.floor(index / width) / height);
    image.data[index * 4] = color[0]!;
    image.data[index * 4 + 1] = color[1]!;
    image.data[index * 4 + 2] = color[2]!;
    image.data[index * 4 + 3] = color[3] ?? 255;
  }
  context.putImageData(image, 0, 0);
}

const GROUND_TILE = 4;

function groundTexture(): THREE.CanvasTexture {
  return paintTexture(512, 512, [GROUND_TILE, GROUND_TILE], (context, random) => {
    fillPixels(context, (u, v) => {
      const light = 0.75 + 0.5 * noise(u * 24, v * 24, 24);
      return [78 * light, 74 * light, 45 * light];
    });
    for (let blade = 0; blade < 15000; blade++) {
      context.fillStyle = `hsl(${45 + random() * 45} ${25 + random() * 20}% ${14 + random() * 24}% / 0.7)`;
      context.fillRect(random() * 512, random() * 512, 2, 2 + random() * 9);
    }
  });
}

/** Red-brown mountain soil with layers of harder rock. */
function cliffTexture(): THREE.CanvasTexture {
  return paintTexture(512, 512, [GROUND_TILE, GROUND_TILE], (context) => {
    fillPixels(context, (u, v) => {
      const bend = noise(u * 4, v * 4, 4);
      const layer = noise(u * 16 + bend * 3, v * 4, 16);
      const lump = noise(u * 16, v * 16, 16);
      const grit = noise(u * 128, v * 128, 128);
      const crack = smoothstep(Math.abs(noise(u * 8 + 3, v * 8, 8) - 0.5), 0, 0.035);
      const light = (0.45 + 0.4 * layer + 0.3 * lump + 0.3 * grit) * (0.62 + 0.38 * crack);
      const rock = smoothstep(layer, 0.45, 0.7);
      return [
        THREE.MathUtils.lerp(132, 128, rock) * light,
        THREE.MathUtils.lerp(102, 118, rock) * light,
        THREE.MathUtils.lerp(74, 102, rock) * light,
      ];
    });
  });
}

const ASPHALT_PIXELS = 512;
const ASPHALT_TILE = 2;

/** Stones in bitumen, small and even enough that the tile cannot be seen. */
function asphaltTexture(): THREE.CanvasTexture {
  return paintTexture(ASPHALT_PIXELS, ASPHALT_PIXELS, [ASPHALT_TILE, ASPHALT_TILE], (context, random) => {
    context.fillStyle = "#77787a";
    context.fillRect(0, 0, ASPHALT_PIXELS, ASPHALT_PIXELS);
    for (let stone = 0; stone < 26000; stone++) {
      const shade = 88 + random() * 100;
      const size = 1.2 + random() * 2.2;
      const x = random() * ASPHALT_PIXELS;
      const y = random() * ASPHALT_PIXELS;
      context.fillStyle = `rgba(${shade},${shade},${shade * (0.94 + random() * 0.08)},0.75)`;
      for (const left of x + size > ASPHALT_PIXELS ? [x, x - ASPHALT_PIXELS] : [x]) {
        for (const top of y + size > ASPHALT_PIXELS ? [y, y - ASPHALT_PIXELS] : [y]) context.fillRect(left, top, size, size);
      }
    }
  });
}

/** Light stones stand up, dark bitumen lies deeper. */
function reliefOf(source: THREE.CanvasTexture, strength: number): THREE.CanvasTexture {
  const { width, height } = source.image;
  const { data } = source.image.getContext("2d")!.getImageData(0, 0, width, height);
  const heightAt = (x: number, y: number) => data[(((y + height) % height) * width + ((x + width) % width)) * 4]! / 255;
  const relief = paintTexture(width, height, [1, 1], (context) => {
    fillPixels(context, (u, v) => {
      const x = Math.round(u * width);
      const y = Math.round(v * height);
      const right = (heightAt(x - 1, y) - heightAt(x + 1, y)) * strength;
      const up = (heightAt(x, y + 1) - heightAt(x, y - 1)) * strength;
      const length = Math.hypot(right, up, 1);
      return [127.5 + (127.5 * right) / length, 127.5 + (127.5 * up) / length, 127.5 + 127.5 / length];
    });
  });
  relief.repeat.copy(source.repeat);
  relief.colorSpace = THREE.NoColorSpace;
  return relief;
}

/** The tops of the light stones are polished, and the dark bitumen between them is dull. */
function polishOf(source: THREE.CanvasTexture): THREE.CanvasTexture {
  const { width, height } = source.image;
  const { data } = source.image.getContext("2d")!.getImageData(0, 0, width, height);
  const polish = paintTexture(width, height, [1, 1], (context) => {
    fillPixels(context, (u, v) => {
      const stone = data[(Math.round(v * height) * width + Math.round(u * width)) * 4]! / 255;
      const rough = 255 * (1 - 0.4 * smoothstep(stone, 0.45, 0.68));
      return [255, rough, 255];
    });
  });
  polish.repeat.copy(source.repeat);
  polish.colorSpace = THREE.NoColorSpace;
  return polish;
}

/** Noise for where water gathers, and the grain of the stones. switchWetMaps makes the puddles from it. */
function puddleTexture(): THREE.DataTexture {
  const texture = drawData((u, v) => [
    0.65 * tileNoise(u, v, 6, 5, 41) + 0.35 * tileNoise(u, v, 16, 11, 43),
    0.65 + 0.35 * tileNoise(u, v, 128, 128, 47),
    1,
  ]);
  texture.repeat.setScalar(1 / PUDDLE_TILE);
  return texture;
}

/** White paint, with holes where tyres and rain took it off. */
function paintWearTexture(): THREE.CanvasTexture {
  return paintTexture(256, 256, [1.85, 1.85], (context) => {
    fillPixels(context, (u, v) => {
      const patch = noise(u * 10, v * 10, 10);
      const grit = noise(u * 85, v * 85, 85);
      const left = smoothstep(patch * 0.55 + grit * 0.45, 0.24, 0.44);
      const dirt = 205 + 45 * noise(u * 20, v * 20, 20);
      return [dirt, dirt * 0.985, dirt * 0.93, 255 * left];
    });
  });
}

const DAMAGE_CELL = 512;

/** Four kinds of damage in one picture: a long crack, crazed tarmac, a sealed crack and a repaired patch. */
function damageTexture(): THREE.CanvasTexture {
  const texture = paintTexture(DAMAGE_CELL * 2, DAMAGE_CELL * 2, [1, 1], (context, random) => {
    const wander = (x: number, y: number, length: number, turn: number, width: number, branches: number) => {
      let heading = Math.PI / 2 + (random() - 0.5) * 0.5;
      for (let walked = 0; walked < length; walked += 9) {
        const nextX = x + Math.cos(heading) * 9;
        const nextY = y + Math.sin(heading) * 9;
        context.lineWidth = width * (0.5 + random() * 0.8);
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(nextX, nextY);
        context.stroke();
        [x, y] = [nextX, nextY];
        heading += (random() - 0.5) * turn + (Math.PI / 2 - heading) * 0.12;
        if (random() < branches) wander(x, y, Math.min(length - walked, 90) * random(), turn * 1.6, width * 0.6, 0);
      }
    };
    const inCell = (column: number, row: number, draw: () => void) => {
      context.save();
      context.translate(column * DAMAGE_CELL, row * DAMAGE_CELL);
      context.beginPath();
      context.rect(12, 12, DAMAGE_CELL - 24, DAMAGE_CELL - 24);
      context.clip();
      draw();
      context.restore();
    };
    context.lineCap = "round";
    inCell(0, 0, () => {
      context.strokeStyle = "rgba(20,19,18,0.85)";
      wander(250, 24, 450, 1.1, 4, 0.16);
    });
    inCell(1, 0, () => {
      const cells = 11;
      const knots = Array.from({ length: (cells + 1) ** 2 }, (_, index) => ({
        x: 40 + ((index % (cells + 1)) + (random() - 0.5) * 0.8) * 39,
        y: 40 + (Math.floor(index / (cells + 1)) + (random() - 0.5) * 0.8) * 39,
      }));
      knots.forEach((from, index) => {
        const right = index % (cells + 1) < cells ? knots[index + 1] : undefined;
        for (const to of [right, knots[index + cells + 1]]) {
          if (!to) continue;
          const fromCentre = Math.hypot(from.x - 256, from.y - 256) / 230 + (random() - 0.5) * 0.4;
          if (fromCentre > 1) continue;
          context.strokeStyle = `rgba(20,19,18,${0.85 * (1 - fromCentre * 0.7)})`;
          context.lineWidth = 1.5 + random() * 2.5;
          context.beginPath();
          context.moveTo(from.x, from.y);
          context.lineTo((from.x + to.x) / 2 + (random() - 0.5) * 12, (from.y + to.y) / 2 + (random() - 0.5) * 12);
          context.lineTo(to.x, to.y);
          context.stroke();
        }
      });
    });
    inCell(0, 1, () => {
      context.strokeStyle = "rgba(24,23,23,0.9)";
      wander(256, 24, 450, 0.5, 15, 0);
    });
    inCell(1, 1, () => {
      context.fillStyle = "rgba(30,30,32,0.42)";
      context.strokeStyle = "rgba(20,20,20,0.75)";
      context.lineWidth = 7;
      context.lineJoin = "round";
      context.beginPath();
      context.moveTo(40, 46);
      context.lineTo(468, 36);
      context.lineTo(474, 470);
      context.lineTo(34, 476);
      context.closePath();
      context.fill();
      context.stroke();
    });
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

const RAIL_PANEL = RAIL_POST_SPACING;
const RAIL_PANELS_IN_TEXTURE = 4;
const RAIL_GIRTH = 0.52;

/** Zinc panels bolted together at every post, with rust that starts at the bolts and the lower edge. */
function railTexture(): THREE.CanvasTexture {
  const length = 2048;
  const panel = length / RAIL_PANELS_IN_TEXTURE;
  return paintTexture(64, length, [RAIL_GIRTH, RAIL_PANEL * RAIL_PANELS_IN_TEXTURE], (context) => {
    fillPixels(context, (u, v) => {
      const toJoint = Math.abs(((v * RAIL_PANELS_IN_TEXTURE + 0.5) % 1) - 0.5) * RAIL_PANEL;
      const blotch = noise(u * 4, v * 128, 128) * 0.6 + noise(u * 16, v * 512, 512) * 0.4;
      const nearSource = 0.2 * (1 - smoothstep(toJoint, 0, 0.5)) + 0.16 * (1 - smoothstep(u, 0, 0.3));
      const rust = smoothstep(blotch + nearSource, 0.8, 0.98) * 0.7;
      const ageOfPanel = 16 * noise(3, Math.floor(v * RAIL_PANELS_IN_TEXTURE), RAIL_PANELS_IN_TEXTURE);
      const scratches = 14 * noise(u * 30, v * 24, 24) + 7 * noise(u * 32, v * 1024, 1024);
      const zinc = 180 + ageOfPanel + scratches - 38 * (1 - smoothstep(u, 0, 0.35));
      return [
        THREE.MathUtils.lerp(zinc, 122, rust),
        THREE.MathUtils.lerp(zinc, 74, rust),
        THREE.MathUtils.lerp(zinc * 0.98, 44, rust),
      ];
    });
    for (let joint = 0; joint <= RAIL_PANELS_IN_TEXTURE; joint++) {
      context.fillStyle = "rgba(45,42,38,0.8)";
      context.fillRect(0, joint * panel + 18, 64, 2);
      for (const across of [16, 46]) {
        for (const along of [-10, 8]) {
          context.beginPath();
          context.arc(across, joint * panel + along, 2.4, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
  });
}

/** Dust at the edges, tyres polishing two tracks in each lane, and patches from many years. */
function tarmacShade(s: number, d: number): number[] {
  const track = Math.exp(-(((Math.abs(Math.abs(d) - 1.6) - 0.75) / 0.32) ** 2));
  const edge = smoothstep(Math.abs(d) + noise(s / 3, d) * 0.5, 2.8, 3.5);
  const light = 0.8 + 0.34 * noise(s / 17, d / 3 + 40) + 0.16 * noise(s / 5, d + 80) - 0.1 * track;
  return [light + edge * 0.16, light + edge * 0.09, light - edge * 0.03];
}

function damageGeometry(road: Road): THREE.BufferGeometry {
  const random = seededRandom(11);
  const pieces: THREE.BufferGeometry[] = [];
  for (let s = road.start + 6; s < road.end - 8; s += 3 + random() * 9) {
    const kind = Math.floor(random() * 4);
    const width = 1 + random() * 0.9;
    const length = width * (1.6 + random() * 1.2);
    const center = (random() - 0.5) * 2 * (TARMAC_HALF_WIDTH - 0.3 - width / 2);
    const mirror = random() < 0.5;
    const strength = 0.5 + random() * 0.45;
    if (road.route.speedBumps.some((bump) => bump > s - 1 && bump < s + length + 1)) continue;
    const points = [{ d: center - width / 2, y: 0.005 }, { d: center + width / 2, y: 0.005 }];
    const start = s;
    pieces.push(ribbon(road, points, s, s + length, 1, {
      color: () => [1, 1, 1, strength],
      uv: (at, across) => {
        const u = mirror ? 1 - across / width : across / width;
        return [((kind % 2) + u) / 2, (Math.floor(kind / 2) + (at - start) / length) / 2];
      },
    }));
  }
  return mergeGeometries(pieces);
}

/** Hedges seen from far away: bright tops, dark gaps between the rows and a footpath now and then. */
const BANK_OFFSETS = [TARMAC_HALF_WIDTH, 4.6, 5.8, 6.6, 7.5, 8.7, 10, 12, 14, 16.5, 19, 22, 25];

function bankGeometry(road: Road, side: -1 | 1, clearance?: Clearance): THREE.BufferGeometry {
  const rockShares: number[] = [];
  const roadGaps: number[] = [];
  const fromLeft = side > 0 ? BANK_OFFSETS : BANK_OFFSETS.map((offset) => -offset).reverse();
  const heightAt = (s: number, d: number) => {
    const bank = bankAt(road, s, d);
    if (!clearance) return bank;
    const { x, y, z } = road.toWorld(s, d);
    return Math.min(bank, clearance.ceiling(x, z) - y);
  };
  const geometry = ribbon(road, fromLeft.map((d) => ({ d, y: 0 })), road.start, road.end, 2, {
    height: heightAt,
    color: (s, d) => {
      const steepness = Math.abs(heightAt(s, d + 0.4) - heightAt(s, d - 0.4)) / 0.8;
      const rock = smoothstep(steepness + (noise(s / 7, d / 3) - 0.5) * 0.9, 0.5, 0.85);
      const lawn = smoothstep(lawnShareAt(road, s, d), 0.1, 0.5) * smoothstep(Math.abs(d), 5, 7);
      rockShares.push(rock * (1 - road.teaShareAt(s)) * (1 - lawn));
      roadGaps.push(Math.abs(d) - TARMAC_HALF_WIDTH);
      const light = 0.75 + 0.5 * noise(s / 11, d / 5 + 20);
      const dry = noise(s / 23, d / 9 + 60) * (1 - lawn);
      return [light * (0.9 + 0.25 * dry + 0.3 * lawn), light * (1 + 0.75 * lawn), light * (1 - 0.2 * dry)];
    },
  });
  geometry.setAttribute("rockShare", new THREE.Float32BufferAttribute(rockShares, 1));
  geometry.setAttribute("roadGap", new THREE.Float32BufferAttribute(roadGaps, 1));
  return geometry;
}

export interface SurfaceOptions {
  /** What the other way of a fork needs left free. */
  clearance?: Clearance;
  /** Without it, a narrow road has no line down its middle. */
  hasCentreLine?: boolean;
}

export function createRoadSurface(road: Road, { clearance, hasCentreLine = true }: SurfaceOptions = {}): THREE.Group {
  const { speedBumps, wetZone } = road.route;
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const strip = (center: number, width: number, y: number): RibbonPoint[] => [
    { d: center - width / 2, y },
    { d: center + width / 2, y },
  ];

  const map = asphaltTexture();
  const normalMap = reliefOf(map, 1.6);
  const tarmac = { map, normalMap, vertexColors: true };
  const dry = new THREE.MeshStandardMaterial({ ...tarmac, color: 0x8d8982, roughness: 0.8, roughnessMap: polishOf(map) });
  dry.onBeforeCompile = switchRoughness;
  const wet = new THREE.MeshStandardMaterial({
    ...tarmac, color: 0x565452, roughness: 0.42, metalness: 0.15, normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: puddleTexture(),
  });
  wet.onBeforeCompile = (shader) => {
    switchWetMaps(shader);
    reflectOnRoad(shader);
  };
  const lanes = [-3.2, -2.75, -2.35, -1.6, -0.85, 0, 0.85, 1.6, 2.35, 2.75, 3.2].map((d) => ({ d, y: 0 }));
  const surface = { color: tarmacShade };
  add(ribbon(road, lanes, road.start, wetZone.start, 2, surface), dry);
  add(ribbon(road, lanes, wetZone.start, wetZone.end, 2, surface), wet);
  add(ribbon(road, lanes, wetZone.end, road.end, 2, surface), dry);

  const verge = landMaterial({ ground: groundTexture(), cliff: cliffTexture() });
  // One mesh for each kind of thing on both sides, which splitting by ground then draws once for each square.
  reflected(add(mergeGeometries([1, -1].map((side) => bankGeometry(road, side as -1 | 1, clearance))), verge));

  // Drawn before other see-through things, so rain and spray stay in front of the road.
  const flat = { transparent: true, depthWrite: false, vertexColors: true, polygonOffset: true };
  const damage = new THREE.MeshLambertMaterial({ ...flat, map: damageTexture(), polygonOffsetFactor: -1 });
  if (!road.route.circuit) add(damageGeometry(road), damage).renderOrder = -2;

  const paint = new THREE.MeshLambertMaterial({ ...flat, map: paintWearTexture(), polygonOffsetFactor: -2 });
  const worn = { color: (s: number, d: number) => [1, 1, 1, 0.55 + 0.45 * smoothstep(noise(s / 6, d + 100), 0.2, 0.6)] };
  const lines: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    lines.push(ribbon(road, strip(side * EDGE_LINE_OFFSET, LINE_WIDTH, 0.012), road.start, road.end, 2, worn));
  }
  const { spacing, dash } = CENTER_LINE;
  for (let s = Math.ceil(road.start / spacing) * spacing; hasCentreLine && s + dash < road.end; s += spacing) {
    lines.push(ribbon(road, strip(0, LINE_WIDTH, 0.012), s, s + dash, 1.5, worn));
  }
  add(mergeGeometries(lines), paint).renderOrder = -1;

  const zinc = { color: 0xd3d6d6, metalness: 0.35, roughness: 0.55 };
  const rail = new THREE.MeshStandardMaterial({ ...zinc, map: railTexture(), side: THREE.DoubleSide });
  const waves = [[0, 0], [0.12, 0.07], [0.3, 0.07], [0.44, 0.01], [0.56, 0.01], [0.7, 0.07], [0.88, 0.07], [1, 0]] as const;
  const rails = [-1, 1].flatMap((side) => {
    const profile = waves.map(([share, bulge]) => ({
      d: side * (RAIL_OFFSET - bulge),
      y: THREE.MathUtils.lerp(RAIL_BOTTOM, RAIL_TOP, share),
    }));
    return railStretches(road, side, clearance).map(({ start, end }) => ribbon(road, profile, start, end, 2));
  });
  if (rails.length > 0) add(mergeGeometries(rails), rail);
  group.add(createRailPosts(road, new THREE.MeshStandardMaterial({ ...zinc, color: 0x8f908d }), clearance));

  const yellow = new THREE.MeshLambertMaterial({ color: 0xf2b714 });
  const black = new THREE.MeshLambertMaterial({ color: 0x1b1c1e });
  for (const center of speedBumps) {
    for (let stripe = 0; stripe < 8; stripe++) {
      const geometry = ribbon(road, strip(-2.8 + stripe * 0.8, 0.8, 0.014), center - 0.6, center + 0.6, 0.1);
      const position = geometry.getAttribute("position");
      for (let index = 0; index < position.count; index++) {
        const s = center - 0.6 + Math.floor(index / 2) * 0.1;
        position.setY(index, position.getY(index) + road.bumpHeight(s, 0));
      }
      geometry.computeVertexNormals();
      add(geometry, stripe % 2 ? yellow : black);
    }
  }
  return group;
}

/** The barrier between its openings. It starts and ends at a post. */
export function railStretches(road: Road, side: number, clearance?: Clearance): Stretch[] {
  const town = townOf(road);
  // The rail is not drawn across a side street. The bike is still held to the road there.
  const gaps: Stretch[] = [];
  const wanted = [
    ...(clearance ? inTheWay(road, side, clearance) : []),
    ...junctionsOf(road).filter((at) => at.sides.includes(side as -1 | 1)).map(({ s, half }) => ({ start: s - half - 1, end: s + half + 1 })),
  ].sort((a, b) => a.start - b.start);
  for (const { start, end } of wanted) {
    const last = gaps.at(-1);
    if (last && start <= last.end) gaps[gaps.length - 1] = { start: last.start, end: Math.max(last.end, end) };
    else gaps.push({ start, end });
  }
  const stretches = road.rails(side).flatMap((rail) => gaps.reduce(
    (left, gap) => left.flatMap(({ start, end }) => [{ start, end: Math.min(end, gap.start) }, { start: Math.max(start, gap.end), end }])
      .filter(({ start, end }) => end > start),
    [rail],
  ));
  // The top of a dam has its own wall and fence, drawn with the water.
  const dam = road.route.water?.dam;
  const atPost = (s: number) => Math.round(s / RAIL_PANEL) * RAIL_PANEL;
  const offDam = dam
    ? stretches.flatMap(({ start, end }) => [{ start, end: Math.min(end, atPost(dam.start)) }, { start: Math.max(start, atPost(dam.end)), end }])
    : stretches;
  // A bridge has a railing of its own, drawn with the river.
  const river = riverLand(road);
  const bridges = river ? [river.data.channel.bridge, river.data.river.bridge] : [];
  const offBridges = bridges.reduce((left, bridge) => {
    const [from, to] = [Math.floor(bridge.start / RAIL_PANEL) * RAIL_PANEL, Math.ceil(bridge.end / RAIL_PANEL) * RAIL_PANEL];
    return left.flatMap(({ start, end }) => [{ start, end: Math.min(end, from) }, { start: Math.max(start, to), end }])
      .filter(({ start, end }) => end > start);
  }, offDam);
  // A town has a kerb and pavements instead of a barrier.
  const offTown = town
    ? offBridges.flatMap(({ start, end }) => [{ start, end: Math.min(end, town.start) }, { start: Math.max(start, town.end), end }])
    : offBridges;
  return offTown.filter(({ start, end }) => end > start);
}

/** Where the rail would stand on the other way of a fork. */
function inTheWay(road: Road, side: number, clearance: Clearance): Stretch[] {
  const gaps: Stretch[] = [];
  const first = Math.ceil(road.start / RAIL_PANEL) * RAIL_PANEL;
  for (let s = first; s <= road.end; s += RAIL_PANEL) {
    const { x, z } = road.toWorld(s, side * RAIL_OFFSET);
    if (clearance.isOnOtherRoad(x, z, 1)) gaps.push({ start: s - RAIL_PANEL, end: s + RAIL_PANEL });
  }
  return gaps;
}

const POSTS_PER_MESH = 60;

/** Posts in short stretches of road, so the ones out of view are skipped. */
function createRailPosts(road: Road, material: THREE.Material, clearance?: Clearance): THREE.Group {
  const group = new THREE.Group();
  const post = new THREE.BoxGeometry(0.1, 0.9, 0.1);
  const places = [-1, 1].flatMap((side) => railStretches(road, side, clearance).flatMap(({ start, end }) => {
    const first = Math.ceil(start / RAIL_PANEL);
    return Array.from({ length: Math.floor(end / RAIL_PANEL) - first + 1 }, (_, index) => ({ side, s: (first + index) * RAIL_PANEL }));
  }));
  const matrix = new THREE.Matrix4();
  for (let first = 0; first < places.length; first += POSTS_PER_MESH) {
    const posts = new THREE.InstancedMesh(post, material, Math.min(POSTS_PER_MESH, places.length - first));
    for (let index = 0; index < posts.count; index++) {
      const { side, s } = places[first + index]!;
      const world = road.toWorld(s, side * (RAIL_OFFSET + 0.08));
      posts.setMatrixAt(index, matrix.makeRotationY(-road.at(s).heading).setPosition(world.x, world.y + 0.27, world.z));
    }
    group.add(posts);
  }
  return group;
}
