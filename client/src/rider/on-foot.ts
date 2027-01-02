import * as THREE from "three";
import { dressedForWalking, drape, partAt } from "./drape";
import type { BodyAdapter } from "./body";
import { KNUCKLE_SLANT, SIDES, type RestJoints } from "./joints";
import { proportionsOf } from "./proportions";
import type { RiderView } from "./rider-view";
import { emptyShapes, HAND_SHAPES, handShape, setShapes, type HandShape } from "./shapes";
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
/** Metres from the middle of the body to the middle of each finger, from the first to the little one. */
const FINGERS = [0.285, 0.307, 0.329, 0.349] as const;
/** The thumb as it was drawn, by the degrees around the grip: how far from the middle of the body and from the grip it is. */
const THUMB_LINE = [[62, 0.277, 0.0378], [84, 0.269, 0.036], [101, 0.263, 0.035], [117, 0.257, 0.034], [139, 0.249, 0.0325]] as const;
/** The share of its length over which the thumb turns where it points. */
const THUMB_TURNS = 0.45;
/** A thumb that stands out is longer than one that lies on the grip. */
const THUMB_STRETCH = 1.25;

interface HandForm {
  /** The share of the grip's curl that is left in each finger. More than 1 closes the hand further than the grip let it. */
  curls: readonly [number, number, number, number];
  /** Radians each finger points away from the thumb. */
  spread: readonly [number, number, number, number];
  /** The share of its curl, or where it points: away from the thumb, up from the palm and ahead. */
  thumb: number | readonly [number, number, number];
}

const HOLDING = [0.62, -0.62, 0.48] as const;
const FORMS: Record<HandShape, HandForm> = {
  loose: { curls: [0.36, 0.36, 0.36, 0.36], spread: [0, 0, 0, 0], thumb: 0.55 },
  flat: { curls: [0.05, 0.05, 0.05, 0.05], spread: [0, 0, 0, 0], thumb: 0.15 },
  peace: { curls: [0.04, 0.04, 1.3, 1.3], spread: [-0.17, 0.15, 0, 0], thumb: HOLDING },
  metal: { curls: [0.04, 1.3, 1.3, 0.05], spread: [-0.05, 0, 0, 0.16], thumb: HOLDING },
  thumb: { curls: [1.35, 1.35, 1.35, 1.35], spread: [0, 0, 0, 0], thumb: [-0.97, 0.1, -0.2] },
};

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

const fingerAt = (fromMiddle: number) => FINGERS.reduce((best, place, finger) => (Math.abs(place - fromMiddle) < Math.abs(FINGERS[best]! - fromMiddle) ? finger : best), 0);

/** Where a point of the thumb goes that is `around` radians along it, once the thumb points another way. */
class ThumbTurn {
  private readonly toward = new THREE.Quaternion();
  private readonly straight = new THREE.Quaternion();
  private readonly middle = new THREE.Vector3();
  private readonly step = new THREE.Vector3();
  private readonly along: THREE.Vector3;
  private readonly length: number;
  private static readonly across = new THREE.Vector3(1, 0, 0);

  constructor([aside, up, ahead]: readonly [number, number, number]) {
    const start = this.lineAt(THREE.MathUtils.degToRad(THUMB_FROM), new THREE.Vector3());
    const end = THREE.MathUtils.degToRad(THUMB_LINE.at(-1)![0]);
    this.along = this.lineAt(THREE.MathUtils.degToRad(THUMB_FROM + 2), new THREE.Vector3()).sub(start).normalize();
    this.toward.setFromUnitVectors(this.along, new THREE.Vector3(aside, up, ahead).normalize());
    this.length = end - THREE.MathUtils.degToRad(THUMB_FROM);
  }

  private lineAt(around: number, out: THREE.Vector3): THREE.Vector3 {
    const degrees = THREE.MathUtils.radToDeg(around);
    const next = Math.max(THUMB_LINE.findIndex(([at]) => at > degrees), 1);
    const [[low, fromAside, fromOut], [high, toAside, toOut]] = [THUMB_LINE[next - 1]!, THUMB_LINE[next]!];
    const share = THREE.MathUtils.clamp((degrees - low) / (high - low), 0, 1);
    const radius = THREE.MathUtils.lerp(fromOut, toOut, share);
    return out.set(THREE.MathUtils.lerp(fromAside, toAside, share), radius * Math.cos(around), -radius * Math.sin(around));
  }

  private turnAt(share: number): THREE.Quaternion {
    return this.straight.identity().slerp(this.toward, THREE.MathUtils.smoothstep(share, 0, THUMB_TURNS));
  }

