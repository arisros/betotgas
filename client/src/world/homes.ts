import type * as THREE from "three";
import type { Road } from "../sim/road/road";
import { house } from "./houses";
import { facingRoad } from "./props";
import { random, Shapes } from "./town";

export interface Home {
  s: number;
  d: number;
  /** Metres of its floor above the road. */
  height: number;
  /** Radians to the left, from facing the road. */
  turn: number;
}

/** Homes beside the road in one mesh. Each looks like itself wherever the others stand. */
export function createHomes(road: Road, homes: readonly Home[]): THREE.Object3D[] {
  if (homes.length === 0) return [];
  const shapes = new Shapes();
  for (const { s, d, height, turn } of homes) {
    const next = random(Math.round(s) * 2 + (d > 0 ? 1 : 0));
    const { x, y, z } = road.toWorld(s, d);
    shapes.at(x, y + height, z, facingRoad(Math.sign(d)) + turn - road.at(s).heading);
    house(shapes, 6.5 + next() * 1.5, next, true);
  }
  return shapes.meshes();
}
