import * as THREE from "three";
import { FORK_START } from "../sim/road/fork";
import { BARRIER_OFFSET, TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { isOnShopLot, shopLots } from "../sim/road/roadside";
import { createGrassClump, createVergeTuft, moveWind } from "./foliage";
import { clearOfFork, clearOfRoad, forkView, type Clearance } from "./fork-view";
import { riverLand } from "./river-land";
import { bankAt, lawnShareAt } from "./terrain";
import { isInPaddy } from "./paddy-land";
import { isAtJunction, isInTown } from "./town-stretch";
import { waterLand } from "./water-land";

const CELL_LENGTH = 8;
const FARTHEST = 8;
/** How far out the tufts of the denser picture go. */
const EXTRA_FARTHEST = 11;
/** Metres kept clear around a stop. */
const PAD_HALF_LENGTH = 10;
/** Metres behind the rider that keep their grass, for the mirrors and the camera. */
const BEHIND = 8;
/** Cells past the furthest ring that are made before they are needed, one a frame. */
const CELLS_AHEAD = 6;

/** A ring of grass ahead of the rider. The further ones have fewer tufts. */
interface Ring {
  /** Metres from the camera where the ring ends. */
  to: number;
  /** One tuft in this many is drawn. Each ring's number divides the next one's, so a tuft never leaves on the way in. */
  stride: number;
}

/** Each tuft grows in as the rider nears the end of the last ring that draws it, so none pops up. */
const FULL: Ring[] = [{ to: 40, stride: 1 }, { to: 70, stride: 2 }, { to: 130, stride: 6 }];
const LIGHT: Ring[] = [{ to: 28, stride: 2 }, { to: 48, stride: 4 }, { to: 85, stride: 8 }];
/** Clumps are few and cheap, so they stand much further out and show where the grass is long before the tufts do. */
const FULL_CLUMPS: Ring[] = [{ to: 80, stride: 1 }, { to: 110, stride: 2 }, { to: 150, stride: 4 }];
const LIGHT_CLUMPS: Ring[] = [{ to: 55, stride: 1 }, { to: 75, stride: 2 }, { to: 100, stride: 4 }];
const reachOf = (rings: Ring[]) => rings.at(-1)!.to;

interface Tuft {
  matrix: THREE.Matrix4;
  color: THREE.Color;
  /** Thinning keeps the low ranks, which lie on both sides of the road. */
  rank: number;
  /** Only the denser picture has it. */
  isExtra: boolean;
}

/** One kind of plant that covers the edges of the road. */
export interface Growth {
  name: string;
  /** Plants tried for each metre of road and side, between the tarmac and the rail and beyond it. */
  insideRail: number;
  beyondRail: number;
  /** More of them past the rail, for the denser picture. */
  extra?: number;
  /** Metres. `size` is a share from 0 to 1. */
  height(size: number, isInside: boolean, isLawn: boolean): number;
  /** `patch` is from 0 in fresh grass to 1 in dry grass. */
  color(patch: number, dryness: number): THREE.Color;
  create: typeof createVergeTuft;
  seed: number;
  rings: { full: Ring[]; light: Ring[] };
}

const TUFTS: Growth = {
  name: "verge-grass",
  insideRail: 6,
  beyondRail: 16,
  extra: 12,
  height: (size, isInside, isLawn) => (isInside ? 0.09 + 0.13 * size : isLawn ? 0.1 + 0.08 * size : 0.22 + 0.36 * size ** 2),
  color: (patch, dryness) => new THREE.Color().setHSL(0.21 - 0.07 * patch * dryness, 0.34, 0.44 + 0.22 * dryness),
  create: createVergeTuft,
  seed: 0,
  rings: { full: FULL, light: LIGHT },
};

/** Tall clumps behind the rail, on every road. */
export const GRASS_CLUMPS: Growth = {
  name: "grass-clumps",
  insideRail: 0,
  beyondRail: 2.5,
  height: (size, _, isLawn) => (isLawn ? 0.25 : 0.45) + 0.35 * size ** 2,
  color: (patch, dryness) => new THREE.Color().setHSL(0.2 - 0.06 * patch * dryness, 0.34, 0.46 + 0.16 * dryness),
  create: createGrassClump,
  seed: 7,
  rings: { full: FULL_CLUMPS, light: LIGHT_CLUMPS },
};

function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** The tufts of one short stretch of one way, the same for every rider. */
function tuftsOf(road: Road, cell: number, clearance: Clearance, seed: number, growth: Growth): Tuft[] {
  const placement = new THREE.Object3D();
  const lake = waterLand(road);
  const river = riverLand(road);
  const dam = road.route.water?.dam;
  const bridges = river ? [river.data.channel.bridge, river.data.river.bridge] : [];
  const tufts: Tuft[] = [];
  const { insideRail, beyondRail, extra = 0 } = growth;
  const grow = (random: () => number, side: number, isInside: boolean, farthest: number, rank: number, isExtra: boolean) => {
    const s = (cell + random()) * CELL_LENGTH;
    const spread = random();
    const size = random();
    const turn = random() * Math.PI * 2;
    const dryness = random();
    const distance = isInside
      ? TARMAC_HALF_WIDTH + 0.25 + (BARRIER_OFFSET - TARMAC_HALF_WIDTH - 0.25) * Math.sqrt(spread)
      : BARRIER_OFFSET + (farthest - BARRIER_OFFSET) * spread ** (isExtra ? 1 : 1.3);
    const d = side * distance;
    if (s < road.start || s > road.end || isInTown(road, s) || isAtJunction(road, s, side, 1)) return;
    // A stop has its forecourt here.
    if (road.pads.some((pad) => pad.side === side && Math.abs(pad.s - s) < PAD_HALF_LENGTH)) return;
    if (isOnShopLot(shopLots(road.route), s, side, distance, 0.5)) return;
    if (bridges.some((bridge) => s > bridge.start - 4 && s < bridge.end + 4)) return;
    if (dam && s > dam.start && s < dam.end) return;
    const { x, y, z } = road.toWorld(s, d);
    if (lake && lake.outside(x, z) < 2) return;
    if (river?.isTaken(s, d, 0.3) || clearance.isOnOtherRoad(x, z, 0.4)) return;
    const isLawn = lawnShareAt(road, s, d) > 0.25;
    const height = growth.height(size, isInside, isLawn);
    const tea = road.teaShareAt(s);
    if (tea > 0.5 && distance > 6.5) return;
    if (isInPaddy(road, s, side, distance)) return;
    placement.position.set(x, y + Math.min(bankAt(road, s, d), clearance.ceiling(x, z) - y) - 0.02, z);
    placement.rotation.set(0, turn, 0);
    placement.scale.set(height * (isInside ? 1.7 : 1), height, height * (isInside ? 1.7 : 1));
    placement.updateMatrix();
    // Patches of fresh and dry grass a few metres across.
    const patch = 0.5 + 0.5 * Math.sin(s / 13 + side * 2) * Math.sin(s / 5.3 + distance);
    tufts.push({
      matrix: placement.matrix.clone(),
      rank,
      isExtra,
      color: growth.color(patch, dryness),
    });
  };
  const random = seededRandom(Math.imul(cell + 1009, 2654435761) + seed);
  const perSide = (insideRail + beyondRail) * CELL_LENGTH;
  for (let index = 0; index < perSide * 2; index++) {
    const isInside = index % (insideRail + beyondRail) < insideRail;
    grow(random, index % 2 ? 1 : -1, isInside, FARTHEST, Math.floor(index / 2), false);
  }
  // Their own numbers, so the grass of the lighter picture stays where it was.
  const more = seededRandom(Math.imul(cell + 1009, 2654435761) + seed + 2);
  for (let index = 0; index < extra * CELL_LENGTH * 2; index++) {
    grow(more, index % 2 ? 1 : -1, false, EXTRA_FARTHEST, Math.floor(index / 2), true);
  }
  return tufts;
}

/**
 * Thick short grass along the road, only around the rider. One mesh is made at the start and filled again as the
 * rider moves, so nothing new reaches the graphics card on the way.
 */
export class VergeGrass {
  readonly mesh: THREE.InstancedMesh;
  private readonly setReach: (metres: number) => void;
  /** For each tuft, the share of the reach where it has grown away. */
  private readonly lasts: THREE.InstancedBufferAttribute;
  private readonly cells = new Map<number, Tuft[]>();
  private readonly branch: Road | null;
  private filledFor = "";

  constructor(private readonly road: Road, private readonly growth: Growth = TUFTS) {
    const capacity = Math.ceil((reachOf(growth.rings.full) + BEHIND) / CELL_LENGTH + 2) * CELL_LENGTH * (growth.insideRail + growth.beyondRail + (growth.extra ?? 0)) * 2;
    const { geometry, material, setReach } = growth.create();
    this.setReach = setReach;
    this.lasts = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.lasts.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("lasts", this.lasts);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = growth.name;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.onBeforeRender = moveWind;
    this.branch = forkView(road);
    this.update(0, true);
  }

  update(s: number, isFull: boolean, isDense = false): void {
    const rings = isFull ? this.growth.rings.full : this.growth.rings.light;
    const reach = reachOf(rings);
    const isOnFork = this.branch !== null && s >= FORK_START;
    const along = isOnFork ? s - FORK_START : s;
    const first = Math.floor((along - BEHIND) / CELL_LENGTH);
    const ends = rings.map(({ to }) => Math.floor((along + to) / CELL_LENGTH));
    const key = `${isOnFork} ${first} ${ends.join(" ")} ${isFull} ${isDense}`;
    if (key === this.filledFor) return this.makeAhead(ends.at(-1)!, isOnFork);
    this.filledFor = key;
    this.setReach(reach);
    const hasExtras = isDense && isFull;
    const { mesh } = this;
    let count = 0;
    for (let cell = first; cell <= ends.at(-1)!; cell++) {
      const ring = ends.findIndex((end) => cell <= end);
      const { stride } = rings[ring]!;
      for (const { matrix, color, rank, isExtra } of this.cell(cell, isOnFork)) {
        // The extra tufts stop with the first ring.
        if ((isExtra && (!hasExtras || ring > 0)) || rank % stride !== 0 || count >= mesh.instanceMatrix.count) continue;
        mesh.setMatrixAt(count, matrix);
        mesh.setColorAt(count, color);
        this.lasts.setX(count, (isExtra ? rings[0]! : rings.findLast((each) => rank % each.stride === 0)!).to / reach);
        count++;
      }
    }
    mesh.count = count;
    for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!, this.lasts]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, Math.max(count, 1) * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  /** Making a cell costs several times more than filling the mesh, so it happens on a frame with nothing to fill. */
  private makeAhead(last: number, isOnFork: boolean): void {
    for (let cell = last + 1; cell <= last + CELLS_AHEAD; cell++) {
      if (this.cells.has(cell * 2 + (isOnFork ? 1 : 0))) continue;
      this.cell(cell, isOnFork);
      return;
    }
  }

  private cell(cell: number, isOnFork: boolean): Tuft[] {
    const key = cell * 2 + (isOnFork ? 1 : 0);
    let tufts = this.cells.get(key);
    if (!tufts) {
      tufts = isOnFork
        ? tuftsOf(this.branch!, cell, clearOfRoad(this.road), this.growth.seed + 1, this.growth)
        : tuftsOf(this.road, cell, clearOfFork(this.road), this.growth.seed, this.growth);
      this.cells.set(key, tufts);
    }
    return tufts;
  }
}
