import * as THREE from "three";
import type { BodyPlan, Layer } from "./body";
import { BONES, SHOULDER_LIFT, SIDES, type JointName, type RestJoints, type Side } from "./joints";
import type { RiderView } from "./rider-view";
import { emptyShapes, setShapes, SHOULDER_SHAPE } from "./shapes";

/** Metres along the upper arm from its joint over which the cloth goes from the chest to the arm. */
const SHOULDER_BEND = { from: -0.03, to: 0.1 };
/** Metres from the middle of the arm within which the jacket follows it. */
const SLEEVE = { within: 0.078, without: 0.135 };
/** Metres along the arm over which the side of the chest lets go of it. */
const ARMPIT = { from: 0, to: 0.085 };
/** Metres before and after an elbow or a knee over which a sleeve or a leg bends. */
const ELBOW_BEND = 0.055;
const KNEE_BEND = 0.075;
/** Metres from the joint over which the jacket goes up with the shoulder. */
const JACKET_REACH = [0.05, 0.17] as const;
/** The top of a raised arm is this much thicker, by the metres along it. */
const SWELL = { metres: 0.014, from: -0.03, most: 0.05, to: 0.17 };
/** Metres around the line where a sleeve meets the chest over which the light on them melts together. */
const MELT = { from: 0.008, to: 0.05, spread: 0.02 };
const MELT_REACH = 0.2;

/** The hem goes around the hips of a rider who stands: its shares of the drawn width and depth, by metres above the hips. */
const HEM = { wide: 1.17, deep: 1.16, from: 0.16, to: 0 };
/** The trousers were drawn for a seat. Their top is this share as thick inside the jacket, by metres along the thigh. */
const TROUSER_TOP = { share: 0.8, from: 0.05, to: 0.2 };

const { smoothstep } = THREE.MathUtils;
const indexOf = (name: JointName) => BONES.indexOf(name);

/** The part that a corner of the clothes was drawn for. A hand comes third, after the arm and the fingers it bends with. */
export function partAt(bones: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number): JointName {
  const third = BONES[bones.getZ(vertex)]!;
  return third.startsWith("hand") ? third : BONES[bones.getX(vertex)]!;
}

/** Splits every triangle into four, so the cloth can bend between the corners it was drawn with. */
function refine(geometry: THREE.BufferGeometry, isRefined: (vertex: number) => boolean): THREE.BufferGeometry {
  const names = Object.keys(geometry.attributes);
  const values = names.map((name) => Array.from(geometry.getAttribute(name).array as ArrayLike<number>));
  const sizes = names.map((name) => geometry.getAttribute(name).itemSize);
  const normals = values[names.indexOf("normal")]!;
  const normal = new THREE.Vector3();
  let count = geometry.getAttribute("position").count;
  const halves = new Map<string, number>();
  const half = (from: number, to: number): number => {
    const key = from < to ? `${from}_${to}` : `${to}_${from}`;
    const known = halves.get(key);
    if (known !== undefined) return known;
    values.forEach((list, attribute) => {
      const size = sizes[attribute]!;
      const isBone = names[attribute]!.startsWith("skin");
      for (let part = 0; part < size; part++) {
        const [first, second] = [list[from * size + part]!, list[to * size + part]!];
        list.push(isBone ? first : (first + second) / 2);
      }
    });
    normal.fromArray(normals, count * 3).normalize().toArray(normals, count * 3);
    halves.set(key, count);
    return count++;
  };
  const index = geometry.getIndex()!;
  const split: number[] = [];
  for (let corner = 0; corner < index.count; corner += 3) {
    const [x, y, z] = [index.getX(corner), index.getX(corner + 1), index.getX(corner + 2)];
    if (!isRefined(x)) {
      split.push(x, y, z);
      continue;
    }
    const [xy, yz, zx] = [half(x, y), half(y, z), half(z, x)];
    split.push(x, xy, zx, xy, y, yz, zx, yz, z, xy, yz, zx);
  }
  const refined = new THREE.BufferGeometry();
  names.forEach((name, attribute) => {
    const Kind = name === "skinIndex" ? THREE.Uint8BufferAttribute : THREE.Float32BufferAttribute;
    refined.setAttribute(name, new Kind(values[attribute]!, sizes[attribute]!));
  });
  refined.setIndex(split);
  return refined;
}

