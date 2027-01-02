import * as THREE from "three";
import type { OutfitSpec } from "../content/catalog";
import type { Models } from "../content/models";
import { BARE_SKIN, HATS, type WornOutfit } from "../content/rider-look";
import { finishCloth, finishLeather } from "../content/surfaces";
import type { BodyPoint, Ragdoll, Vector } from "../sim/ride/ragdoll";
import { bodyPlanOf, type BodyAdapter, type BodyPlan, type Layer } from "./body";
import { swingBehindEye } from "./cockpit-arms";
import { makeCloth, makeSarong } from "./cloth";
import { makeFace, makeHair } from "./face";
import { BONES, Joints, SIDES, type JointName } from "./joints";
import { LimpBody } from "./limp-body";
import type { Posture } from "./poise";
import { Ponytail } from "./ponytail";
import { proportionsOf, shapeTorsoPoint } from "./proportions";
import { makeSkin } from "./skin";
import type { Stance } from "./stances";
import { makeVisorGlass } from "./visor-glass";

const BODY_BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.2);
const BACK_CURVE = 1.1;
const CLOTH: ReadonlySet<string> = new Set(["jacket", "fabric", "denim"]);
const LEATHER: ReadonlySet<string> = new Set(["leather", "boot", "boot_trim"]);
/** The rest of a head lies inside this outline, so drawing it again for the shadow is wasted. */
const SHADOW_OF_THE_HEAD: ReadonlySet<string> = new Set(["helmet", "paint", "hair"]);
/** What stays on a head without its helmet. */
const HEAD_ITSELF: ReadonlySet<string> = new Set(["face", "skin", "hair"]);
/** Measured from the neck of the seated body, so shorter riders see the road from lower down. */
const SEATED_EYE = new THREE.Vector3(0, -0.015, 0.075);
const STANDING_EYE = new THREE.Vector3(0, 0.205, -0.155);
/** Measured from the head of a rider who leans far ahead, and far enough back to keep the bars in view. */
const LEANING_EYE = new THREE.Vector3(0, 0.05, 0.165);
const PRINT_PLACE = new THREE.Vector3(0, 0.385, 0.093);
/** Metres the helmet sits above its joint, or the round back of a jacket cuts into its rim. */
const HELMET_CLEARS_COLLAR = 0.045;
/** Less than the whole way, so the dashboard stays in view in a bend. */
const EYE_FOLLOWS_HEAD = 0.5;

/** Where the bike wants the rider, in the bike's own frame. Hands are on the grips and feet are soles on the board. */
export interface RiderPose {
  leftHand: THREE.Vector3;
  rightHand: THREE.Vector3;
  leftFoot: THREE.Vector3;
  rightFoot: THREE.Vector3;
  /** 0 is seated, 1 is up on the pegs. */
  standing: number;
  /** Stands straight up, as on the flat floor of a scooter. */
  standsUpright?: boolean;
  /** Metres the seat is lower than the one the body was drawn on. */
  seatDrop?: number;
  /** Radians the seated rider leans further ahead. */
  leansAhead?: number;
  /** Radians both hands turn their thumbs up. */
  gripRoll?: number;
  /** Where the feet get lowest on turning pedals, so the hips stay still above them. */
  lowestFoot?: { y: number; z: number };
  /** From 0 with both hands on the bars to 1 for a rider who stands upright and aims along the road. */
  aim?: number;
  /** Radians the bike leans, positive to the right. */
  lean: number;
  /** Radians the head turns towards the bend ahead, positive to the right. */
  look: number;
  /** Left out, the hands and feet rest. */
  hold?: ControlHold;
  /** Left out, the back stays as it was drawn and the hips stay in place. */
  posture?: Posture;
}

/** What the hands and feet do with the controls. */
export interface ControlHold {
  /** 0 is around the grip, 1 is out on the lever. */
  leftFingers: number;
  rightFingers: number;
  /** 0 is shut, 1 is wide open. */
  throttle: number;
  /** Radians the toes are up. */
  leftToe: number;
  rightToe: number;
}

