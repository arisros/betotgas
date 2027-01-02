import * as THREE from "three";
import { TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { shopLots } from "../sim/road/roadside";
import { bankAt, ribbon } from "./terrain";

/** Metres from the centre line that the paving never sinks under the height a bike rides at. */
const RIDDEN_TO = 9;
/** Metres between the painted lines of the parking places, and the ends of the lines from the centre line. */
const BAY = 1.4;
const LINE = { from: 5.4, to: 7.4, width: 0.1 };

/** The paving and the parking places before every shop, drawn from code so they add nothing to the download. */
export function createShopLots(road: Road): THREE.Object3D[] {
  const lots = shopLots(road.route);
  if (lots.length === 0) return [];
  const paving = new THREE.MeshLambertMaterial({ color: 0x55565a });
  const paint = new THREE.MeshLambertMaterial({ color: 0xd9d6c8, polygonOffset: true, polygonOffsetFactor: -2 });
  /** The paving lies on the ground, and never under the height a bike rides at. */
  const lift = (s: number, d: number) => Math.max(bankAt(road, s, d) + 0.04, Math.abs(d) < RIDDEN_TO ? 0.015 : -Infinity);

  return lots.flatMap(({ start, end, side, back }) => {
    const across = [TARMAC_HALF_WIDTH - 0.15, 4.4, 5.5, 6.6, 7.8, 9, 10.5, 13, 18].filter((d) => d < back).concat(back).map((d) => ({ d: side * d, y: 0 }));
    // Faces point up when d rises from one point to the next.
    if (side < 0) across.reverse();
    const parts = [new THREE.Mesh(ribbon(road, across, start, end, 1.5, { height: lift }), paving)];
    for (let s = start + 2; s <= end - 2; s += BAY) {
      const line = [LINE.from, LINE.to].map((d) => ({ d: side * d, y: 0.008 }));
      if (side < 0) line.reverse();
      parts.push(new THREE.Mesh(ribbon(road, line, s, s + LINE.width, LINE.width, { height: lift }), paint));
    }
    for (const mesh of parts) mesh.receiveShadow = true;
    return parts;
  });
}
