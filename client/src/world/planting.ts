import * as THREE from "three";
import { BARRIER_OFFSET, FINISH_MARGIN, LANE_CENTER, type Road } from "../sim/road/road";
import { isOnLot, sightOf } from "../sim/road/roadside";
import type { RouteSpec } from "../sim/road/route";
import { markExtras } from "./density";
import type { Clearance } from "./fork-view";
import { createPlants, fadingMaterial, moveWind, type Band, type Fading, type Plant, type PlantKind } from "./foliage";
import { bankAt, lawnShareAt, type Terrain } from "./terrain";
import { riverLand } from "./river-land";
import { isInPaddy } from "./paddy-land";
import { isAtJunction, isInTown, isValleyView } from "./town-stretch";
import { isOnVillagePlot } from "./village";
import { waterLand } from "./water-land";

const CHUNK_LENGTH = 70;
/** Plants higher than this can hide a sign or the road ahead. */
const LOW_PLANT_HEIGHT = 1.2;
/** Metres from the middle of the road that leaves stay behind: the rail for low plants, the signs for the others. */
const LOW_LEAF_EDGE = BARRIER_OFFSET + 0.3;
const HIGH_LEAF_EDGE = BARRIER_OFFSET + 0.9;
/** Metres of road a rider has to see through a bend. */
const SIGHT_LENGTH = 40;
/** Metres past `far.from` where a plant is half swapped, as each plant now changes on its own and not with its stretch. */
const SWAP_LATER = 12;
/** The share of the swapping distance that the two versions overlap, to each side. */
const SWAP_OVERLAP = 0.1;
/** The share of `goneAt` where a plant starts to fade out. */
const FADE_OUT_FROM = 0.8;

interface PlantingRule {
  kind: PlantKind;
  /** Plants per chunk on a side with that bank. */
  cliff: number;
  valley: number;
  nearest: number;
  farthest: number;
  size: readonly [number, number];
  /** The part that is left between rows of tea. */
  amongTea: number;
}

const WARM_GROUND: readonly PlantingRule[] = [
  { kind: "grass", cliff: 190, valley: 170, nearest: 5.1, farthest: 10, size: [0.7, 1.4], amongTea: 0.35 },
  { kind: "fern", cliff: 65, valley: 53, nearest: 5.6, farthest: 13, size: [0.7, 1.5], amongTea: 0.1 },
  { kind: "taro", cliff: 15, valley: 20, nearest: 5.7, farthest: 11, size: [0.8, 1.5], amongTea: 0 },
  { kind: "bush", cliff: 95, valley: 55, nearest: 6.4, farthest: 24, size: [0.8, 2.1], amongTea: 0 },
  { kind: "tree", cliff: 13, valley: 9, nearest: 9.5, farthest: 60, size: [0.8, 1.5], amongTea: 0.15 },
  { kind: "treeFern", cliff: 7, valley: 5, nearest: 6.8, farthest: 20, size: [0.8, 1.4], amongTea: 0.1 },
];
const BAMBOO: PlantingRule = { kind: "bamboo", cliff: 2, valley: 3, nearest: 7.4, farthest: 20, size: [0.85, 1.3], amongTea: 0 };

/** Tall trees added where the route says forest. */
const FOREST: readonly PlantingRule[] = [
  { kind: "pine", cliff: 14, valley: 10, nearest: 8.5, farthest: 40, size: [0.9, 1.5], amongTea: 0 },
  { kind: "tree", cliff: 10, valley: 8, nearest: 10, farthest: 50, size: [1, 1.7], amongTea: 0 },
];