/** From one joint to the next, and the metres from that line to the skin. */
const LIMB_SHAPES: readonly (readonly [from: JointName, to: JointName, radius: number])[] = [
  ["torso", "chest", 0.15], ["chest", "head", 0.14],
  ...SIDES.flatMap((side) => [
    [`thigh_${side}`, `shin_${side}`, 0.08], [`shin_${side}`, `foot_${side}`, 0.055],
    [`upper_arm_${side}`, `lower_arm_${side}`, 0.055], [`lower_arm_${side}`, `hand_${side}`, 0.045],
  ] as const),
];
const STILL_AIR = {};
const HEAD_RADIUS = 0.13;
const HEAD_MIDDLE = new THREE.Vector3(0, 0.12, 0);
export const LIMB_CAPSULES = LIMB_SHAPES.length + 1;

function jacketPrint(): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff6dc";
  context.textAlign = "center";
  context.font = "italic 800 78px 'Barlow Condensed', sans-serif";
  context.fillText("BETOT", 128, 60, 232);
  context.fillText("GAS", 128, 122);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const geometry = new THREE.PlaneGeometry(0.24, 0.12, 8, 1);
  const position = geometry.getAttribute("position");
  for (let vertex = 0; vertex < position.count; vertex++) position.setZ(vertex, -BACK_CURVE * position.getX(vertex) ** 2);
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false }));
}

let sharedPrint: THREE.Mesh | undefined;

/** The rider, placed in the bike's own frame: 0 is the ground between the wheels, and the front is -Z. */
export class RiderView {
  readonly root = new THREE.Group();
  private readonly eye = new THREE.Object3D();
  /** Metres the cockpit view moves the eyes back. */
  eyesBack = 0;
  private readonly neck: THREE.Vector3;
  private readonly joints: Joints;
  private readonly head = new THREE.Group();
  private readonly headLift = new THREE.Vector3();
  private readonly headMiddle = new THREE.Vector3();
  private readonly bones = BONES.map(() => new THREE.Bone());
  private readonly skeleton: THREE.Skeleton;
  private readonly clothes: THREE.Material[] = [];
  private readonly skinned: THREE.SkinnedMesh[] = [];
  /** The head and torso, which would block the view from the rider's own eyes. */
  private readonly helmet: THREE.Object3D[] = [];
  /** Made when the helmet first comes off. */
  private crown: THREE.Mesh | null = null;
  private readonly headSize: number;
  private readonly hiddenInCockpit: THREE.Object3D[] = [this.head];
  private readonly tail: Ponytail | null = null;
  private limp: LimpBody | null = null;
  private hairInWind: Pick<Posture, "wind" | "gust"> = STILL_AIR;
  private isCockpit = false;
  /** A rider who gets up after a fall skips the rest of a wave that began on the ground. */
  private mayWave = true;

  constructor(models: Models, outfit: WornOutfit, personalize: (source: THREE.Object3D) => THREE.Object3D, adapt?: BodyAdapter) {
    const plan = bodyPlanOf(models, outfit, adapt);
    const { rest } = plan;
    this.neck = rest.head;
    this.headSize = proportionsOf(outfit).head;
    this.joints = new Joints(rest);
    const materials = this.materialsFor(plan, outfit, personalize);
    for (const { geometry, material } of plan.head) {
      const isStripe = outfit.hasPlainHelmet && material === "paint";
      const mesh = new THREE.Mesh(geometry, materials.get(isStripe ? "helmet" : material));
      mesh.castShadow = SHADOW_OF_THE_HEAD.has(material);
      // The clear shield of a half face lies over the visor.
      if (material === "visor") mesh.renderOrder = -1;
      this.head.add(mesh);
      if (!HATS.has(outfit.helmet) && !HEAD_ITSELF.has(material)) this.helmet.push(mesh);
    }

    if (plan.tail) {
      this.tail = new Ponytail(plan.tail.layers.map(({ geometry, material }) => ({ geometry, material: materials.get(material)! })), plan.tail.tie);
      this.head.add(this.tail.root);
    }

    const hiddenTorso: THREE.Object3D[] = [];
    if (!plan.wornBy.has("sarong")) {
      sharedPrint ??= jacketPrint();
      const print = sharedPrint.clone();
      shapeTorsoPoint(print.position.copy(PRINT_PLACE), proportionsOf(outfit)).add(rest.torso).sub(rest.chest);
      print.rotation.x = -0.26;
      this.bones[BONES.indexOf("chest")]!.add(print);
      hiddenTorso.push(print);
    }

    const inverses = BONES.map((name) => new THREE.Matrix4().makeTranslation(rest[name].clone().negate()));
    this.skeleton = new THREE.Skeleton(this.bones, inverses);
    this.root.add(this.head, this.eye, ...this.bones);
    const addSkinned = ({ geometry, material }: Layer) => {
      const mesh = new THREE.SkinnedMesh(geometry, materials.get(material));
      mesh.castShadow = true;
      mesh.boundingSphere = BODY_BOUNDS;
      this.skinned.push(mesh);
      mesh.bind(this.skeleton, new THREE.Matrix4());
      this.root.add(mesh);
      return mesh;
    };
    plan.limbs.forEach(addSkinned);
    this.hiddenInCockpit.push(...hiddenTorso, ...plan.torso.map(addSkinned));
  }

