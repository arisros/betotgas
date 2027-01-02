import * as THREE from "three";
import { dressedForWalking, drape, partAt } from "./drape";
import type { BodyAdapter } from "./body";
import { KNUCKLE_SLANT, SIDES, type RestJoints } from "./joints";
import { proportionsOf } from "./proportions";
import type { RiderView } from "./rider-view";
import { emptyShapes, setShapes } from "./shapes";
import type { Stance } from "./stances";

/** How far open a hand is that hangs loosely. */
const LOOSE = 0.35;
/** From the knuckles to the middle of the grip that the hand was drawn around. */
const GRIP = { below: 0.037, behind: 0.014 };
/** Metres from the middle of the grip to the middle of a finger, by the degrees around it. */
const FINGER_PATH = [[-22, 0.036], [8, 0.0395], [36, 0.0425], [64, 0.0435], [92, 0.039], [122, 0.0357], [156, 0.0333], [190, 0.0316], [215, 0.031]] as const;
const THUMB_PATH = [[40, 0.041], [66, 0.0375], [84, 0.036], [101, 0.035], [117, 0.034], [137, 0.0325], [150, 0.032]] as const;
/** Degrees around the grip from which the fingers and the thumb straighten. */
const FINGERS_FROM = 12;
const THUMB_FROM = 62;
/** Only what lies this close to the inner end of the grip is the thumb, in metres from the middle of the body and from the grip. */
const THUMB_PLACE = { within: 0.279, without: 0.291, near: 0.046, far: 0.06, end: 0.2745 };
/** Metres from the middle of the body to the wrist, as the hand was drawn. */
const WRIST_ASIDE = 0.315;
const UNDER_GRIP = THREE.MathUtils.degToRad(-100);
/** Along the grip a straight finger would be longer than a real one. */
const FINGER_LENGTH = 0.84;
/** The share of the grip's curl that is left, in a hand that hangs and in one that is held open. */
const CURLS = [{ fingers: 0.36, thumb: 0.55 }, { fingers: 0.05, thumb: 0.15 }] as const;

interface Straightened {
  ahead: number;
  up: number;
  /** Radians the skin turns. */
  turn: number;
}

/** Unrolls a path around the grip, for a point at `around` radians and `out` metres from the middle of the grip. */
function unroll(path: readonly (readonly [number, number])[], fromDegrees: number, curl: number, around: number, out: number): Straightened {
  const radiusAt = (angle: number) => {
    const degrees = THREE.MathUtils.radToDeg(angle);
    const next = Math.max(path.findIndex(([at]) => at > degrees), 1);
    const [[low, near], [high, far]] = [path[next - 1]!, path[next]!];
    return THREE.MathUtils.lerp(near, far, THREE.MathUtils.clamp((degrees - low) / (high - low), 0, 1));
  };
  const from = THREE.MathUtils.degToRad(fromDegrees);
  const steps = 24;
  const step = (around - from) / steps;
  let ahead = Math.sin(from) * radiusAt(from);
  let up = Math.cos(from) * radiusAt(from);
  let facing = from;
  for (let index = 0; index < steps; index++) {
    facing = from + (index + 0.5) * step * curl;
    const metres = radiusAt(from + (index + 0.5) * step) * step * FINGER_LENGTH;
    ahead += Math.cos(facing) * metres;
    up -= Math.sin(facing) * metres;
  }
  facing = from + (around - from) * curl;
  const above = out - radiusAt(around);
  return { ahead: ahead + Math.sin(facing) * above, up: up + Math.cos(facing) * above, turn: around - facing };
}

/** Two more shapes of each hand, from the grip it was drawn around: hanging loosely and held open. */
function addOpenHands(part: THREE.BufferGeometry, rest: RestJoints, girth: number): void {
  const position = part.getAttribute("position");
  const normal = part.getAttribute("normal");
  const bones = part.getAttribute("skinIndex");
  const shapes = emptyShapes(position.count);
  const point = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const turned = new THREE.Vector3();
  const across = new THREE.Vector3(1, 0, 0);
  for (let vertex = 0; vertex < position.count; vertex++) {
    const side = SIDES.find((candidate) => partAt(bones, vertex) === `hand_${candidate}`);
    if (!side) continue;
    const wrist = rest[`hand_${side}`];
    const knuckles = offset.subVectors(rest[`fingers_${side}`], wrist).divideScalar(girth);
    point.fromBufferAttribute(position, vertex).sub(wrist).divideScalar(girth);
    const fromMiddle = Math.abs(point.x + Math.sign(wrist.x) * WRIST_ASIDE);
    const gripY = knuckles.y - GRIP.below;
    const gripZ = knuckles.z + KNUCKLE_SLANT * (fromMiddle - WRIST_ASIDE - Math.sign(wrist.x) * knuckles.x) + GRIP.behind;
    const out = Math.hypot(point.y - gripY, gripZ - point.z);
    const angle = Math.atan2(gripZ - point.z, point.y - gripY);
    const { within, without, near, far } = THUMB_PLACE;
    // Below the grip the thumb ends where the first finger begins.
    const isBehind = angle < 0 && (angle > UNDER_GRIP || fromMiddle < THUMB_PLACE.end);
    const thumb = isBehind ? (1 - THREE.MathUtils.smoothstep(fromMiddle, within, without)) * (1 - THREE.MathUtils.smoothstep(out, near, far)) : 0;
    const fingers = angle < UNDER_GRIP ? angle + 2 * Math.PI : angle;
    const isFinger = thumb === 0 && !isBehind && fingers > THREE.MathUtils.degToRad(FINGERS_FROM) && out < 0.06;
    const isThumb = thumb > 0 && -angle > THREE.MathUtils.degToRad(THUMB_FROM);
    if (!isFinger && !isThumb) continue;
    facing.fromBufferAttribute(normal, vertex);
    CURLS.forEach((curl, index) => {
      // The thumb goes round the other way, so it is the mirror picture of a finger.
      const way = isThumb ? -1 : 1;
      const { ahead, up, turn } = isThumb
        ? unroll(THUMB_PATH, THUMB_FROM, curl.thumb, -angle, out) : unroll(FINGER_PATH, FINGERS_FROM, curl.fingers, fingers, out);
      const share = isThumb ? thumb : 1;
      const shape = shapes[(side === "left" ? 0 : 2) + index]!;
      shape.position.set([0, (gripY + up - point.y) * girth * share, (gripZ - way * ahead - point.z) * girth * share], vertex * 3);
      turned.copy(facing).applyAxisAngle(across, way * turn * share).sub(facing).toArray(shape.normal, vertex * 3);
    });
  }
  setShapes(part, shapes);
}

/** Makes a body for a rider off the bike, whose clothes bend with the arms and whose hands let go of the grip. */
export const onFoot: BodyAdapter = (plan, outfit) => {
  const { girth } = proportionsOf(outfit);
  const draped = drape(plan);
  for (const { geometry } of draped.limbs) addOpenHands(geometry, plan.rest, girth.hand);
  return draped;
};

/** Shows a rider who was made with `onFoot`. */
export function standOnFoot(view: RiderView, stance: Stance): void {
  dressedForWalking(view);
  view.stand(stance);
  const { left, right } = view.raisedShoulders;
  const hands = [stance.left.open, stance.right.open].flatMap((open) => {
    const flat = Math.max((open - LOOSE) / (1 - LOOSE), 0);
    return [Math.min(open / LOOSE, 1) * (1 - flat), flat];
  });
  for (const shapes of view.shapes) [...hands, left, right].forEach((share, index) => (shapes[index] = share));
}
