import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Road } from "../sim/road/road";
import { lightAt, SIGNAL_CYCLE, SIGNALS } from "../sim/traffic/lights";
import { bankAt } from "./terrain";

/*
 * Vehicles that cross the main crossroads while the road is red. They are only drawn: nothing can bump into them, so
 * they hold at their line while a rider is near. They move, so they must stay out of the still `Scenery`.
 */

/** Metres from the middle of the road: where they appear and vanish, and where they wait. */
const FAR_END = 27;
const WAIT_AT = 7.5;
/** Metres to the side of the middle of the side street, keeping left. */
const LANE = 1.7;
const METRES_PER_SECOND = 7;
/** Seconds of red before they set off, and the least that must be left of it. */
const ALL_RED = 1.5;
const TIME_TO_CROSS = 5;
/** A rider this near the crossroads keeps them waiting. */
const RIDER_NEAR = 45;
const ASLEEP_SECONDS = 0.5;

const GLASS = 0x2b3640;
const WHEEL = 0x17181a;

/** An angkot of a few boxes, its front towards +X. */
function vehicle(paint: number): THREE.Mesh {
  const color = new THREE.Color();
  const box = (width: number, height: number, depth: number, x: number, y: number, z: number, hex: number) => {
    const part = new THREE.BoxGeometry(width, height, depth).translate(x, y, z).toNonIndexed();
    color.setHex(hex);
    const colors = new Float32Array(part.getAttribute("position").count * 3);
    for (let at = 0; at < colors.length; at += 3) color.toArray(colors, at);
    return part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  };
  const parts = [
    box(4, 0.8, 1.5, 0, 0.75, 0, paint),
    box(3.1, 0.6, 1.46, -0.45, 1.45, 0, GLASS),
    box(3.2, 0.14, 1.52, -0.45, 1.82, 0, paint),
    ...[-1.35, 1.35].flatMap((x) => [-0.72, 0.72].map((z) => box(0.66, 0.66, 0.22, x, 0.33, z, WHEEL))),
  ];
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
}

export interface CrossTraffic {
  root: THREE.Group;
  update(camera: THREE.Vector3): void;
}

export function createCrossTraffic(road: Road): CrossTraffic {
  const root = new THREE.Group();
  root.name = "cross-traffic";
  const crossroads = SIGNALS[road.route.id]?.[0];
  if (!crossroads) return { root, update: () => {} };
  const { s } = crossroads;
  const middle = road.toWorld(s, 0);

  const cars = ([1, -1] as const).map((way) => {
    const car = { way, along: -WAIT_AT, mesh: vehicle(way > 0 ? 0x2f7fc1 : 0xd9a420) };
    root.add(car.mesh);
    return car;
  });
  /** `along` runs from the end where it comes in, below zero, to the end where it leaves. */
  const place = ({ way, along, mesh }: (typeof cars)[number]) => {
    const d = way * along;
    const at = s + way * LANE;
    const here = road.toWorld(at, d);
    const ahead = road.toWorld(at, d + way);
    mesh.position.set(here.x, here.y + (Math.abs(d) > 3.6 ? bankAt(road, at, d) + 0.14 : 0.02), here.z);
    mesh.rotation.y = Math.atan2(here.z - ahead.z, ahead.x - here.x);
  };
  cars.forEach(place);

  let last = 0;
  const update = (camera: THREE.Vector3) => {
    const now = Date.now() / 1000;
    const seconds = Math.min(now - last, ASLEEP_SECONDS);
    last = now;
    const left = SIGNAL_CYCLE - (now % SIGNAL_CYCLE);
    const isOpen = lightAt(now) === "red" && lightAt(now - ALL_RED) === "red" && left > TIME_TO_CROSS &&
      Math.hypot(camera.x - middle.x, camera.z - middle.z) > RIDER_NEAR;
    for (const car of cars) {
      const before = car.along;
      car.along += METRES_PER_SECOND * seconds;
      if (!isOpen && before <= -WAIT_AT && car.along > -WAIT_AT) car.along = -WAIT_AT;
      if (car.along > FAR_END) car.along = -FAR_END;
      place(car);
    }
  };
  return { root, update };
}