  update(pose: RiderPose): void {
    this.mayWave ||= !pose.posture?.gesture?.wave;
    this.joints.solve(pose, this.mayWave);
    this.hairInWind = pose.posture ?? STILL_AIR;
    this.showJoints();
    if (pose.leansAhead) this.eye.position.copy(this.joints.position.head).add(LEANING_EYE);
    else if (pose.standsUpright) this.eye.position.copy(this.neck).lerp(this.joints.position.head, pose.standing).add(SEATED_EYE);
    else this.eye.position.lerpVectors(SEATED_EYE, STANDING_EYE, pose.standing).add(this.neck);
    this.eye.position.x = this.joints.position.head.x * EYE_FOLLOWS_HEAD;
    this.hideShoulders();
  }

  /** Shows the rider off the bike. The root is the ground below their hips, and they face -Z. */
  stand(stance: Stance): void {
    this.joints.stand(stance);
    this.showJoints();
  }

  /** Shows the hair that a helmet hides. `createCrown` comes from `crown.ts`, which is left out of the first download. */
  takeOffHelmet(createCrown: (scale: number) => THREE.Mesh): void {
    if (this.helmet.length === 0) return;
    for (const part of this.helmet) part.visible = false;
    if (!this.crown) this.head.add((this.crown = createCrown(this.headSize)));
    this.crown.visible = true;
  }

  putOnHelmet(): void {
    for (const part of this.helmet) part.visible = true;
    if (this.crown) this.crown.visible = false;
  }

  /** The strength of each shape the clothes can change into, one list for every mesh that has them. */
  get shapes(): number[][] {
    return this.skinned.flatMap(({ morphTargetInfluences }) => (morphTargetInfluences?.length ? [morphTargetInfluences] : []));
  }

  /** Replaces the material of everything that is cloth on the body. */
  changeCloth(change: (material: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial): void {
    for (const mesh of this.skinned) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (!CLOTH.has(material.name)) continue;
      mesh.material = change(material);
      this.clothes.push(mesh.material);
    }
  }

  /** How far each shoulder is up on a rider off the bike, from 0 to 1. */
  get raisedShoulders(): Joints["raised"] {
    return this.joints.raised;
  }

  /** Where the right hand holds something, such as a cup. */
  get rightHand(): THREE.Object3D {
    return this.bones[BONES.indexOf("hand_right")]!;
  }

  /** Takes the rider off the bike, and gives where their body is in the world. */
  letGo(): Record<BodyPoint, Vector> {
    this.limp = new LimpBody(this.joints, this.root);
    this.setCulling(false);
    return this.limp.start;
  }

  /** Lays a rider who let go where the ragdoll is. Call after the bike has moved. */
  follow(ragdoll: Ragdoll): void {
    this.limp?.follow((name) => ragdoll.point(name));
    this.showJoints();
  }