const PLANTING: Record<NonNullable<RouteSpec["climate"]>, readonly PlantingRule[]> = {
  lowland: [
    ...WARM_GROUND,
    { kind: "banana", cliff: 11, valley: 13, nearest: 6.6, farthest: 18, size: [0.8, 1.4], amongTea: 0 },
    { kind: "palm", cliff: 3, valley: 5, nearest: 7, farthest: 30, size: [0.9, 1.3], amongTea: 0 },
    BAMBOO,
  ],
  highland: [
    ...WARM_GROUND,
    BAMBOO,
    { kind: "pine", cliff: 16, valley: 14, nearest: 9, farthest: 55, size: [0.75, 1.35], amongTea: 0.06 },
  ],
  mountain: [
    { kind: "grass", cliff: 210, valley: 200, nearest: 5.1, farthest: 11, size: [0.7, 1.4], amongTea: 0.35 },
    { kind: "fern", cliff: 50, valley: 34, nearest: 5.8, farthest: 14, size: [0.6, 1.2], amongTea: 0.1 },
    { kind: "bush", cliff: 80, valley: 24, nearest: 6.6, farthest: 24, size: [0.7, 1.7], amongTea: 0 },
    { kind: "tree", cliff: 24, valley: 8, nearest: 9.5, farthest: 60, size: [0.9, 1.8], amongTea: 0.15 },
    { kind: "pine", cliff: 24, valley: 10, nearest: 9, farthest: 55, size: [0.9, 1.6], amongTea: 0.06 },
  ],
};

/** The share of its own count that the denser picture adds to a stretch, most to the trees that close in the forest. */
const DENSER: Record<PlantKind, number> = {
  grass: 0.5, fern: 0.5, taro: 0.3, bush: 0.6, tree: 1.2, treeFern: 0.6, banana: 0.5, palm: 0.5, bamboo: 0.5, pine: 1.2,
};

/** Triangles of plants in one stretch beyond which the denser picture adds none, so the thickest forest stays in budget. */
const STRETCH_TRIANGLES = 30_000;

/** Metres before a stop in which the denser picture adds no tall plant on that side. */
const STOP_VIEW = 70;

const trianglesOf = ({ geometry }: Plant) => (geometry.index ?? geometry.getAttribute("position")).count / 3;

function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** How far from the middle of the road the view through a bend reaches on that side. */
function sightLine(road: Road, s: number, side: number): number {
  const inwards = road.at(s).curvature * side;
  // A cliff hides the road by itself, so plants on it take nothing away.
  return ((SIGHT_LENGTH ** 2 * inwards) / 8 + LANE_CENTER * side) * (1 - road.cliffShareAt(s, side) + road.flatShareAt(s, side));
}

/** Riders look out over the land from the plaza at the finish. */
const hidesTheView = ({ plazas: { finish } }: Road, s: number, side: number) =>
  side === finish.side && s > finish.start - 8 && s < finish.end + 8;

/** Extras stand only between the plants of the lighter picture, where the bounds of those still cover them. */
const groundOf = (matrices: readonly THREE.Matrix4[]) =>
  new THREE.Box3().setFromPoints(matrices.map((matrix) => new THREE.Vector3().setFromMatrixPosition(matrix).setY(0)));
const isWithin = (ground: THREE.Box3, matrix: THREE.Matrix4) => ground.containsPoint(spot.setFromMatrixPosition(matrix).setY(0));
const spot = new THREE.Vector3();

/** Extras must not widen what counts as on screen, or stretches out of view would be drawn. */
function boundBySparse(mesh: THREE.InstancedMesh, sparseCount: number): void {
  const { count } = mesh;
  mesh.count = sparseCount;
  mesh.computeBoundingSphere();
  mesh.count = count;
}

interface Version {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  fading: Fading;
  /** Metres at which it is half there, where Three.js says the level begins. */
  from: number;
}

const bandAround = (half: number): Band => [half * (1 - SWAP_OVERLAP), half * (1 + SWAP_OVERLAP)];

/** The versions of a kind of plant from the finest to the coarsest, and the distances over which each one shows. */
function versionsOf({ geometry, material, far, impostor, goneAt }: Plant): Version[] {
  const shapes = [
    { geometry, material, from: 0 },
    ...(far ? [{ geometry: far.geometry, material, from: far.from + SWAP_LATER }] : []),
    ...(impostor ? [impostor] : []),
  ];
  const gone: Band | undefined = goneAt ? [goneAt * FADE_OUT_FROM, goneAt] : undefined;
  return shapes.map((shape, level) => {
    const next = shapes[level + 1];
    const fading = { enter: level ? bandAround(shape.from) : undefined, leave: next && bandAround(next.from), gone };
    return { ...shape, fading };
  });
}