  /** Moves the point, and turns the direction its skin faces. */
  move(around: number, point: THREE.Vector3, facing: THREE.Vector3): void {
    const from = THREE.MathUtils.degToRad(THUMB_FROM);
    const offset = point.sub(this.lineAt(around, this.middle)).applyAxisAngle(ThumbTurn.across, around - from);
    facing.applyAxisAngle(ThumbTurn.across, around - from);
    this.lineAt(from, this.middle);
    const steps = 16;
    const metres = ((around - from) * THUMB_LINE[0][2]) / steps;
    for (let index = 0; index < steps; index++) {
      const share = ((index + 0.5) / steps) * ((around - from) / this.length);
      this.middle.addScaledVector(this.step.copy(this.along).applyQuaternion(this.turnAt(share)), metres * THUMB_STRETCH);
    }
    const turn = this.turnAt((around - from) / this.length);
    point.copy(offset).applyQuaternion(turn).add(this.middle);
    facing.applyQuaternion(turn);
  }
}

const THUMB_TURNED = Object.fromEntries(HAND_SHAPES.flatMap((name) => {
  const { thumb } = FORMS[name];
  return typeof thumb === "number" ? [] : [[name, new ThumbTurn(thumb)]];
})) as Partial<Record<HandShape, ThumbTurn>>;

/** Gives every finger its own corners where the skin joins two of them, so that they can part. */
function partFingers(part: THREE.BufferGeometry, fingerOf: (vertex: number) => number | null): Int8Array {
  const index = part.getIndex();
  const count = part.getAttribute("position").count;
  const own = Array.from({ length: count }, (_, vertex) => fingerOf(vertex));
  const copies: number[] = [];
  const copied = new Map<string, number>();
  const corners = Array.from({ length: index?.count ?? count }, (_, corner) => (index ? index.getX(corner) : corner));
  for (let corner = 0; corner < corners.length; corner += 3) {
    const fingers = corners.slice(corner, corner + 3).map((vertex) => own[vertex]!);
    if (fingers.some((finger) => finger === null) || (fingers[0] === fingers[1] && fingers[1] === fingers[2])) continue;
    const finger = fingers.sort()[1]!;
    for (let at = corner; at < corner + 3; at++) {
      const vertex = corners[at]!;
      if (own[vertex] === finger) continue;
      const key = `${vertex}_${finger}`;
      if (!copied.has(key)) {
        copied.set(key, count + copies.length);
        copies.push(vertex);
        own.push(finger);
      }
      corners[at] = copied.get(key)!;
    }
  }
  if (copies.length > 0) {
    const withCopies = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
      const { itemSize } = attribute;
      const Kind = attribute.array.constructor as new (length: number) => THREE.TypedArray;
      const values = new Kind((count + copies.length) * itemSize);
      for (let vertex = 0; vertex < count + copies.length; vertex++) {
        for (let item = 0; item < itemSize; item++) values[vertex * itemSize + item] = attribute.array[(copies[vertex - count] ?? vertex) * itemSize + item]!;
      }
      return new THREE.BufferAttribute(values, itemSize, attribute.normalized);
    };
    for (const [name, attribute] of Object.entries(part.attributes)) part.setAttribute(name, withCopies(attribute));
    for (const name of ["position", "normal"] as const) {
      const shapes = part.morphAttributes[name];
      if (shapes) part.morphAttributes[name] = shapes.map(withCopies);
    }
    part.setIndex(corners);
  }
  return Int8Array.from(own, (finger) => finger ?? -1);
}