interface Limb {
  joint: THREE.Vector3;
  along: THREE.Vector3;
}

function limbOf(rest: RestJoints, from: JointName, to: JointName): Limb {
  return { joint: rest[from], along: rest[to].clone().sub(rest[from]).normalize() };
}

/** How much a point moves with the lower of two limbs, across the middle of the joint between them. */
function pastJoint(point: THREE.Vector3, upper: Limb, lower: Limb, reach: number): number {
  const across = upper.along.clone().add(lower.along).normalize();
  return smoothstep(across.dot(point.clone().sub(lower.joint)), -reach, reach);
}

/** Lets the cloth of the chest, the sleeve and the trousers bend as one, wherever a part of it was drawn. */
function bend({ geometry }: Layer, rest: RestJoints, isTorso: boolean): void {
  const position = geometry.getAttribute("position");
  const [bones, weights] = [geometry.getAttribute("skinIndex"), geometry.getAttribute("skinWeight")];
  const shapes = emptyShapes(position.count);
  const folds = new Float32Array(position.count * 3);
  const [point, aside] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let vertex = 0; vertex < position.count; vertex++) {
    point.fromBufferAttribute(position, vertex);
    const name = partAt(bones, vertex);
    const side: Side = isTorso ? (point.x < 0 ? "left" : "right") : name.endsWith("left") ? "left" : "right";
    const upperArm = limbOf(rest, `upper_arm_${side}`, `lower_arm_${side}`);
    const metres = aside.subVectors(point, upperArm.joint).dot(upperArm.along);
    aside.addScaledVector(upperArm.along, -metres);
    if (isTorso || name.startsWith("upper_arm") || name.startsWith("lower_arm")) {
      const near = isTorso ? (1 - smoothstep(aside.length(), SLEEVE.within, SLEEVE.without)) * (1 - smoothstep(metres, ARMPIT.from, ARMPIT.to)) : 1;
      const arm = smoothstep(metres, SHOULDER_BEND.from, SHOULDER_BEND.to) * near;
      const lower = isTorso ? 0 : pastJoint(point, upperArm, limbOf(rest, `lower_arm_${side}`, `hand_${side}`), ELBOW_BEND);
      const waist = isTorso ? smoothstep(point.y - rest.chest.y, -0.11, 0.11) : 1;
      bones.setXYZW(vertex, indexOf(`upper_arm_${side}`), indexOf("chest"), indexOf(`lower_arm_${side}`), indexOf("torso"));
      weights.setXYZW(vertex, arm * (1 - lower), (1 - arm) * waist, arm * lower, (1 - arm) * (1 - waist));
      const shape = shapes[SHOULDER_SHAPE[side]]!.position;
      const swell = near * smoothstep(metres, SWELL.from, SWELL.most) * (1 - smoothstep(metres, SWELL.most, SWELL.to));
      const lift = (1 - arm) * (1 - smoothstep(point.distanceTo(upperArm.joint), ...JACKET_REACH));
      aside.normalize();
      folds.set([metres, aside.y, aside.z], vertex * 3);
      aside.multiplyScalar(SWELL.metres * swell);
      const outward = side === "left" ? -1 : 1;
      shape.set([aside.x + outward * SHOULDER_LIFT.x * lift, aside.y + SHOULDER_LIFT.y * lift, aside.z + SHOULDER_LIFT.z * lift], vertex * 3);
    } else if (name.startsWith("thigh") || name.startsWith("shin")) {
      const [thigh, shin] = [limbOf(rest, `thigh_${side}`, `shin_${side}`), limbOf(rest, `shin_${side}`, `foot_${side}`)];
      const lower = pastJoint(point, thigh, shin, KNEE_BEND);
      bones.setXYZW(vertex, indexOf(`thigh_${side}`), indexOf(`shin_${side}`), 0, 0);
      weights.setXYZW(vertex, 1 - lower, lower, 0, 0);
      const along = aside.subVectors(point, thigh.joint).dot(thigh.along);
      aside.addScaledVector(thigh.along, -along).normalize();
      folds.set([along, aside.y, aside.z], vertex * 3);
    }
  }
  geometry.setAttribute("fold", new THREE.Float32BufferAttribute(folds, 3));
  setShapes(geometry, shapes);
}

