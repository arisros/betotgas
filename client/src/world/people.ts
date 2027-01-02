import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Every person is a copy of a few looks, merged into the town's mesh. A figure stands on y = 0 and faces +Z.

export const POSES = ["stand", "walk", "sit", "sell", "run"] as const;
export type Pose = (typeof POSES)[number];
export const HEADS = ["short", "long", "peci", "hijab"] as const;
export type Head = (typeof HEADS)[number];

/** Triangles of one person. The town has some hundreds of them. */
export const PERSON_TRIANGLES = 300;
/** Metres from the ground to the seat that a sitting person needs. */
export const SEAT_HEIGHT = 0.5;

export interface Look {
  pose: Pose;
  head: Head;
  isChild: boolean;
  /** A long skirt or a sarong, so the legs show only below the knee. */
  isSkirted: boolean;
  shirt: number;
  legs: number;
  skin: number;
  /** The colour of the hijab. Hair and peci are dark. */
  cloth: number;
}

const SHIRTS = [0xc2392b, 0x2c5aa0, 0xe8e4d8, 0x2f7d4f, 0xd9a520, 0x6b4c9a, 0x33373d, 0xd96c8c, 0x2a8c99, 0xd07a12];
const TROUSERS = [0x252a38, 0x3b4a66, 0x4a3f33, 0x1f2124, 0x6b665a];
const SKIRTS = [0x5a2f45, 0x2f4a5c, 0x6e5a3a, 0x33333d, 0x3f5c46];
const HIJABS = [0xe8e2d4, 0x8a2f4a, 0x2f5d7c, 0x3f6b4c, 0xc98f8f, 0x2b2b30];
const SKINS = [0xb9825c, 0xa06c48, 0xc99a72];
const HAIR = 0x1c1512;
const PECI = 0x121214;
const SHOE = 0x17181a;

type Point = readonly [number, number, number];

const up = new THREE.Vector3(0, 1, 0);

/** A tapered limb from one joint to the next, with open ends. */
function limb(from: Point, to: Point, fromRadius: number, toRadius: number, sides = 4): THREE.BufferGeometry {
  const start = new THREE.Vector3(...from);
  const along = new THREE.Vector3(...to).sub(start);
  const length = along.length();
  return new THREE.CylinderGeometry(toRadius, fromRadius, length, sides, 1, true)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, along.clone().normalize()))
    .translate(start.x + along.x / 2, start.y + along.y / 2, start.z + along.z / 2);
}

interface Joints {
  hip: number;
  /** Each leg, then each arm: knee and foot, elbow and hand. The left side first. */
  legs: [Point, Point][];
  arms: [Point, Point][];
}

/** Where the joints of a grown person are, in each pose. */
function jointsOf(pose: Pose): Joints {
  const hip = pose === "sit" ? SEAT_HEIGHT + 0.06 : 0.86;
  const shoulder = hip + 0.5;
  const sides = [-1, 1] as const;
  const legs = sides.map((side): [Point, Point] => {
    const x = side * 0.11;
    if (pose === "sit") return [[x, hip, 0.4], [x, 0.04, 0.45]];
    if (pose === "walk") return side < 0 ? [[x, 0.47, 0.17], [x, 0.04, 0.3]] : [[x, 0.45, -0.12], [x, 0.08, -0.34]];
    if (pose === "run") return side < 0 ? [[x, 0.56, 0.3], [x, 0.18, 0.2]] : [[x, 0.46, -0.18], [x, 0.24, -0.5]];
    return [[side * 0.11, 0.45, 0], [side * 0.13, 0.04, 0]];
  });
  const arms = sides.map((side): [Point, Point] => {
    const x = side * 0.27;
    if (pose === "sit") return [[x, hip + 0.22, 0.05], [side * 0.14, hip + 0.1, 0.28]];
    if (pose === "sell") return [[x, shoulder - 0.29, 0.06], [side * 0.17, shoulder - 0.25, 0.34]];
    if (pose === "walk") return [[x, shoulder - 0.3, -side * 0.08], [x, shoulder - 0.57, -side * 0.2]];
    if (pose === "run") return [[side * 0.34, shoulder - 0.18, -side * 0.12], [side * 0.36, shoulder + 0.04, -side * 0.3 + 0.1]];
    return [[side * 0.29, shoulder - 0.29, 0], [side * 0.3, shoulder - 0.57, 0.04]];
  });
  return { hip, legs, arms };
}