/** Draws each version while some plant of the stretch needs it. The shader picks the version of every plant. */
class Stretch extends THREE.LOD {
  /** Around the feet of the plants, measured from the middle of the stretch. */
  constructor(private readonly feet: THREE.Box3, private readonly bands: readonly Fading[]) {
    super();
  }

  override update(camera: THREE.Camera): void {
    eye.setFromMatrixPosition(camera.matrixWorld).sub(corner.setFromMatrixPosition(this.matrixWorld));
    const { min, max } = this.feet;
    const nearest = this.feet.distanceToPoint(eye);
    const farthest = corner.set(
      Math.max(eye.x - min.x, max.x - eye.x), Math.max(eye.y - min.y, max.y - eye.y), Math.max(eye.z - min.z, max.z - eye.z),
    ).length();
    this.levels.forEach(({ object }, level) => {
      const { enter, leave, gone } = this.bands[level]!;
      object.visible = (!enter || farthest > enter[0]) && (!leave || nearest < leave[1]) && (!gone || nearest < gone[1]);
    });
  }
}

const eye = new THREE.Vector3();
const corner = new THREE.Vector3();

/** All plants of one kind in one stretch, as the versions that suit their distances to the camera. */
export function createStretch(
  plant: Plant, middle: THREE.Vector3, matrices: readonly THREE.Matrix4[], tints: readonly THREE.Color[], sparseCount = matrices.length,
): THREE.LOD {
  const feet = new THREE.Box3().setFromPoints(matrices.map((matrix) => new THREE.Vector3().setFromMatrixPosition(matrix)));
  const versions = versionsOf(plant);
  const stretch = new Stretch(feet, versions.map(({ fading }) => fading));
  stretch.position.copy(middle);
  let first: THREE.InstancedMesh | undefined;
  for (const { geometry, material, fading, from } of versions) {
    const mesh = new THREE.InstancedMesh(geometry, fadingMaterial(material, fading), first ? 0 : matrices.length);
    if (first) {
      mesh.instanceMatrix = first.instanceMatrix;
      mesh.instanceColor = first.instanceColor;
      mesh.count = first.count;
    } else {
      matrices.forEach((matrix, index) => {
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index, tints[index]!);
      });
      if (plant.shade) {
        mesh.customDepthMaterial = plant.shade;
        mesh.userData.shadesRoad = true;
      }
      first = mesh;
    }
    mesh.onBeforeRender = moveWind;
    markExtras(mesh, sparseCount);
    boundBySparse(mesh, sparseCount);
    stretch.addLevel(mesh, from);
  }
  stretch.traverse((object) => {
    object.updateMatrix();
    object.matrixAutoUpdate = false;
  });
  return stretch;
}

/** Three.js hides the near shape of a far stretch even at warm-up, so warm-up gets it here, with nothing to draw. */
export function createWarmUpStandIn(plant: Plant): THREE.InstancedMesh {
  const { geometry, material, fading } = versionsOf(plant)[0]!;
  const standIn = new THREE.InstancedMesh(geometry, fadingMaterial(material, fading), 1);
  // The same shader as a stretch, which colours each instance.
  standIn.setColorAt(0, new THREE.Color());
  standIn.count = 0;
  standIn.visible = false;
  return standIn;
}

function sizeOf({ geometry }: Plant): { height: number; radius: number } {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  return { height: max.y, radius: Math.max(max.x, max.z, -min.x, -min.z) };
}

/** Metres within which the water is a view to keep open, and the share of tall plants left in front of it. */
const WATER_VIEW = 200;
const TALL_PLANTS_BEFORE_WATER = 0.12;
/** The share of tall plants left where the road looks down over a valley. */
const TALL_PLANTS_BEFORE_VALLEY = 0.15;