  holdOn(): void {
    this.limp = null;
    this.mayWave = false;
    this.setCulling(true);
  }

  /** The bounds of the body are only right on the seat. */
  private setCulling(isCulled: boolean): void {
    for (const mesh of this.skinned) mesh.frustumCulled = isCulled;
  }

  private showJoints(): void {
    const { position, turn } = this.joints;
    this.headLift.set(0, HELMET_CLEARS_COLLAR, 0).applyQuaternion(turn.head);
    this.head.position.copy(position.head).add(this.headLift);
    this.head.quaternion.copy(turn.head);
    this.tail?.hang(turn.head, turn.chest, this.hairInWind);
    BONES.forEach((name, index) => {
      const bone = this.bones[index]!;
      bone.position.copy(position[name]);
      bone.quaternion.copy(turn[name]);
    });
  }

  /** The torso is hidden in the cockpit, so the open end of a sleeve would show in a deep tuck. */
  private hideShoulders(): void {
    if (!this.isCockpit) return;
    for (const side of SIDES) {
      swingBehindEye(this.bones[BONES.indexOf(`upper_arm_${side}`)]!, this.joints.position[`lower_arm_${side}`], this.eye.position.z + this.eyesBack);
    }
  }

  showFromCockpit(isCockpit: boolean): void {
    if (this.isCockpit === isCockpit) return;
    this.isCockpit = isCockpit;
    // A photo is taken between two updates, so the arms have to change at once.
    this.showJoints();
    this.hideShoulders();
    for (const part of this.hiddenInCockpit) part.visible = !isCockpit;
  }

  dispose(): void {
    this.skeleton.dispose();
    this.tail?.dispose();
    for (const material of this.clothes) material.dispose();
  }

  private materialsFor(
    { wornBy }: BodyPlan, { body, colors }: OutfitSpec, personalize: (source: THREE.Object3D) => THREE.Object3D,
  ): Map<string, THREE.Material> {
    const materials = new Map<string, THREE.Material>();
    for (const [name, { piece, mesh }] of wornBy) {
      const worn = personalize(piece.getObjectByName(mesh)!) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      if (CLOTH.has(name)) makeCloth(worn.material);
      if (name === "sarong") makeSarong(worn.material);
      const isSkin = name === "skin" || name === "face";
      const color = isSkin ? colors.skin ?? BARE_SKIN : colors[name as keyof typeof colors];
      const material = color ? worn.material.clone() : worn.material;
      if (color) {
        material.color.set(color);
        this.clothes.push(material);
      }
      // After the colour, because a clone leaves the shader changes behind.
      if (CLOTH.has(name) || name === "sarong") finishCloth(material);
      if (LEATHER.has(name)) finishLeather(material);
      if (name === "skin") makeSkin(material);
      if (name === "face") makeFace(material, body);
      if (name === "hair") makeHair(material);
      if (name === "visor") makeVisorGlass(material);
      materials.set(name, material);
    }
    return materials;
  }

  /** The body as round rods in the bike's own frame: an end and the radius, then the other end and a spare number. */
  writeLimbs(target: Float32Array): void {
    const { position } = this.joints;
    LIMB_SHAPES.forEach(([from, to, radius], index) => {
      position[from].toArray(target, index * 8);
      target[index * 8 + 3] = radius;
      position[to].toArray(target, index * 8 + 4);
    });
    const at = LIMB_SHAPES.length * 8;
    const middle = this.headMiddle.copy(HEAD_MIDDLE).applyQuaternion(this.head.quaternion).add(this.head.position);
    middle.toArray(target, at);
    target[at + 3] = HEAD_RADIUS;
    middle.toArray(target, at + 4);
  }

  /** Where a point on the bike is, seen from the eyes before they move back or lean with the head. */
  fromEyes({ x, y, z }: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3(x, y - this.eye.position.y, z - this.eye.position.z);
  }

  eyePosition(target: THREE.Vector3): THREE.Vector3 {
    target.copy(this.eye.position).z += this.eyesBack;
    return this.root.localToWorld(target);
  }
}
