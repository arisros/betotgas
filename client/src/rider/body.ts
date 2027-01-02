import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildOf } from "../content/builds";
import type { Models } from "../content/models";
import type { WornOutfit } from "../content/rider-look";
import { wrapInCloth } from "./cloth";
import { wrapInFace, wrapInHair } from "./face";
import { BONES, KNUCKLE_SLANT, LIMBS, SIDES, type JointName, type LimbName, type LimbPart, type RestJoints, type Side } from "./joints";
import { skinTail } from "./ponytail";
import { proportionsOf, shapeJoints, shapePart } from "./proportions";
import { wrapInSkin } from "./skin";

export interface Layer {
  geometry: THREE.BufferGeometry;
  material: string;
}

/** Everything about a dressed rider that riders in the same clothes share. */
export interface BodyPlan {
  rest: RestJoints;
  /** Skinned to the bones, in the order of `BONES`. */
  limbs: Layer[];
  torso: Layer[];
  /** Measured from its own joint. */
  head: Layer[];
  /** Long hair that hangs out of the helmet, measured from where it is tied. */
  tail: { layers: Layer[]; tie: THREE.Vector3 } | null;
  /** A mesh that wears each material, by the material's name. */
  wornBy: Map<string, { piece: THREE.Object3D; mesh: string }>;
}

/** Changes a body for riders who do something else than ride. */
export type BodyAdapter = (plan: BodyPlan, outfit: WornOutfit) => BodyPlan;

const JOINTS: readonly JointName[] = ["torso", "head", ...LIMBS];
const NEXT_JOINT: Partial<Record<string, string>> = { upper_arm: "lower_arm", lower_arm: "hand", thigh: "shin", shin: "foot" };
/** From the hips to the waist, along the back as it is drawn. */
const WAIST = new THREE.Vector3(0, 0.24, -0.042);
/** Metres above and below the waist over which the jacket folds. */
const WAIST_FOLD = 0.11;
/** How much the jacket's shoulder follows the arm, and the metres from the joint over which that fades. */
const SHOULDER_PULL = 0.5;
const SHOULDER_REACH = [0.05, 0.15] as const;
/** Metres to each side of an elbow or knee over which the cloth bends. The parts are drawn half bent, so it never folds far. */
const JOINT_BEND = { lower_arm: 0.045, shin: 0.06 } as const;
/** Metres along the shin from the ankle. */
const ANKLE_BEND = { from: -0.035, to: 0.055 };
/** From the knuckles down and back to the middle of the grip, which the fingers curl around. */
const GRIP_BELOW_KNUCKLES = 0.037;
const GRIP_BEHIND_KNUCKLES = 0.014;
/** Radians around the grip over which the skin bends from the hand to the fingers. */
const KNUCKLE_BEND = { from: THREE.MathUtils.degToRad(-12), to: THREE.MathUtils.degToRad(32) };
/** The thumb wraps the grip from behind and the fingers from the front. This is where the two meet below it. */
const THUMB_ENDS = THREE.MathUtils.degToRad(-150);
/** Metres behind the wrist. */
const WRIST_BEND = { from: -0.008, to: 0.032 };
const FACING_FORWARD = new THREE.Matrix4().makeRotationY(Math.PI);
const plans = new WeakMap<Models, Map<string, BodyPlan>>();

function pieceOf(models: Models, slot: keyof Models["wardrobe"], name: string): THREE.Object3D {
  const piece = models.wardrobe[slot].get(name);
  if (!piece) throw new Error(`There is no ${slot} called ${name}`);
  return piece;
}

type BoneShares = (point: THREE.Vector3) => readonly (readonly [bone: JointName, share: number])[];

function skinTo(part: THREE.BufferGeometry, sharesAt: BoneShares): void {
  const position = part.getAttribute("position");
  const bones = new Uint8Array(position.count * 4);
  const weights = new Float32Array(position.count * 4);
  const point = new THREE.Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    const shares = sharesAt(point.fromBufferAttribute(position, vertex));
    bones.set(shares.map(([bone]) => BONES.indexOf(bone)), vertex * 4);
    weights.set(shares.map(([, share]) => share), vertex * 4);
  }
  part.setAttribute("skinIndex", new THREE.Uint8BufferAttribute(bones, 4));
  part.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
}