/** True where a plant would stand in the water, on the face of a dam, or in the way of the view of the water. */
function isInWaterView(road: Road, s: number, d: number, isLow: boolean, random: () => number): boolean {
  const lake = waterLand(road);
  if (!lake) return false;
  const { x, z } = road.toWorld(s, d);
  if (lake.outside(x, z) < 2) return true;
  const dam = road.route.water!.dam;
  if (dam && s > dam.start && s < dam.end && Math.sign(d) === dam.side) return true;
  if (isLow) return false;
  const across = road.toWorld(s, Math.sign(d) * WATER_VIEW / 2);
  return lake.outside(across.x, across.z) < WATER_VIEW / 2 && random() > TALL_PLANTS_BEFORE_WATER;
}

/** Trees per chunk and side on the hills behind the roadside, and the metres from the road between which they stand. */
const HILL_TREES: Record<NonNullable<RouteSpec["climate"]>, readonly (readonly [PlantKind, number])[]> = {
  lowland: [["tree", 22], ["palm", 4]], highland: [["tree", 14], ["pine", 14]], mountain: [["tree", 14], ["pine", 20]],
};
const HILL_REACH = [38, 165] as const;
/** Metres around a circuit that stay open, for the stands and the view of the track. */
const CIRCUIT_TREES = 112;
const HILL_TREES_AMONG_TEA = 0.12;
/** The share of its own count that the denser picture adds to the hills, which a distant tree of four triangles pays for. */
const DENSER_HILLS = 0.8;

/** Distant trees that give the hills an uneven edge. They are never near, so they only have the simple shape. */
export function plantHills(road: Road, terrain: Terrain, clearance?: Clearance): THREE.Group {
  const planted = new THREE.Group();
  const plants = createPlants();
  const random = seededRandom(97);
  // Their own numbers, so the trees of the lighter picture stay where they were.
  const extraRandom = seededRandom(971);
  const placement = new THREE.Object3D();
  const middle = new THREE.Vector3();
  const [nearest, farthest] = HILL_REACH;
  for (let start = road.start; start < road.end; start += CHUNK_LENGTH) {
    for (const side of [-1, 1]) {
      const centre = road.toWorld(Math.min(start + CHUNK_LENGTH / 2, road.end), (side * (nearest + farthest)) / 2);
      middle.set(centre.x, centre.y, centre.z);
      for (const [kind, count] of HILL_TREES[road.route.climate ?? "lowland"]) {
        const { far, material, impostor } = plants[kind];
        const matrices: THREE.Matrix4[] = [];
        const tints: THREE.Color[] = [];
        const grow = (random: () => number) => {
          const s = start + random() * CHUNK_LENGTH;
          const distance = nearest + (farthest - nearest) * random();
          const scale = 0.9 + random() * 0.9;
          const isKept = random() > road.teaShareAt(s) * (1 - HILL_TREES_AMONG_TEA);
          if (s > road.end || !isKept || isInTown(road, s) || hidesTheView(road, s, side)) return;
          const { x, z } = road.toWorld(s, side * distance);
          // Inside a bend this can be another part of the road.
          if (terrain.distanceToRoad(x, z) < (road.route.circuit ? CIRCUIT_TREES : nearest - 4) || clearance?.isOnOtherRoad(x, z, 8)) return;
          if ((waterLand(road)?.outside(x, z) ?? 9) < 4 || riverLand(road)?.isTaken(s, side * distance, 3)) return;
          if (lawnShareAt(road, s, side * distance) > 0.1) return;
          placement.position.set(x, terrain.heightAt(x, z) - (kind === "tree" ? 2 : 0.5), z).sub(middle);
          placement.rotation.y = random() * Math.PI * 2;
          placement.scale.set(scale * (0.8 + random() * 0.4), scale, scale);
          placement.updateMatrix();
          matrices.push(placement.matrix.clone());
          tints.push(new THREE.Color().setHSL(0.19 + random() * 0.12, 0.2, 0.5 + random() * 0.28));
        };
        for (let index = 0; index < count; index++) grow(random);
        const sparseCount = matrices.length;
        if (sparseCount === 0) continue;
        const ground = groundOf(matrices);
        for (let index = 0; index < Math.round(count * DENSER_HILLS); index++) grow(extraRandom);
        const isKept = (_: unknown, index: number) => index < sparseCount || isWithin(ground, matrices[index]!);
        planted.add(createStretch(
          { geometry: far!.geometry, material, impostor }, middle, matrices.filter(isKept), tints.filter(isKept), sparseCount,
        ));
      }
    }
  }
  return planted;
}

