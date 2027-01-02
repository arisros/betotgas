import * as THREE from "three";
import { buildOf } from "../content/builds";
import type { OutfitSpec } from "../content/catalog";
import type { WornOutfit } from "../content/rider-look";
import { SIDES, type JointName, type LimbPart, type RestJoints } from "./joints";

const TORSO_LEAN = Math.tan(THREE.MathUtils.degToRad(10));
const NEXT_PART: Partial<Record<LimbPart, LimbPart>> = { upper_arm: "lower_arm", lower_arm: "hand", thigh: "shin", shin: "foot" };
type LongPart = "upper_arm" | "lower_arm" | "thigh" | "shin";

/** Shares of the drawn body, except for the shifts. */
export interface Proportions {
  /** Metres away from the middle. */
  shoulderShift: number;
  hipShift: number;
  head: number;
  torsoLength: number;
  length: Record<LongPart, number>;
  girth: Record<LimbPart, number>;
  /** Width and depth at a drawn height above the hips, from the bottom up. */
  torso: readonly { height: number; width: number; depth: number }[];
}

/** The clothes are drawn on a big body. These are adults in riding gear, about 1.65 and 1.54 m tall. */
const PROPORTIONS: Record<OutfitSpec["body"], Proportions> = {
  male: {
    shoulderShift: -0.024,
    hipShift: -0.002,
    head: 0.91,
    torsoLength: 0.94,
    length: { upper_arm: 0.97, lower_arm: 0.93, thigh: 1, shin: 1 },
    girth: { upper_arm: 0.86, lower_arm: 0.87, hand: 0.92, thigh: 0.95, shin: 0.96, foot: 0.96 },
    torso: [
      { height: 0, width: 0.93, depth: 0.94 },
      { height: 0.16, width: 0.92, depth: 0.96 },
      { height: 0.38, width: 0.88, depth: 0.96 },
      { height: 0.56, width: 0.9, depth: 0.95 },
    ],
  },
  female: {
    shoulderShift: -0.05,
    hipShift: -0.004,
    head: 0.89,
    torsoLength: 0.89,
    length: { upper_arm: 0.92, lower_arm: 0.9, thigh: 0.96, shin: 0.97 },
    girth: { upper_arm: 0.66, lower_arm: 0.71, hand: 0.82, thigh: 0.83, shin: 0.79, foot: 0.88 },
    torso: [
      { height: 0, width: 0.91, depth: 0.86 },
      { height: 0.16, width: 0.71, depth: 0.78 },
      { height: 0.38, width: 0.73, depth: 0.88 },
      { height: 0.56, width: 0.8, depth: 0.92 },
    ],
  },
};

const TORSO_PARTS = ["hips", "belly", "chest", "chest"] as const;
/** Hands and feet change less than the limbs they belong to. */
const END_GIRTH_SHARE = 0.35;

export function proportionsOf({ body, build: buildId }: Pick<WornOutfit, "body" | "build">): Proportions {
  const build = buildOf(buildId);
  const typical = PROPORTIONS[body];
  const scaled = <Part extends string>(sizes: Record<Part, number>, share: (part: Part) => number) =>
    Object.fromEntries((Object.entries(sizes) as [Part, number][]).map(([part, size]) => [part, size * share(part)])) as Record<Part, number>;
  return {
    shoulderShift: typical.shoulderShift + build.shoulderShift,
    hipShift: typical.hipShift + build.hipShift,
    head: typical.head * build.head,
    torsoLength: typical.torsoLength * build.length,
    length: scaled(typical.length, () => build.length),
    girth: scaled(typical.girth, (part) => (NEXT_PART[part] ? build.girth : THREE.MathUtils.lerp(1, build.girth, END_GIRTH_SHARE))),
    torso: typical.torso.map(({ height, width, depth }, row) => {
      const share = build[TORSO_PARTS[row]!];
      return { height, width: width * share, depth: depth * share };
    }),
  };
}

function torsoScaleAt(rows: Proportions["torso"], height: number): { width: number; depth: number } {
  const above = rows.findIndex((row) => row.height > height);
  if (above === -1) return rows.at(-1)!;
  if (above === 0) return rows[0]!;
  const [low, high] = [rows[above - 1]!, rows[above]!];
  const share = (height - low.height) / (high.height - low.height);
  return { width: THREE.MathUtils.lerp(low.width, high.width, share), depth: THREE.MathUtils.lerp(low.depth, high.depth, share) };
}

/** Moves the joints of the drawn body to where this body has them. */
export function shapeJoints(drawn: RestJoints, { shoulderShift, hipShift, torsoLength, length, girth }: Proportions): RestJoints {
  const shaped = Object.fromEntries(Object.entries(drawn).map(([name, joint]) => [name, joint.clone()])) as RestJoints;
  const alongTorso = (name: JointName) => shaped[name].sub(drawn.torso).multiplyScalar(torsoLength).add(drawn.torso);
  alongTorso("chest");
  alongTorso("head");
  for (const side of SIDES) {
    const outward = side === "left" ? -1 : 1;
    alongTorso(`upper_arm_${side}`).x = drawn[`upper_arm_${side}`].x + outward * shoulderShift;
    shaped[`thigh_${side}`].x += outward * hipShift;
    for (const part of ["upper_arm", "lower_arm", "thigh", "shin"] as const) {
      const [start, end] = [`${part}_${side}`, `${NEXT_PART[part]!}_${side}`] as const;
      shaped[end].subVectors(drawn[end], drawn[start]).multiplyScalar(length[part]).add(shaped[start]);
    }
    const [fingers, hand] = [`fingers_${side}`, `hand_${side}`] as const;
    shaped[fingers].sub(drawn[hand]).multiplyScalar(girth.hand).add(shaped[hand]);
  }
  return shaped;
}

/** Fits a point on the jacket's body, measured from the hips, to this body. */
export function shapeTorsoPoint(point: THREE.Vector3, { torso, torsoLength }: Proportions): THREE.Vector3 {
  const { width, depth } = torsoScaleAt(torso, point.y);
  const middle = -point.y * TORSO_LEAN;
  return point.set(point.x * width, point.y * torsoLength, middle * torsoLength + (point.z - middle) * depth);
}

/** Fits one drawn part, still in its drawn place, to this body. */
export function shapePart(part: THREE.BufferGeometry, name: JointName, drawn: RestJoints, shaped: RestJoints, proportions: Proportions): void {
  const { head, girth, length } = proportions;
  const position = part.getAttribute("position");
  const point = new THREE.Vector3();
  const [limb, side] = name.split(/_(?=left|right)/) as [LimbPart, "left" | "right"];
  const next = NEXT_PART[limb];
  const along = next ? drawn[`${next}_${side}`].clone().sub(drawn[name]).normalize() : new THREE.Vector3();
  const lengthwise = new THREE.Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    point.fromBufferAttribute(position, vertex).sub(drawn[name]);
    if (name === "torso") shapeTorsoPoint(point, proportions);
    else if (name === "head") point.multiplyScalar(head);
    else {
      lengthwise.copy(along).multiplyScalar(point.dot(along));
      point.sub(lengthwise).multiplyScalar(girth[limb]).addScaledVector(lengthwise, length[limb as LongPart] ?? 1);
    }
    point.add(shaped[name]);
    position.setXYZ(vertex, point.x, point.y, point.z);
  }
  part.computeVertexNormals();
}
