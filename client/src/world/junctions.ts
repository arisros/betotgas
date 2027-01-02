import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Road } from "../sim/road/road";
import { lightAt, SIGNALS } from "../sim/traffic/lights";
import { bankAt, ribbon, type Terrain } from "./terrain";
import { SIGN_INDEX, SIGN_PIXELS, type Shapes } from "./town";
import { junctionsOf, type Junction } from "./town-stretch";

/*
 * Side streets, stop lines, zebra crossings, traffic lights and the planted median. The traffic of the road stops at
 * red, see `sim/traffic/signals.ts`; the rider does not have to, and nothing here can be bumped into.
 */

const PAINT = [0.85, 0.85, 0.82];
const TARMAC = [0.16, 0.16, 0.17];
const STEEL = 0x5d646b;
const HOUSING = 0x1b1c1e;
const WHITE = 0xe9e7e0;
/** The lamps of a head, from the top. */
const LAMPS = [
  { color: "red", lit: 0xff2a1a, dark: 0x3a0d0a, y: 0.42 },
  { color: "yellow", lit: 0xffc21a, dark: 0x3a2c08, y: 0 },
  { color: "green", lit: 0x25e06a, dark: 0x08301a, y: -0.42 },
] as const;
/** Metres of the planted median, before and after what it leads to. */
const MEDIANS = [{ start: 5455, end: 5508 }, { start: 5532, end: 5590 }, { start: 5750, end: 5838 }, { start: 5854, end: 5890 }];

/** A side street: a strip of tarmac that leaves the road and follows the land. */
function sideStreet(road: Road, { s, half }: Junction, side: -1 | 1): THREE.BufferGeometry {
  const offsets = [3.6, 4.75, 5, 5.8, 7, 8.7, 12, 18, 27].map((d) => d * side);
  const points = (side > 0 ? offsets : offsets.reverse()).map((d) => ({ d, y: 0 }));
  return ribbon(road, points, s - half, s + half, half, {
    height: (at, d) => bankAt(road, at, d) + 0.14, color: () => TARMAC,
  });
}

/** Paint on the road from `from` to `to`, between two offsets. */
const paint = (road: Road, from: number, to: number, left: number, right: number) =>
  ribbon(road, [{ d: left, y: 0.02 }, { d: right, y: 0.02 }], from, to, 1, { color: () => PAINT });

/** Zebra crossings on both sides of the streets, and a line to stop behind. */
function markings(road: Road, { s, half, sides }: Junction, stop: number): THREE.BufferGeometry[] {
  const strips: THREE.BufferGeometry[] = [];
  // A crossing on its own is one zebra, a junction has one on each side of it.
  const reach = sides.length ? half + 2.5 : 0;
  for (const at of sides.length ? [s - reach, s + reach] : [s]) {
    for (let d = -3.3; d < 3; d += 1.1) strips.push(paint(road, at - 1.5, at + 1.5, d, d + 0.55));
  }
  // Traffic keeps left, so the rider's lane is on the left.
  strips.push(paint(road, s - stop, s - stop + 0.4, -3.5, -0.1), paint(road, s + stop - 0.4, s + stop, 0.1, 3.5));
  return strips;
}

export function createJunctions(road: Road, terrain: Terrain, shapes: Shapes): THREE.Group {
  const root = new THREE.Group();
  const junctions = junctionsOf(road);
  if (junctions.length === 0) return root;
  const lamps = LAMPS.map(({ dark }) => new THREE.MeshBasicMaterial({ color: dark, fog: true }));
  const faces: THREE.BufferGeometry[][] = LAMPS.map(() => []);
  const blooms: number[][] = LAMPS.map(() => []);

  /** A pole at `d` with an arm over the lane, its head turned to those who come from `-facing`. */
  const signal = (s: number, d: number, facing: 1 | -1) => {
    // Turned so that +Z looks back along the lane, and +X reaches towards the middle of the road.
    const { x, z } = road.toWorld(s, d);
    const turn = (facing > 0 ? 0 : Math.PI) - road.at(s).heading;
    shapes.at(x, terrain.groundAt(x, z), z, turn);
    shapes.box(0.18, 5.4, 0.18, 0, 2.7, 0, STEEL);
    shapes.box(2.4, 0.12, 0.12, 1.2, 5.3, 0, STEEL);
    for (const [headX, headY] of [[2.4, 5.2], [0, 3]] as const) {
      shapes.box(0.5, 1.4, 0.3, headX, headY, 0.12, HOUSING);
      LAMPS.forEach(({ y }, lamp) => {
        const at = new THREE.Vector3(headX, headY + y, 0.3).applyMatrix4(shapes.frame);
        const ahead = new THREE.Vector3(0, 0, 1).transformDirection(shapes.frame);
        blooms[lamp]!.push(at.x, at.y, at.z, ahead.x, ahead.y, ahead.z);
        faces[lamp]!.push(new THREE.CircleGeometry(0.16, 10).translate(headX, headY + y, 0.28).applyMatrix4(shapes.frame));
      });
    }
  };

  const streets: THREE.BufferGeometry[] = [];
  const paints: THREE.BufferGeometry[] = [];
  for (const junction of junctions) {
    for (const side of junction.sides) streets.push(sideStreet(road, junction, side));
    if (!junction.signals) continue;
    paints.push(...markings(road, junction, SIGNALS[road.route.id]!.find(({ s }) => s === junction.s)!.stop));
    const reach = junction.sides.length ? junction.half + 5 : 3;
    signal(junction.s - reach, -4.6, 1);
    signal(junction.s + reach, 4.6, -1);
  }

  // The green sign before the main crossroads, turned to the riders who come to it.
  const { x, z } = road.toWorld(5440, -5.6);
  shapes.at(x, terrain.groundAt(x, z), z, -road.at(5440).heading);
  shapes.box(0.2, 5.6, 0.2, -0.4, 2.8, 0, STEEL);
  shapes.box(5.4, 1.3, 0.12, 2, 5, 0, 0x1f5c38);
  shapes.sign(SIGN_INDEX.direction, 5.2, (5.2 * SIGN_PIXELS.height) / SIGN_PIXELS.width, 2, 5, 0.08);

  // A low median with shrubs, and its kerb painted black and white.
  for (const { start, end } of MEDIANS) {
    for (let s = start, block = 0; s < end; s += 1.5, block++) {
      const at = road.toWorld(s, 0);
      shapes.at(at.x, at.y, at.z, -road.at(s).heading);
      shapes.box(0.36, 0.16, 1.5, 0, 0.06, 0, block % 2 ? HOUSING : WHITE);
      if (block % 4 === 1) shapes.add(new THREE.IcosahedronGeometry(0.22, 0).translate(0, 0.36, 0), 0x3f6a2c);
    }
  }

  const flat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 });
  for (const strips of [streets, paints]) root.add(new THREE.Mesh(mergeGeometries(strips), flat));
  faces.forEach((parts, lamp) => {
    const face = new THREE.Mesh(mergeGeometries(parts), lamps[lamp]);
    // The clock is read as the lamp is drawn, so no feature has to drive the lights.
    face.onBeforeRender = () => {
      const { color, lit, dark } = LAMPS[lamp]!;
      lamps[lamp]!.color.setHex(lightAt(Date.now() / 1000) === color ? lit : dark);
    };
    const bloom = new THREE.Object3D();
    bloom.userData.glow = {
      points: blooms[lamp], color: LAMPS[lamp]!.lit, width: 1.3, height: 1.3, isStill: true,
      isLit: () => lightAt(Date.now() / 1000) === LAMPS[lamp]!.color,
    };
    root.add(face, bloom);
  });
  return root;
}