/** The shapes of each hand, from the grip it was drawn around. */
function addHandShapes(part: THREE.BufferGeometry, rest: RestJoints, girth: number): void {
  const point = new THREE.Vector3();
  /** Where a point of a hand is next to the grip, or null for any other part. */
  const placeOf = (vertex: number) => {
    const side = SIDES.find((candidate) => partAt(part.getAttribute("skinIndex"), vertex) === `hand_${candidate}`);
    if (!side) return null;
    const wrist = rest[`hand_${side}`];
    const knuckles = rest[`fingers_${side}`];
    const outward = Math.sign(wrist.x);
    point.fromBufferAttribute(part.getAttribute("position"), vertex).sub(wrist).divideScalar(girth);
    const fromMiddle = Math.abs(point.x + outward * WRIST_ASIDE);
    const gripY = (knuckles.y - wrist.y) / girth - GRIP.below;
    const gripZ = (knuckles.z - wrist.z) / girth + KNUCKLE_SLANT * (fromMiddle - WRIST_ASIDE - (outward * (knuckles.x - wrist.x)) / girth) + GRIP.behind;
    const [up, ahead] = [point.y - gripY, gripZ - point.z];
    const out = Math.hypot(up, ahead);
    const angle = Math.atan2(ahead, up);
    const { within, without, near, far } = THUMB_PLACE;
    // Below the grip the thumb ends where the first finger begins.
    const isBehind = angle < 0 && (angle > UNDER_GRIP || fromMiddle < THUMB_PLACE.end);
    const thumb = isBehind ? (1 - THREE.MathUtils.smoothstep(fromMiddle, within, without)) * (1 - THREE.MathUtils.smoothstep(out, near, far)) : 0;
    const around = angle < UNDER_GRIP ? angle + 2 * Math.PI : angle;
    const isFinger = thumb === 0 && !isBehind && around > THREE.MathUtils.degToRad(FINGERS_FROM) && out < 0.06;
    const isThumb = thumb > 0 && -angle > THREE.MathUtils.degToRad(THUMB_FROM);
    return isFinger || isThumb ? { side, outward, fromMiddle, up, ahead, out, around: isThumb ? -angle : around, isThumb, share: isThumb ? thumb : 1 } : null;
  };
  const fingers = partFingers(part, (vertex) => {
    const place = placeOf(vertex);
    return place && !place.isThumb ? fingerAt(place.fromMiddle) : null;
  });
  const normal = part.getAttribute("normal");
  const shapes = emptyShapes(normal.count);
  const [facing, turned, moved] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const across = new THREE.Vector3(1, 0, 0);
  for (let vertex = 0; vertex < normal.count; vertex++) {
    const place = placeOf(vertex);
    if (!place) continue;
    const { side, outward, fromMiddle, up, ahead, out, around, isThumb, share } = place;
    facing.fromBufferAttribute(normal, vertex);
    for (const name of HAND_SHAPES) {
      const form = FORMS[name];
      if (isThumb && typeof form.thumb !== "number") {
        moved.set(fromMiddle, up, ahead);
        turned.set(facing.x * outward, facing.y, -facing.z);
        THUMB_TURNED[name]!.move(around, moved, turned);
        moved.sub(point.set(fromMiddle, up, ahead));
        turned.set(turned.x * outward, turned.y, -turned.z);
      } else {
        // The thumb goes round the other way, so it is the mirror picture of a finger.
        const way = isThumb ? -1 : 1;
        const finger = Math.max(fingers[vertex]!, 0);
        const to = isThumb
          ? unroll(THUMB_PATH, THUMB_FROM, form.thumb as number, around, out) : unroll(FINGER_PATH, FINGERS_FROM, form.curls[finger]!, around, out);
        const length = (around - THREE.MathUtils.degToRad(FINGERS_FROM)) * FINGER_PATH[1][1] * FINGER_LENGTH;
        moved.set(isThumb ? 0 : Math.sin(form.spread[finger]!) * length, to.up - up, way * to.ahead - ahead);
        turned.copy(facing).applyAxisAngle(across, way * to.turn * share);
      }
      const shape = shapes[handShape(side, name)]!;
      const size = girth * share;
      shape.position.set([moved.x * outward * size, moved.y * size, -moved.z * size], vertex * 3);
      turned.sub(facing).multiplyScalar(isThumb ? share : 1).toArray(shape.normal, vertex * 3);
    }
  }
  setShapes(part, shapes);
}

/** Makes a body for a rider off the bike, whose clothes bend with the arms and whose hands let go of the grip. */
export const onFoot: BodyAdapter = (plan, outfit) => {
  const { girth } = proportionsOf(outfit);
  const draped = drape(plan);
  for (const { geometry } of draped.limbs) addHandShapes(geometry, plan.rest, girth.hand);
  return draped;
};

/** Shows a rider who was made with `onFoot`. */
export function standOnFoot(view: RiderView, stance: Stance): void {
  dressedForWalking(view);
  view.stand(stance);
  const { left, right } = view.raisedShoulders;
  const hands = SIDES.flatMap((side) => {
    const { open, peace, metal, thumb } = stance[side];
    const flat = Math.max((open - LOOSE) / (1 - LOOSE), 0);
    const plain = 1 - peace - metal - thumb;
    return [Math.min(open / LOOSE, 1) * (1 - flat) * plain, flat * plain, peace, metal, thumb];
  });
  for (const shapes of view.shapes) [...hands, left, right].forEach((share, index) => (shapes[index] = share));
}