/** Puts the top of the trousers inside the hem of the jacket, where a seated rider has them side by side. */
function tuckIn(geometry: THREE.BufferGeometry, rest: RestJoints, isTorso: boolean): void {
  const [position, bones] = [geometry.getAttribute("position"), geometry.getAttribute("skinIndex")];
  const point = new THREE.Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    point.fromBufferAttribute(position, vertex);
    const name = partAt(bones, vertex);
    if (isTorso) {
      const low = 1 - smoothstep(point.y - rest.torso.y, HEM.to, HEM.from);
      point.x *= 1 + (HEM.wide - 1) * low;
      point.z = rest.torso.z + (point.z - rest.torso.z) * (1 + (HEM.deep - 1) * low);
    } else if (name.startsWith("thigh")) {
      const side = name.endsWith("left") ? "left" : "right";
      const { joint, along } = limbOf(rest, `thigh_${side}`, `shin_${side}`);
      const metres = point.clone().sub(joint).dot(along);
      const middle = joint.clone().addScaledVector(along, metres);
      point.sub(middle).multiplyScalar(THREE.MathUtils.lerp(TROUSER_TOP.share, 1, smoothstep(metres, TROUSER_TOP.from, TROUSER_TOP.to))).add(middle);
    } else continue;
    position.setXYZ(vertex, point.x, point.y, point.z);
  }
}

interface SurfacePoint {
  geometry: THREE.BufferGeometry;
  vertex: number;
  at: THREE.Vector3;
  normal: THREE.Vector3;
  isInside: boolean;
}

/** Shades the corner where a sleeve goes into the chest as if it were round, so the two look like one piece of cloth. */
function melt(sleeves: SurfacePoint[], chest: SurfacePoint[]): void {
  const nearest = (point: SurfacePoint, others: readonly SurfacePoint[]) => {
    let [found, best] = [others[0]!, Infinity];
    for (const other of others) {
      const distance = other.at.distanceToSquared(point.at);
      if (distance < best) [found, best] = [other, distance];
    }
    return found;
  };
  for (const [points, others] of [[sleeves, chest], [chest, sleeves]] as const) {
    for (const point of points) {
      const other = nearest(point, others);
      point.isInside = point.at.clone().sub(other.at).dot(other.normal) < -0.003;
    }
  }
  const outside = { sleeves: sleeves.filter(({ isInside }) => !isInside), chest: chest.filter(({ isInside }) => !isInside) };
  if (outside.sleeves.length === 0 || outside.chest.length === 0) return;
  const normal = new THREE.Vector3();
  for (const [points, others] of [[sleeves, outside.chest], [chest, outside.sleeves]] as const) {
    for (const point of points) {
      const share = 1 - smoothstep(nearest(point, others).at.distanceTo(point.at), MELT.from, MELT.to);
      if (share === 0) continue;
      normal.set(0, 0, 0);
      for (const side of [outside.sleeves, outside.chest]) for (const near of side) {
        const distance = near.at.distanceToSquared(point.at);
        if (distance < 0.004) normal.addScaledVector(near.normal, Math.exp(-distance / (2 * MELT.spread ** 2)));
      }
      normal.normalize();
      normal.multiplyScalar(share).addScaledVector(point.normal, 1 - share).normalize();
      point.geometry.getAttribute("normal").setXYZ(point.vertex, normal.x, normal.y, normal.z);
    }
  }
}

function pointsNear(layers: readonly Layer[], joint: THREE.Vector3, isPart: (bone: JointName) => boolean): SurfacePoint[] {
  return layers.flatMap(({ geometry }) => {
    const [position, normal, bones] = [geometry.getAttribute("position"), geometry.getAttribute("normal"), geometry.getAttribute("skinIndex")];
    const points: SurfacePoint[] = [];
    for (let vertex = 0; vertex < position.count; vertex++) {
      const at = new THREE.Vector3().fromBufferAttribute(position, vertex);
      if (at.distanceTo(joint) > MELT_REACH || !isPart(partAt(bones, vertex))) continue;
      points.push({ geometry, vertex, at, normal: new THREE.Vector3().fromBufferAttribute(normal, vertex), isInside: false });
    }
    return points;
  });
}