/** Bends like skin at the wrist and at the knuckles, so the hand stays in one piece. */
function handShares(side: Side, rest: RestJoints): BoneShares {
  const [wrist, knuckles] = [rest[`hand_${side}`], rest[`fingers_${side}`]];
  const hasFingers = !knuckles.equals(wrist);
  return ({ x, y, z }) => {
    const back = knuckles.z + KNUCKLE_SLANT * (Math.abs(x) - Math.abs(knuckles.x)) + GRIP_BEHIND_KNUCKLES;
    const around = Math.atan2(back - z, y - knuckles.y + GRIP_BELOW_KNUCKLES);
    const fromBehind = around < THUMB_ENDS ? around + 2 * Math.PI : around;
    const fingers = hasFingers ? THREE.MathUtils.smoothstep(fromBehind, KNUCKLE_BEND.from, KNUCKLE_BEND.to) : 0;
    const arm = THREE.MathUtils.smoothstep(z - wrist.z, WRIST_BEND.from, WRIST_BEND.to);
    return [[`lower_arm_${side}`, arm], [`fingers_${side}`, (1 - arm) * fingers], [`hand_${side}`, (1 - arm) * (1 - fingers)]];
  };
}

/** The shaft of a boot goes along with the shin, and the boot bends at the ankle. */
function bootShares(side: Side, rest: RestJoints): BoneShares {
  const [knee, ankle] = [rest[`shin_${side}`], rest[`foot_${side}`]];
  const upShin = knee.clone().sub(ankle).normalize();
  const fromAnkle = new THREE.Vector3();
  return (point) => {
    const shaft = THREE.MathUtils.smoothstep(fromAnkle.subVectors(point, ankle).dot(upShin), ANKLE_BEND.from, ANKLE_BEND.to);
    return [[`foot_${side}`, 1 - shaft], [`shin_${side}`, shaft]];
  };
}

/** Lets a limb bend like cloth over an elbow or knee, where two stiff parts would break like a stick. */
function limbShares(name: LimbName, rest: RestJoints): BoneShares {
  const [limb, side] = name.split(/_(?=left|right)/) as [LimbPart, Side];
  const [upper, middle, end] = limb === "thigh" || limb === "shin" ? (["thigh", "shin", "foot"] as const) : (["upper_arm", "lower_arm", "hand"] as const);
  if (limb === "foot") return bootShares(side, rest);
  const [start, joint, tip] = [rest[`${upper}_${side}`], rest[`${middle}_${side}`], rest[`${end}_${side}`]];
  const onwards = joint.clone().sub(start).normalize().add(tip.clone().sub(joint).normalize()).normalize();
  const reach = JOINT_BEND[middle];
  const fromJoint = new THREE.Vector3();
  return (point) => {
    const past = THREE.MathUtils.smoothstep(fromJoint.subVectors(point, joint).dot(onwards), -reach, reach);
    return [[`${upper}_${side}`, 1 - past], [`${middle}_${side}`, past]];
  };
}

/** The way the cloth runs along a part. */
function axisOf(name: JointName, rest: RestJoints): THREE.Vector3 {
  const next = NEXT_JOINT[name.replace(/_(left|right)$/, "")];
  if (!next) return new THREE.Vector3(0, 1, 0);
  const end = rest[name.replace(/^.*(?=_(left|right)$)/, next) as JointName];
  return end.clone().sub(rest[name]).normalize();
}

