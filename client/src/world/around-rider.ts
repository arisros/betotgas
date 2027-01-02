import * as THREE from "three";
import { FORK_START } from "../sim/road/fork";
import { isOnShopLot, shopLots } from "../sim/road/roadside";
import type { Road } from "../sim/road/road";
import { clearOfFork, clearOfRoad, forkView, type Clearance } from "./fork-view";
import { isInPaddy } from "./paddy-land";
import { riverLand } from "./river-land";
import { bankAt } from "./terrain";
import { isAtJunction, isInTown } from "./town-stretch";
import { waterLand } from "./water-land";

export const CELL_LENGTH = 8;
/** Metres kept clear around a stop. */
const PAD_HALF_LENGTH = 10;
/** Metres behind the rider that keep their pieces, for the mirrors and the camera. */
const BEHIND = 8;
/** The share of the reach that has all its pieces. */
const NEAR_SHARE = 0.4;

export interface Piece {
  matrix: THREE.Matrix4;
  color: THREE.Color;
  /** Thinning keeps the low ranks, which lie on both sides of the road. */
  rank: number;
  /** Only the denser picture has it. */
  isExtra?: boolean;
}

/** Where a small thing may stand beside the road, or null where something else is. */
export function verge(road: Road, clearance: Clearance): (s: number, d: number) => THREE.Vector3 | null {
  const lake = waterLand(road);
  const river = riverLand(road);
  const dam = road.route.water?.dam;
  const bridges = river ? [river.data.channel.bridge, river.data.river.bridge] : [];
  return (s, d) => {
    const side = Math.sign(d);
    if (s < road.start || s > road.end || isInTown(road, s) || isAtJunction(road, s, side, 1) || road.route.circuit) return null;
    if (isOnShopLot(shopLots(road.route), s, side, Math.abs(d), 0.5) || isInPaddy(road, s, side, Math.abs(d))) return null;
    // A stop has its forecourt here.
    if (road.pads.some((pad) => pad.side === side && Math.abs(pad.s - s) < PAD_HALF_LENGTH)) return null;
    if (bridges.some((bridge) => s > bridge.start - 4 && s < bridge.end + 4)) return null;
    if (dam && s > dam.start && s < dam.end) return null;
    const { x, y, z } = road.toWorld(s, d);
    if (lake && lake.outside(x, z) < 2) return null;
    if (river?.isTaken(s, d, 0.3) || clearance.isOnOtherRoad(x, z, 0.4)) return null;
    return new THREE.Vector3(x, y + Math.min(bankAt(road, s, d), clearance.ceiling(x, z) - y), z);
  };
}

export function cellRandom(cell: number, seed: number): () => number {
  let state = Math.imul(cell + 1009, 2654435761) + seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** The pieces of one cell of one way. `seed` tells the ways apart. */
export type PiecesOf = (road: Road, cell: number, clearance: Clearance, seed: number) => Piece[];

/**
 * Small things that stand only around the rider. One mesh is made at the start and filled again as the rider moves,
 * so nothing new reaches the graphics card on the way.
 */
export class AroundRider {
  readonly mesh: THREE.InstancedMesh;
  private readonly cells = new Map<number, Piece[]>();
  private readonly branch: Road | null;
  private filledFor = "";

  constructor(
    private readonly road: Road, geometry: THREE.BufferGeometry, material: THREE.Material,
    private readonly piecesOf: PiecesOf, farthestReach: number, perMetre: number,
  ) {
    const capacity = Math.ceil((farthestReach + BEHIND) / CELL_LENGTH + 2) * CELL_LENGTH * perMetre;
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.branch = forkView(road);
  }

  /** `every` is how many ranks share one drawn piece near the rider. Twice as many do further on. */
  protected fill(s: number, reach: number, every: number, isDense: boolean): void {
    const isOnFork = this.branch !== null && s >= FORK_START;
    const along = isOnFork ? s - FORK_START : s;
    const first = Math.floor((along - BEHIND) / CELL_LENGTH);
    const last = Math.floor((along + reach) / CELL_LENGTH);
    const thinFrom = Math.floor((along + reach * NEAR_SHARE) / CELL_LENGTH);
    const key = `${isOnFork} ${first} ${thinFrom} ${last} ${every} ${isDense}`;
    if (key === this.filledFor) return;
    this.filledFor = key;
    const { mesh } = this;
    let count = 0;
    for (let cell = first; cell <= last; cell++) {
      const stride = cell > thinFrom ? every * 2 : every;
      for (const { matrix, color, rank, isExtra } of this.cell(cell, isOnFork)) {
        if ((isExtra && !isDense) || rank % stride !== 0 || count >= mesh.instanceMatrix.count) continue;
        mesh.setMatrixAt(count, matrix);
        mesh.setColorAt(count, color);
        count++;
      }
    }
    mesh.count = count;
    for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, Math.max(count, 1) * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  private cell(cell: number, isOnFork: boolean): Piece[] {
    const key = cell * 2 + (isOnFork ? 1 : 0);
    let pieces = this.cells.get(key);
    if (!pieces) {
      pieces = isOnFork
        ? this.piecesOf(this.branch!, cell, clearOfRoad(this.road), 1)
        : this.piecesOf(this.road, cell, clearOfFork(this.road), 0);
      this.cells.set(key, pieces);
    }
    return pieces;
  }
}