const BENDS = /^(upper_arm|lower_arm|thigh|shin)/;

/** Turns a body of stiff parts into one that bends like cloth. */
export function drape(plan: BodyPlan): BodyPlan {
  const { rest } = plan;
  const refined = (layers: readonly Layer[], isTorso: boolean): Layer[] => layers.map(({ geometry, material }) => {
    const bones = geometry.getAttribute("skinIndex");
    return { geometry: refine(geometry, (vertex) => isTorso || BENDS.test(partAt(bones, vertex))), material };
  });
  const [limbs, torso] = [refined(plan.limbs, false), refined(plan.torso, true)];
  for (const { geometry } of limbs) tuckIn(geometry, rest, false);
  for (const { geometry } of torso) tuckIn(geometry, rest, true);
  for (const side of SIDES) {
    const joint = rest[`upper_arm_${side}`];
    melt(pointsNear(limbs, joint, (bone) => bone === `upper_arm_${side}`), pointsNear(torso, joint, () => true));
  }
  for (const layer of limbs) bend(layer, rest, false);
  for (const layer of torso) bend(layer, rest, true);
  return { ...plan, limbs, torso };
}

/** Metres between two folds, and how steep they get. */
const FOLDS = { between: 0.034, steepness: 0.007 };
const time = { value: 0 };
const dressed = new WeakSet<RiderView>();

/** The cloth folds where two bones pull it in different directions, and moves a little in the wind. */
function foldWithBones(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const folding = material.clone();
  const finish = material.onBeforeCompile;
  folding.onBeforeCompile = (shader, renderer) => {
    finish.call(material, shader, renderer);
    shader.uniforms.windTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec3 fold;
        varying vec4 vFold;
        float pulledApart(mat4 one, mat4 other) {
          return 1.0 - (dot(one[0].xyz, other[0].xyz) + dot(one[1].xyz, other[1].xyz) + dot(one[2].xyz, other[2].xyz)) / 3.0;
        }`)
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>
        float pull = skinWeight.x * skinWeight.y * pulledApart(boneMatX, boneMatY) + skinWeight.x * skinWeight.z * pulledApart(boneMatX, boneMatZ);
        vFold = vec4(fold, smoothstep(0.015, 0.16, pull));`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec4 vFold;
        uniform float windTime;
        float foldHeight() {
          float around = atan(vFold.y, vFold.z);
          float along = vFold.x / ${FOLDS.between} + 0.55 * sin(around * 2.0 + 0.7) + 0.3 * sin(around * 5.0);
          float ridge = 0.5 + 0.5 * sin(along * 6.2832);
          float wind = 0.1 * sin(vFold.x * 38.0 + around * 2.0 - windTime * 3.1) * sin(vFold.x * 17.0 - windTime * 1.3);
          return ridge * ridge * vFold.w * (0.65 + 0.35 * sin(around * 3.0 + vFold.x * 40.0)) + wind;
        }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        float folded = foldHeight();
        vec3 acrossX = dFdx(-vViewPosition);
        vec3 acrossY = dFdy(-vViewPosition);
        vec3 toX = cross(acrossY, normal);
        vec3 toY = cross(normal, acrossX);
        float area = dot(acrossX, toX);
        vec3 slope = sign(area) * (dFdx(folded) * toX + dFdy(folded) * toY) * ${FOLDS.steepness};
        normal = normalize(abs(area) * normal - slope);`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        diffuseColor.rgb *= 1.0 - 0.16 * vFold.w * (1.0 - foldHeight());`);
  };
  folding.customProgramCacheKey = () => "folding cloth";
  return folding;
}

/** Gives a rider off the bike cloth that folds, and lets it move on. */
export function dressedForWalking(view: RiderView): void {
  time.value = performance.now() / 1000;
  if (dressed.has(view)) return;
  dressed.add(view);
  view.changeCloth(foldWithBones);
}