/** Head, hair and what covers it, about the middle of the head. */
function headParts({ head, skin, cloth }: Look): [THREE.BufferGeometry, number][] {
  const face = new THREE.SphereGeometry(0.125, 7, 5).scale(0.95, 1.1, 1);
  const cap = (radius: number, reach: number) => new THREE.SphereGeometry(radius, 7, 2, 0, Math.PI * 2, 0, reach);
  const parts: [THREE.BufferGeometry, number][] = [[face, skin]];
  if (head === "hijab") {
    // Round the sides and the back, leaving the face open towards +Z.
    parts.push(
      [new THREE.SphereGeometry(0.152, 7, 4, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.8).scale(0.98, 1.1, 1).translate(0, 0.01, -0.005), cloth],
      [cap(0.153, Math.PI * 0.28).rotateX(0.12).scale(0.98, 1.1, 1).translate(0, 0.01, -0.005), cloth],
      [new THREE.CylinderGeometry(0.1, 0.25, 0.25, 7, 1, true).scale(1, 1, 0.72).translate(0, -0.2, -0.015), cloth],
    );
    return parts;
  }
  parts.push([cap(0.135, Math.PI * 0.46).rotateX(-0.45).scale(0.98, 1.1, 1), HAIR]);
  if (head === "long") parts.push([new THREE.CylinderGeometry(0.115, 0.15, 0.27, 7, 1, true, Math.PI * 0.5, Math.PI).translate(0, -0.09, -0.012), HAIR]);
  if (head === "peci") parts.push([new THREE.CylinderGeometry(0.11, 0.124, 0.1, 8).scale(0.92, 1, 1.12).rotateX(-0.08).translate(0, 0.14, -0.005), PECI]);
  return parts;
}

/** The painted parts of one person. */
function partsOf(look: Look): [THREE.BufferGeometry, number][] {
  const { pose, isChild, isSkirted, shirt, skin } = look;
  const { hip, legs, arms } = jointsOf(pose);
  const parts: [THREE.BufferGeometry, number][] = [];
  const shoulder = hip + 0.5;
  legs.forEach(([knee, foot], index) => {
    const x = (index === 0 ? -1 : 1) * 0.095;
    // Under a long skirt the thigh is not seen.
    if (!isSkirted) parts.push([limb([x, hip, 0], knee, 0.092, 0.066), look.legs]);
    parts.push([limb(knee, foot, 0.066, 0.045), isChild ? skin : look.legs]);
    parts.push([new THREE.BoxGeometry(0.11, 0.08, 0.22).translate(foot[0], foot[1], foot[2] + 0.05), SHOE]);
  });
  if (isSkirted) {
    const lap = legs.map(([knee]) => knee);
    const middle: Point = [0, (lap[0]![1] + lap[1]![1]) / 2, (lap[0]![2] + lap[1]![2]) / 2];
    const hem: Point = pose === "sit" ? middle : [0, 0.2, middle[2]];
    parts.push([limb([0, hip + 0.06, 0], hem, 0.175, pose === "sit" ? 0.2 : 0.23, 7), look.legs]);
    if (pose === "sit") parts.push([limb(hem, [0, 0.14, hem[2] + 0.04], 0.17, 0.19, 7), look.legs]);
  } else parts.push([new THREE.CylinderGeometry(0.16, 0.15, 0.16, 6).scale(1, 1, 0.68).translate(0, hip + 0.02, 0), look.legs]);
  // Waist, chest, then the slope of the shoulders up to the neck.
  parts.push(
    [new THREE.CylinderGeometry(0.215, 0.158, 0.42, 6, 1, true).scale(1, 1, 0.62).translate(0, hip + 0.28, 0), shirt],
    [new THREE.CylinderGeometry(0.07, 0.215, 0.09, 6, 1, true).scale(1, 1, 0.62).translate(0, shoulder + 0.035, 0), shirt],
    [limb([0, shoulder + 0.04, 0], [0, shoulder + 0.14, 0.005], 0.055, 0.05), skin],
  );
  arms.forEach(([elbow, hand], index) => {
    const side = index === 0 ? -1 : 1;
    parts.push(
      [limb([side * 0.2, shoulder - 0.02, 0], elbow, 0.064, 0.044), shirt],
      [limb(elbow, hand, 0.044, 0.03), skin],
      [new THREE.OctahedronGeometry(0.048).scale(0.8, 1.2, 1).translate(...hand), skin],
    );
  });
  // A child's head is large for the body.
  const headScale = isChild ? 1.22 : 1;
  for (const [part, hex] of headParts(look)) parts.push([part.scale(headScale, headScale, headScale).translate(0, shoulder + 0.22, 0.01), hex]);
  return parts;
}