function planBody(models: Models, outfit: WornOutfit): BodyPlan {
  const pieces = [
    models.rider,
    pieceOf(models, "jacket", outfit.jacket),
    pieceOf(models, "helmet", outfit.helmet),
    pieceOf(models, "gloves", outfit.gloves),
  ];
  const hair = outfit.hair ? pieceOf(models, "hair", outfit.hair) : null;
  hair?.updateMatrixWorld(true);
  const worn = {} as Record<JointName, { piece: THREE.Object3D; group: THREE.Object3D }[]>;
  const drawn = {} as RestJoints;
  for (const piece of pieces) piece.updateMatrixWorld(true);
  for (const name of JOINTS) {
    // The last piece with this group wins, so a rain suit can cover the trousers.
    const piece = pieces.findLast((candidate) => candidate.getObjectByName(name));
    if (!piece) throw new Error(`No part of the ${outfit.id} outfit has a ${name} group`);
    const group = piece.getObjectByName(name)!;
    worn[name] = [{ piece, group }];
    const lock = hair?.getObjectByName(name);
    if (hair && lock) worn[name].push({ piece: hair, group: lock });
    const face = name === "head" && piece !== models.rider && models.rider.getObjectByName(name);
    if (face) worn[name].push({ piece: models.rider, group: face });
    drawn[name] = new THREE.Vector3().setFromMatrixPosition(group.matrixWorld).applyMatrix4(FACING_FORWARD);
  }
  drawn.chest = drawn.torso.clone().add(WAIST);
  for (const side of SIDES) {
    const fingers = worn[`hand_${side}`][0]!.group.getObjectByName(`fingers_${side}`);
    drawn[`fingers_${side}`] = fingers
      ? new THREE.Vector3().setFromMatrixPosition(fingers.matrixWorld).applyMatrix4(FACING_FORWARD)
      : drawn[`hand_${side}`].clone();
  }
  const proportions = proportionsOf(outfit);
  const rest = shapeJoints(drawn, proportions);
  const chestShares: BoneShares = ({ y }) => {
    const chest = THREE.MathUtils.smoothstep(y - rest.chest.y, -WAIST_FOLD, WAIST_FOLD);
    return [["torso", 1 - chest], ["chest", chest]];
  };
  const jacketShares: BoneShares = (point) => {
    const side = point.x < 0 ? "left" : "right";
    const pull = SHOULDER_PULL * (1 - THREE.MathUtils.smoothstep(point.distanceTo(rest[`upper_arm_${side}`]), ...SHOULDER_REACH));
    return [...chestShares(point).map(([bone, share]) => [bone, share * (1 - pull)] as const), [`upper_arm_${side}`, pull]];
  };
  const wristOf = (name: JointName) => {
    const side = SIDES.find((candidate) => name === `lower_arm_${candidate}` || name === `hand_${candidate}`);
    return side && rest[`hand_${side}`];
  };

  const wornBy: BodyPlan["wornBy"] = new Map();
  const layersOf = (names: readonly JointName[], place: (part: THREE.BufferGeometry, name: JointName) => void, isWanted = (_: THREE.Object3D) => true): Layer[] => {
    const byMaterial = new Map<string, THREE.BufferGeometry[]>();
    for (const name of names) for (const { piece, group } of worn[name]) {
      group.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || !isWanted(node)) return;
        const drawnPart: THREE.BufferGeometry = node.geometry.clone();
        drawnPart.applyMatrix4(node.matrixWorld).applyMatrix4(FACING_FORWARD);
        shapePart(drawnPart, name, drawn, rest, proportions);
        const material: string = node.material.name;
        const part = material === "hair" ? wrapInHair(drawnPart, rest[name]) : material === "face" ? wrapInFace(drawnPart, rest[name], proportions.head, node.name === "ears")
          : material === "skin" ? wrapInSkin(drawnPart, wristOf(name)) : wrapInCloth(drawnPart, rest[name], axisOf(name, rest));
        place(part, name);
        if (!wornBy.has(material)) wornBy.set(material, { piece, mesh: node.name });
        byMaterial.set(material, [...(byMaterial.get(material) ?? []), part]);
      });
    }
    return [...byMaterial].map(([material, parts]) => ({ geometry: mergeGeometries(parts), material }));
  };
  const fromJoint = (part: THREE.BufferGeometry, name: JointName) => part.translate(-rest[name].x, -rest[name].y, -rest[name].z);
  const tailGroup = hair?.getObjectByName("tail");
  const isOfTail = (node: THREE.Object3D): boolean => node === tailGroup || (node.parent !== null && isOfTail(node.parent));
  const tie = tailGroup && new THREE.Vector3().setFromMatrixPosition(tailGroup.matrixWorld).applyMatrix4(FACING_FORWARD)
    .sub(drawn.head).multiplyScalar(proportions.head);
  return {
    rest,
    limbs: layersOf(LIMBS, (part, name) => {
      const side = SIDES.find((candidate) => name === `hand_${candidate}`);
      skinTo(part, side ? handShares(side, rest) : limbShares(name as LimbName, rest));
    }),
    torso: layersOf(["torso"], (part) => skinTo(part, jacketShares)),
    head: layersOf(["head"], fromJoint, (node) => !isOfTail(node)),
    tail: tie ? { layers: layersOf(["head"], (part, name) => skinTail(fromJoint(part, name).translate(-tie.x, -tie.y, -tie.z)), isOfTail), tie } : null,
    wornBy,
  };
}

/** Dresses a body. The parts become one geometry per material, so a rider costs few draw calls. */
export function bodyPlanOf(models: Models, outfit: WornOutfit, adapt?: BodyAdapter): BodyPlan {
  const known = plans.get(models) ?? new Map<string, BodyPlan>();
  plans.set(models, known);
  const key = [outfit.body, buildOf(outfit.build).id, outfit.jacket, outfit.helmet, outfit.gloves, outfit.hair, !!adapt].join();
  let plan = known.get(key) ?? planBody(models, outfit);
  if (adapt && !known.has(key)) plan = adapt(plan, outfit);
  known.set(key, plan);
  return plan;
}