/** Metres on both sides of the line to a sight that stay open at its near end, and how much wider for each metre along it. */
const OPEN_VIEW = { near: 9, wider: 0.3 };

/** Whether a tall plant would stand between a group at a photo spot and what it came to see. */
function hidesSight(road: Road, s: number, d: number, reach: number): boolean {
  return (road.route.photoSpots ?? []).some((spot) => {
    const sight = sightOf(spot);
    const share = d / sight.d;
    if (share <= 0 || share >= 1) return false;
    return Math.abs(s - spot.s - (sight.s - spot.s) * share) < OPEN_VIEW.near + Math.abs(d) * OPEN_VIEW.wider + reach;
  });
}

/** Plants in short stretches of road, so the ones out of view are skipped. */
export function plantRoadside(road: Road, terrain: Terrain, clearance?: Clearance): THREE.Group {
  const planted = new THREE.Group();
  const plants = createPlants();
  const lots = road.lots;
  const random = seededRandom(7);
  // Their own numbers, so the plants of the lighter picture stay where they were.
  const extraRandom = seededRandom(71);
  const placement = new THREE.Object3D();
  const middle = new THREE.Vector3();
  const { climate = "lowland" } = road.route;
  const ready = (rule: PlantingRule) => ({ ...rule, plant: plants[rule.kind], ...sizeOf(plants[rule.kind]) });
  const rules = PLANTING[climate].map(ready);
  const forestRules = [...rules, ...FOREST.map(ready)];
  const chunks = [[0, road.length], [road.start, 0], [road.length, road.end]].flatMap(([from, to]) =>
    Array.from({ length: Math.ceil((to! - from!) / CHUNK_LENGTH) }, (_, index) => {
      const start = from! + index * CHUNK_LENGTH;
      return { start, length: Math.min(CHUNK_LENGTH, to! - start) };
    }));
  for (const { start, length } of chunks) {
    const isCliff = (side: number) => road.cliffShareAt(start + length / 2, side) > 0.5;
    const { x, y, z } = road.at(start + length / 2);
    middle.set(x, y, z);
    const isForest = road.forestShareAt(start + length / 2) > 0.5;
    const grown: { plant: Plant; matrices: THREE.Matrix4[]; tints: THREE.Color[]; sparseCount: number }[] = [];
    for (const { kind, plant, height, radius, cliff, valley, nearest, farthest, size, amongTea } of isForest ? forestRules : rules) {
      const countOn = (side: number) => Math.round(((isCliff(side) ? cliff : valley) * length) / CHUNK_LENGTH);
      const onRight = countOn(1);
      const count = onRight + countOn(-1);
      const matrices: THREE.Matrix4[] = [];
      const tints: THREE.Color[] = [];
      const grow = (random: () => number, side: number, index: number) => {
        const s = start + random() * length;
        const scale = size[0] + (size[1] - size[0]) * random();
        const isLow = height * scale < LOW_PLANT_HEIGHT;
        // A town has paving and houses where the country has plants.
        if (isInTown(road, s) || road.route.circuit) return;
        const leafReach = radius * scale;
        const distance = Math.max(
          nearest + (farthest - nearest) * random() ** 1.5, leafReach + (isLow ? LOW_LEAF_EDGE : HIGH_LEAF_EDGE),
        );
        // A side street keeps the plants off its tarmac.
        if (distance < 27 && isAtJunction(road, s, side, 1 + leafReach / 2)) return;
        const padReach = 5.5 + leafReach / 2;
        const isOnPad = road.pads.some((pad) => pad.side === side && Math.abs(pad.s - s) < padReach && distance < 14);
        if (isOnLot(lots, s, side, distance, leafReach)) return;
        // Extra tall plants must not hide the sign of a stop from a rider coming up to it.
        const isExtra = index >= count;
        if (isExtra && !isLow && road.pads.some((pad) => pad.side === side && s > pad.s - STOP_VIEW && s < pad.s + padReach)) return;
        if (!isLow && hidesTheView(road, s, side)) return;
        if (!isLow && hidesSight(road, s, side * distance, leafReach)) return;
        if (!isLow && isValleyView(road, s, side) && random() > TALL_PLANTS_BEFORE_VALLEY) return;
        const isAtGate = Math.abs(s - 28) < 1.5 || Math.abs(s - road.length + FINISH_MARGIN) < 1.5;
        if (isOnPad || (isAtGate && distance < 7)) return;
        if (isInPaddy(road, s, side, distance)) return;
        if (isInWaterView(road, s, side * distance, isLow, random)) return;
        const river = riverLand(road);
        if (river?.isTaken(s, side * distance, isLow ? 0.3 : leafReach)) return;
        // Riders look down on the water on the way to the bridge and from it.
        const { bridge } = river?.data.river ?? {};
        if (bridge && !isLow && s > bridge.start - 35 && s < bridge.end + 15 && distance < 30 && random() > 0.35) return;
        const tea = road.teaShareAt(s);
        if (tea > 0 && random() > 1 - tea * (1 - amongTea)) return;
        if (!isLow && distance - leafReach < sightLine(road, s, side)) return;
        const { x, y, z } = road.toWorld(s, side * distance);
        if (distance > 16 && terrain.distanceToRoad(x, z) < nearest) return;
        if (clearance?.isOnOtherRoad(x, z, leafReach + 1)) return;
        if (isOnVillagePlot(road, x, z, isLow ? 0 : leafReach)) return;
        if (lawnShareAt(road, s, side * distance) > 0.25 && (kind !== "grass" || distance > 7)) return;
        const bank = distance < 24 ? y + bankAt(road, s, side * distance) : -Infinity;
        placement.position.set(x, Math.max(bank, terrain.heightAt(x, z)) - 0.06, z).sub(middle);
        placement.rotation.set((random() - 0.5) * 0.16, random() * Math.PI * 2, (random() - 0.5) * 0.16);
        // Some trees are slender, so a row of them has no two alike.
        const width = isLow ? scale : scale * (0.74 + 0.26 * ((index * 0.618) % 1));
        placement.scale.set(width, scale, width);
        placement.updateMatrix();
        matrices.push(placement.matrix.clone());
        tints.push(new THREE.Color().setHSL(0.17 + random() * 0.12, 0.2, 0.6 + random() * 0.3));
      };
      for (let index = 0; index < count; index++) grow(random, index < onRight ? 1 : -1, index);
      const sparseCount = matrices.length;
      // A kind that is not in this stretch stays out, as it would cost one more draw call.
      if (sparseCount === 0) continue;
      for (let index = 0; index < Math.round(count * DENSER[kind]); index++) {
        grow(extraRandom, index % count < onRight ? 1 : -1, count + index);
      }
      grown.push({ plant, matrices, tints, sparseCount });
    }
    const sparse = grown.reduce((sum, { plant, sparseCount }) => sum + trianglesOf(plant) * sparseCount, 0);
    const extra = grown.reduce((sum, { plant, matrices, sparseCount }) => sum + trianglesOf(plant) * (matrices.length - sparseCount), 0);
    const share = Math.min(Math.max((STRETCH_TRIANGLES - sparse) / extra, 0), 1);
    for (const { plant, matrices, tints, sparseCount } of grown) {
      // Taken evenly, so that both sides of the road keep some.
      const ground = groundOf(matrices.slice(0, sparseCount));
      const isKept = (_: unknown, index: number) => index < sparseCount
        || (isWithin(ground, matrices[index]!)
          && Math.floor((index - sparseCount + 1) * share) > Math.floor((index - sparseCount) * share));
      planted.add(createStretch(plant, middle, matrices.filter(isKept), tints.filter(isKept), sparseCount));
    }
  }
  return planted;
}
