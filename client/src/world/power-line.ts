import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Road } from "../sim/road/road";
import { riverLand } from "./river-land";

const POLE_SPACING = 38;
/** Keeps the poles clear of the stops along the routes. */
const FIRST_POLE = 45;
const POLE_OFFSET = 7.2;
const WIRE_HEIGHT = 6.6;

export function createPowerLine(road: Road): THREE.Group {
  const powerLine = new THREE.Group();
  const poles: THREE.BufferGeometry[] = [];
  const wire: number[] = [];
  let previous: THREE.Vector3[] | null = null;
  const first = FIRST_POLE + Math.ceil((road.start - FIRST_POLE) / POLE_SPACING) * POLE_SPACING;
  for (let s = first; s < road.end; s += POLE_SPACING) {
    const base = road.toWorld(s, POLE_OFFSET);
    const turn = -road.at(s).heading;
    // The wire spans the river and needs no pole in it.
    if ((riverLand(road)?.outside(base.x, base.z) ?? Infinity) < 4) continue;
    poles.push(
      new THREE.CylinderGeometry(0.1, 0.15, 7.4, 7).translate(base.x, base.y + 3.4, base.z),
      new THREE.BoxGeometry(1.7, 0.12, 0.12).toNonIndexed().rotateY(turn).translate(base.x, base.y + WIRE_HEIGHT, base.z),
    );
    const ends = [-0.75, 0.75].map((shift) => {
      const { x, y, z } = road.toWorld(s, POLE_OFFSET + shift);
      return new THREE.Vector3(x, y + WIRE_HEIGHT + 0.1, z);
    });
    previous?.forEach((from, index) => {
      const to = ends[index]!;
      for (let part = 0; part < 6; part++) {
        for (const share of [part / 6, (part + 1) / 6]) {
          const point = from.clone().lerp(to, share);
          wire.push(point.x, point.y - 3.2 * share * (1 - share), point.z);
        }
      }
    });
    previous = ends;
  }
  const wood = new THREE.MeshLambertMaterial({ color: 0x5a4c3d });
  powerLine.add(new THREE.Mesh(mergeGeometries(poles.map((pole) => (pole.index ? pole.toNonIndexed() : pole))), wood));
  const wires = new THREE.BufferGeometry();
  wires.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
  powerLine.add(new THREE.LineSegments(wires, new THREE.LineBasicMaterial({ color: 0x3a3733 })));
  return powerLine;
}
