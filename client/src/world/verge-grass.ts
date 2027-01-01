import * as THREE from "three";
import { BARRIER_OFFSET, TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { AroundRider, CELL_LENGTH, cellRandom, verge, type Piece } from "./around-rider";
import { createVergeTuft, moveWind } from "./foliage";
import type { Clearance } from "./fork-view";
import { lawnShareAt } from "./terrain";

/** Tufts tried for each metre of road and side, between the tarmac and the rail and beyond it. */
const INSIDE_RAIL = 6;
const BEYOND_RAIL = 16;
const FARTHEST = 8;
/** The tufts the denser picture adds for each metre and side, and how far out they go. */
const EXTRA = 12;
const EXTRA_FARTHEST = 11;

interface Detail {
  /** Metres from the camera at which the grass has shrunk away. */
  reach: number;
  /** One tuft in this many is drawn near the rider, and half as many again further on. */
  every: number;
}

const FULL: Detail = { reach: 46, every: 1 };
const LIGHT: Detail = { reach: 30, every: 2 };

/** The tufts of one short stretch of one way, the same for every rider. */
function tuftsOf(road: Road, cell: number, clearance: Clearance, seed: number): Piece[] {
  const placement = new THREE.Object3D();
  const spotAt = verge(road, clearance);
  const tufts: Piece[] = [];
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
    const spot = spotAt(s, d);
    if (!spot) return;
    const isLawn = lawnShareAt(road, s, d) > 0.25;
    const height = isInside ? 0.09 + 0.13 * size : isLawn ? 0.1 + 0.08 * size : 0.22 + 0.36 * size ** 2;
    if (road.teaShareAt(s) > 0.5 && distance > 6.5) return;
    placement.position.set(spot.x, spot.y - 0.02, spot.z);
    placement.rotation.set(0, turn, 0);
    placement.scale.set(height * (isInside ? 1.7 : 1), height, height * (isInside ? 1.7 : 1));
    placement.updateMatrix();
    // Patches of fresh and dry grass a few metres across.
    const patch = 0.5 + 0.5 * Math.sin(s / 13 + side * 2) * Math.sin(s / 5.3 + distance);
    tufts.push({
      matrix: placement.matrix.clone(), rank, isExtra,
      color: new THREE.Color().setHSL(0.21 - 0.07 * patch * dryness, 0.34, 0.44 + 0.22 * dryness),
    });
  };
  const random = cellRandom(cell, seed);
  const perSide = (INSIDE_RAIL + BEYOND_RAIL) * CELL_LENGTH;
  for (let index = 0; index < perSide * 2; index++) {
    const isInside = index % (INSIDE_RAIL + BEYOND_RAIL) < INSIDE_RAIL;
    grow(random, index % 2 ? 1 : -1, isInside, FARTHEST, Math.floor(index / 2), false);
  }
  // Their own numbers, so the grass of the lighter picture stays where it was.
  const more = cellRandom(cell, seed + 2);
  for (let index = 0; index < EXTRA * CELL_LENGTH * 2; index++) {
    grow(more, index % 2 ? 1 : -1, false, EXTRA_FARTHEST, Math.floor(index / 2), true);
  }
  return tufts;
}

/** Thick short grass along the road, only around the rider. */
export class VergeGrass extends AroundRider {
  private readonly setReach: (metres: number) => void;

  constructor(road: Road) {
    const { geometry, material, setReach } = createVergeTuft();
    super(road, geometry, material, tuftsOf, FULL.reach, (INSIDE_RAIL + BEYOND_RAIL + EXTRA) * 2);
    this.setReach = setReach;
    this.mesh.name = "verge-grass";
    this.mesh.onBeforeRender = moveWind;
    this.update(0, true);
  }

  update(s: number, isFull: boolean, isDense = false): void {
    const { reach, every } = isFull ? FULL : LIGHT;
    this.setReach(reach);
    this.fill(s, reach, every, isDense && isFull);
  }
}