const color = new THREE.Color();

/** One person as a single mesh with a colour for each corner, laid out as `Shapes` wants it. */
export function figure(look: Look): THREE.BufferGeometry {
  return mergeGeometries(partsOf(look).map(([geometry, hex]) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    part.deleteAttribute("uv");
    color.setHex(hex);
    const colors = new Float32Array(part.getAttribute("position").count * 3);
    for (let at = 0; at < colors.length; at += 3) color.toArray(colors, at);
    return part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }));
}

/** How many looks of each pose the town picks from, for grown people and for children. */
const LOOKS = { grown: 14, children: 7 };

/** The `index`th look of a pose. Head coverings and clothes take turns, so every mix turns up. */
export function lookOf(pose: Pose, index: number, isChild: boolean): Look {
  const head = isChild ? (["short", "long", "short", "hijab", "short", "peci", "long"] as const)[index % 7]! : HEADS[index % HEADS.length]!;
  const isSkirted = (head === "hijab" && index % 8 !== 6) || (head === "long" && index % 3 === 0) || (head === "peci" && index % 3 === 2);
  return {
    pose, head, isChild, isSkirted,
    shirt: SHIRTS[(index * 3 + POSES.indexOf(pose) * 2) % SHIRTS.length]!,
    legs: (isSkirted ? SKIRTS : TROUSERS)[(index + POSES.indexOf(pose)) % 5]!,
    skin: SKINS[(index + (index >> 2)) % SKINS.length]!,
    cloth: HIJABS[(index * 5 + POSES.indexOf(pose)) % HIJABS.length]!,
  };
}

const built = new Map<string, THREE.BufferGeometry>();

export interface Placing {
  x?: number;
  y?: number;
  z?: number;
  /** 0 faces +Z. */
  turn?: number;
  pose?: Pose;
  isChild?: boolean;
}

/** A person of a random look and height. The geometry is the caller's own. */
export function personGeometry({ x = 0, y = 0, z = 0, turn = 0, pose = "stand", isChild = false }: Placing, next: () => number): THREE.BufferGeometry {
  const index = Math.floor(next() * (isChild ? LOOKS.children : LOOKS.grown));
  const key = `${pose}:${index}:${isChild}`;
  let base = built.get(key);
  if (!base) built.set(key, (base = figure(lookOf(pose, index, isChild))));
  // A seat has one height, so those who sit differ little.
  const height = isChild ? 0.58 + next() * 0.16 : pose === "sit" ? 0.97 + next() * 0.06 : 0.9 + next() * 0.17;
  const width = height * (0.93 + next() * 0.18);
  return base.clone().scale(width, height, width).rotateY(turn).translate(x, y, z);
}
