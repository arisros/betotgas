import * as THREE from "three";
import type { Gesture } from "./gestures";
import type { ControlHold, RiderPose } from "./rider-view";
import type { Stance } from "./stances";

export const SIDES = ["left", "right"] as const;
export type Side = (typeof SIDES)[number];
export const LIMB_PARTS = ["upper_arm", "lower_arm", "hand", "thigh", "shin", "foot"] as const;
export type LimbPart = (typeof LIMB_PARTS)[number];
export type LimbName = `${LimbPart}_${Side}`;
/** The torso turns at the hips, and the chest bends away from it at the waist. */
export type JointName = "torso" | "chest" | "head" | LimbName | FingersName;
/** The four fingers that pull a lever, without the thumb. */
export type FingersName = `fingers_${Side}`;
export const LIMBS = SIDES.flatMap((side) => LIMB_PARTS.map((part) => `${part}_${side}` as const));
export const FINGERS: readonly FingersName[] = SIDES.map((side) => `fingers_${side}` as const);
export const BONES: readonly JointName[] = [...LIMBS, "torso", "chest", ...FINGERS];

/** Where each part turns, as the model was drawn, in the bike's own frame. */
export type RestJoints = Record<JointName, THREE.Vector3>;

const STANDING_HIP_SHIFT = new THREE.Vector3(0, 0.27, -0.03);
/** Off the saddle and over the pedals. */
const PEDALLING_HIP_SHIFT = new THREE.Vector3(0, 0.3, -0.24);
/** Over the feet. Higher than any leg is long, so the legs end up nearly straight. */
const UPRIGHT_HIP_SHIFT = new THREE.Vector3(0, 0.32, -0.33);
const SEATED_LEAN = THREE.MathUtils.degToRad(8);
const STANDING_LEAN = THREE.MathUtils.degToRad(13);
const UPRIGHT_LEAN = THREE.MathUtils.degToRad(3);
const UPRIGHT_BOW = 0.4;
const UPRIGHT_ELBOW = new THREE.Vector3(0.12, -0.05, 0.05);
/** Hands off the bars, as if aiming along the road: the left shoulder and foot ahead, the cheek down to the right. */
const AIM_LEAN = THREE.MathUtils.degToRad(9);
const AIM_TURN = -0.5;
const AIM_HEAD_ROLL = -0.2;
const AIM_HEAD_SHIFT = new THREE.Vector3(0.045, -0.11, -0.09);
/** Both hands, seen from the right shoulder, in lengths of the arm. */
const AIM_HANDS = { left: new THREE.Vector3(-0.14, 0.1, -1.02), right: new THREE.Vector3(-0.12, 0.02, -0.5) };
const AIM_ELBOWS = { left: new THREE.Vector3(0.06, -0.16, 0), right: new THREE.Vector3(0.11, -0.14, 0.03) };
/** Radians each hand rolls from the flat bar to an upright grip. */
const AIM_ROLLS = { left: 1.9, right: -1.4 };
const UPRIGHT_STRIDE = { left: -0.07, right: 0.11 };
const AIM_BOW = 1.3;
/** Radians from how the back is drawn, on a bike with high bars and on one with low bars. The rider bends at the hips. */
const RELAXED_LEAN = { high: THREE.MathUtils.degToRad(3), low: THREE.MathUtils.degToRad(7) };
const TUCKED_LEAN = { high: THREE.MathUtils.degToRad(24), low: THREE.MathUtils.degToRad(38) };
const HIGH_BARS = 1.13;
const LOW_BARS = 0.975;
/** Share of the way down to low bars from which the rider can lie beside the tank. */
const LOW_BARS_FROM = 0.5;
/** The jacket is drawn with a round back, which the chest straightens a little. */
const CHEST_OUT = THREE.MathUtils.degToRad(7);
/** Metres of seat drop at which a cruiser would be so laid back that nobody lies down on it. */
const NEVER_TUCKS_SEAT_DROP = 0.25;
/** Out of the wind the back rounds over the tank and the head sinks between the shoulders, with the eyes up. */
const TUCKED_CURL = THREE.MathUtils.degToRad(9);
const TUCKED_HEAD_SHIFT = new THREE.Vector3(0, -0.035, -0.01);
/** How straight the arms are. */
const RELAXED_STRETCH = 0.82;
const TUCKED_STRETCH = 0.76;
const HANGING_STRETCH = 0.96;
const HIPS_FORWARD = 0.1;
const HIPS_BACK = 0.09;
const HANGING_HIPS_BACK = 0.16;
/** On a low seat under high bars, leaning ahead takes the shoulders down and away, so the hips move first. */
const LOW_SEAT_HIPS_FORWARD = 0.14;
/** The neck bends back as the chest goes down, so the head moves less than the collar. */
const HEAD_SHIFT = new THREE.Vector3(0, 0.06, 0.055);
/** The head is drawn ahead of the shoulders, which makes a straight back look hunched. */
const HEAD_OVER_SHOULDERS = new THREE.Vector3(0, -0.018, 0.035);
const LEAN_OF_HEAD_SHIFT = THREE.MathUtils.degToRad(12);
const MOST_HEAD_SHIFT = 1.7;
const NOD = THREE.MathUtils.degToRad(8);
const TORSO_TURN_SHARE = 0.6;
const LONGEST_REACH = 0.97;
const MOST_EXTRA_LEAN = 0.95;
const REACH_STEPS = 8;
const ANKLE_HEIGHT = 0.12;
const WRIST_FROM_GRIP = new THREE.Vector3(0.005, 0.023, 0.04);
const SEATED_ELBOW = new THREE.Vector3(0.035, -0.12, 0.06);
const TUCKED_ELBOW = new THREE.Vector3(0.03, -0.14, 0.03);
const STANDING_ELBOW = new THREE.Vector3(0.06, -0.12, 0.05);
const ELBOW_IN = new THREE.Vector3(0.02, -0.03, 0.1);
const KNEE = new THREE.Vector3(0.06, 0.06, -0.16);
/** Radians the bike leans when the rider hangs in as far as they go. */
const FULL_LEAN = 0.75;
const HIP_TO_INSIDE = 0.045;
const TORSO_ROLL_TO_INSIDE = 0.17;
const TORSO_TURN_TO_INSIDE = 0.12;
const INNER_KNEE_OPENS = 0.17;
/** Riders keep their eyes near the horizon while the bike drops away. */
const HEAD_STAYS_LEVEL = 0.55;
/** Radians of lean from which a rider climbs off the seat like a racer, and at which they hang off completely. */
const HANGS_OFF = { from: 0.38, fully: 0.9 };
/** How a racer hangs off: hips beside the seat, knee and elbow reaching for the road. */
const HANGING_OFF = { hipsAside: 0.12, hipsDown: 0.03, roll: -0.05, turn: 0.04, lean: 0.16, kneeAside: 0.34, kneeUp: 0.14, elbowAside: 0.1, elbowDown: 0.1 };
/** On low bars the chest also goes down beside the tank, with the chin near the inner hand, the outer arm over the tank and the outer knee against it. */
const BESIDE_TANK = { lean: 0.34, hipsBack: 0.07, headDown: 0.75, kneeIn: 0.07 };
/** The outer elbow points out and back, so the forearm stays in line with the hand. */
const OUTER_ELBOW = new THREE.Vector3(0.34, 0.16, 0.2);
/** Share of the bend of a racer's wrist that the hand takes away by turning around the grip. */
const HAND_FOLLOWS_ARM = 0.7;
/** Metres the middle of the inner knee and elbow stay above the road. A slider and a sleeve are about this thick. */
const KNEE_ABOVE_ROAD = 0.08;
const ELBOW_ABOVE_ROAD = 0.06;
const CLEARING_STEPS = 6;
/** Metres the hips come back towards the bike for every metre the outer arm is too short. */
const ARM_PULLS_BACK = 1.1;
/** A racer on low bars takes the inner foot off its rest while braking into a bend. */
const LOOSE_FOOT = new THREE.Vector3(0.43, 0.3, -0.12);
const LOOSE_FOOT_TOE = 0.35;
const LOOSE_FOOT_LEAN = { from: 0.03, fully: 0.2, back: 0.3, gone: 0.52 };
const LOOSE_FOOT_BARS = 0.7;
/** On the pegs the bike leans under a rider who stays upright. */
const STANDING_HANGS_OUT = -0.8;

/** Radians the hands tip forward over the brake hoods of a racing bicycle. */
const HOODS_TILT = -0.65;
/** Radians the wrist drops from a shut to a wide open throttle. */
const THROTTLE_TWIST = 0.65;
/** The elbow sinks along with the wrist instead of sticking out. */
const THROTTLE_ELBOW = new THREE.Vector3(-0.055, -0.06, 0);
/** Metres the curled fingers move ahead as they open at the knuckles. */
const FINGERS_STRETCH = 0.018;
const FINGERS_OPEN = 0.9;
const ACROSS = new THREE.Vector3(1, 0, 0);
const AHEAD = new THREE.Vector3(0, 0, -1);
const STILL = new THREE.Quaternion();
/** Metres the knuckles lie further back for every metre towards the end of the grip. */
export const KNUCKLE_SLANT = 0.4;
const KNUCKLE_LINE: Record<Side, THREE.Vector3> = {
  left: new THREE.Vector3(1, 0, -KNUCKLE_SLANT).normalize(), right: new THREE.Vector3(1, 0, KNUCKLE_SLANT).normalize(),
};
const RESTING_HOLD: ControlHold = { leftFingers: 0, rightFingers: 0, throttle: 0, leftToe: 0, rightToe: 0 };

/** Metres the ball of the foot stands to the left of the bike, and the ankle in front of the hips. */
const PLANTED_FOOT = { left: 0.29, ahead: 0.1 };
const PLANTED_REACH = 0.99;
/** From the ankle to the ball of the foot, along the sole. */
const BALL_OF_FOOT = 0.13;
const TIPTOE = THREE.MathUtils.degToRad(38);
const HIPS_TO_PLANTED_FOOT = 0.1;
const PLANTED_ROLL = 0.05;
const STEEPEST_GROUND = 0.3;
const PLANTED_KNEE = new THREE.Vector3(0.05, 0.02, -0.16);
/** The raised hand, seen from the shoulder, in lengths of the arm. */
const RAISED_HAND = new THREE.Vector3(0.36, 0.5, -0.26);
const RAISED_ELBOW = new THREE.Vector3(0.12, -0.16, 0.05);
const WAVE_SWING = 0.075;
const WAVE_ROLL = 0.32;
/** The hand goes around the mirror on its way up. */
const WAVE_DETOUR = 0.12;
const PALM_FORWARD = Math.PI / 2;
const FINGERS_STRAIGHT = 1.5;
const WAVE_LOOK = 0.3;
/** Metres from a seat up to where the torso turns. */
const SEAT_TO_HIPS = 0.11;
/** The body was drawn leaning to the bars. Radians that bring the back upright, and metres the head then goes back over the shoulders. */
const UPRIGHT_BACK = 0.1;
const UPRIGHT_CHEST = 0.12;
const LEVEL_HEAD = 0.05;
const OFF_BIKE_HEAD_SHIFT = new THREE.Vector3(0, -0.012, 0.045);
/** Metres the shoulder joint stands out on a rider off the bike, and how it moves as the elbow rises, as a share of the upper arm. */
const SHOULDER_OUT = new THREE.Vector3(0.014, 0, 0);
export const SHOULDER_LIFT = new THREE.Vector3(-0.016, 0.06, 0);
const SHOULDER_LIFTS = { from: -0.75, fully: 0.7 };
const RESTING_GESTURE: Gesture = { footDown: 0, stride: 0, strideLift: 0, wave: 0, waveSwing: 0 };

const between = (value: number, from: number, to: number) => THREE.MathUtils.clamp((value - from) / (to - from), 0, 1);
const eased = (share: number) => share * share * (3 - 2 * share);
const outward = (side: Side) => (side === "left" ? -1 : 1);

/** Finds the elbow or knee between two ends, bent towards `pole`. */
export function bendLimb(
  start: THREE.Vector3, end: THREE.Vector3, upper: number, lower: number, pole: THREE.Vector3, middle: THREE.Vector3,
): void {
  const alongX = end.x - start.x;
  const alongY = end.y - start.y;
  const alongZ = end.z - start.z;
  const span = Math.hypot(alongX, alongY, alongZ);
  const reach = THREE.MathUtils.clamp(span, Math.abs(upper - lower) + 1e-4, upper + lower);
  const toMiddle = (upper ** 2 - lower ** 2 + reach ** 2) / (2 * reach);
  const bend = Math.sqrt(Math.max(upper ** 2 - toMiddle ** 2, 0));
  middle.set(alongX / span, alongY / span, alongZ / span);
  const poleAlong = pole.dot(middle);
  const sideX = pole.x - middle.x * poleAlong;
  const sideY = pole.y - middle.y * poleAlong;
  const sideZ = pole.z - middle.z * poleAlong;
  const sideScale = bend / Math.hypot(sideX, sideY, sideZ);
  middle.multiplyScalar(toMiddle).add(start);
  middle.x += sideX * sideScale;
  middle.y += sideY * sideScale;
  middle.z += sideZ * sideScale;
}

/** Turns a `RiderPose` into the place and turn of every part of the body. */
export class Joints {
  readonly position: RestJoints;
  readonly turn: Record<JointName, THREE.Quaternion>;
  private readonly armLength: { upper: number; lower: number };
  private readonly legLength: { upper: number; lower: number };
  private readonly rest: RestJoints;
  private readonly restDirection = {} as Record<LimbName, THREE.Vector3>;
  /** How far each shoulder is up on a rider off the bike, from 0 to 1. */
  readonly raised: Record<Side, number> = { left: 0, right: 0 };
  private readonly fingerReach: Record<Side, number> = { left: 0, right: 0 };
  private readonly pole = new THREE.Vector3();
  private readonly openPole = new THREE.Vector3();
  private readonly closedPole = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly gestureTurn = new THREE.Quaternion();
  /** How a body off the bike leans and turns, whatever way its chest was drawn. */
  private readonly bodyTurn = new THREE.Quaternion();
  private readonly angles = new THREE.Euler(0, 0, 0, "YXZ");

  constructor(rest: RestJoints) {
    this.rest = rest;
    const names = Object.keys(rest) as JointName[];
    this.position = Object.fromEntries(names.map((name) => [name, rest[name].clone()])) as RestJoints;
    this.turn = Object.fromEntries(names.map((name) => [name, new THREE.Quaternion()])) as Record<JointName, THREE.Quaternion>;
    this.armLength = {
      upper: rest.upper_arm_left.distanceTo(rest.lower_arm_left),
      lower: rest.lower_arm_left.distanceTo(rest.hand_left),
    };
    this.legLength = {
      upper: rest.thigh_left.distanceTo(rest.shin_left),
      lower: rest.shin_left.distanceTo(rest.foot_left),
    };
    for (const side of SIDES) {
      for (const [from, to] of [["upper_arm", "lower_arm"], ["lower_arm", "hand"], ["thigh", "shin"], ["shin", "foot"]] as const) {
        this.restDirection[`${from}_${side}`] = rest[`${to}_${side}`].clone().sub(rest[`${from}_${side}`]).normalize();
      }
    }
  }

  solve(pose: RiderPose, mayWave = true): void {
    const { rest, position, turn } = this;
    const { standing, leftHand, rightHand, lean: bikeLean, look, hold = RESTING_HOLD, posture, standsUpright = false, seatDrop = 0, aim = 0, leansAhead = 0, gripRoll = 0, lowestFoot } = pose;
    const tuck = (posture?.tuck ?? 0) * (1 - Math.max(seatDrop, 0) / NEVER_TUCKS_SEAT_DROP);
    const { footDown, stride, strideLift, wave, waveSwing } = posture?.gesture ?? RESTING_GESTURE;
    const planted = eased(footDown) * (1 - standing);
    const raised = mayWave ? eased(wave) : 0;
    const lowBars = THREE.MathUtils.clamp((HIGH_BARS - (leftHand.y + rightHand.y) / 2) / (HIGH_BARS - LOW_BARS), 0, 1);
    const leanOver = ({ high, low }: typeof RELAXED_LEAN) => THREE.MathUtils.lerp(high, low, lowBars);
    const seatedLean = (posture ? THREE.MathUtils.lerp(leanOver(RELAXED_LEAN), leanOver(TUCKED_LEAN), tuck) + posture.sway : SEATED_LEAN) + leansAhead;
    const curl = posture ? THREE.MathUtils.lerp(-CHEST_OUT, TUCKED_CURL, tuck) * (1 - standing) : 0;
    const barAngle = Math.atan2(leftHand.z - rightHand.z, rightHand.x - leftHand.x);
    const bend = THREE.MathUtils.clamp(bikeLean / FULL_LEAN, -1, 1);
    const toRight = bend * THREE.MathUtils.lerp(1, STANDING_HANGS_OUT, standing);
    // A cyclist stays on the saddle.
    const hangsOff = gripRoll > 0 ? 0 : Math.sign(bikeLean) * eased(between(Math.abs(bikeLean), HANGS_OFF.from, HANGS_OFF.fully)) * (1 - standing);
    const besideTank = Math.abs(hangsOff) * between(lowBars, LOW_BARS_FROM, 1);
    const aiming = standsUpright ? eased(standing) * eased(aim) : 0;
    const torsoTurn = barAngle * TORSO_TURN_SHARE - bend * TORSO_TURN_TO_INSIDE - hangsOff * HANGING_OFF.turn + aiming * AIM_TURN;

    position.torso.copy(rest.torso).addScaledVector(standsUpright ? UPRIGHT_HIP_SHIFT : lowestFoot ? PEDALLING_HIP_SHIFT : STANDING_HIP_SHIFT, standing);
    position.torso.y -= seatDrop * (1 - standing);
    position.torso.x += toRight * HIP_TO_INSIDE + hangsOff * HANGING_OFF.hipsAside - planted * HIPS_TO_PLANTED_FOOT;
    position.torso.y -= Math.abs(hangsOff) * HANGING_OFF.hipsDown;
    for (const side of SIDES) {
      const hand = position[`hand_${side}`];
      hand.copy(WRIST_FROM_GRIP);
      hand.x *= -outward(side);
      const twist = gripRoll > 0 ? HOODS_TILT : side === "right" ? hold.throttle * THROTTLE_TWIST : 0;
      hand.applyEuler(this.angles.set(twist, barAngle, -outward(side) * gripRoll)).add(pose[`${side}Hand`]);
      turn[`hand_${side}`].setFromEuler(this.angles);
      this.placeFingers(side, hold[`${side}Fingers`]);
      position[`foot_${side}`].copy(pose[`${side}Foot`]).y += ANKLE_HEIGHT;
      if (standsUpright) position[`foot_${side}`].z += UPRIGHT_STRIDE[side] * standing;
      turn[`foot_${side}`].setFromEuler(this.angles.set(hold[`${side}Toe`], 0, 0));
    }

    const armLength = this.armLength.upper + this.armLength.lower;
    const longestArm = armLength * LONGEST_REACH;
    const shoulderHeight = rest.upper_arm_left.y - rest.torso.y;
    const lean = THREE.MathUtils.lerp(seatedLean, standsUpright ? THREE.MathUtils.lerp(UPRIGHT_LEAN, AIM_LEAN, aiming) : STANDING_LEAN, standing) + Math.abs(hangsOff) * HANGING_OFF.lean + besideTank * BESIDE_TANK.lean;
    const torsoRoll = planted * PLANTED_ROLL - toRight * TORSO_ROLL_TO_INSIDE - hangsOff * HANGING_OFF.roll;
    const leanTo = (angle: number) => {
      turn.torso.setFromEuler(this.angles.set(-angle, torsoTurn, torsoRoll));
      turn.chest.setFromEuler(this.angles.set(-angle - curl, torsoTurn, torsoRoll));
      this.carry("chest", turn.torso);
      for (const side of SIDES) this.carryWithChest(`upper_arm_${side}`);
    };
    if (posture) {
      position.torso.y += posture.lift * (1 - standing);
      leanTo(lean);
      position.torso.z += this.slideToBars(armLength * THREE.MathUtils.lerp(THREE.MathUtils.lerp(RELAXED_STRETCH, TUCKED_STRETCH, tuck), HANGING_STRETCH, posture.hang), posture.hang) * (1 - standing) + besideTank * BESIDE_TANK.hipsBack;
    }
    this.plantFoot(planted, stride, strideLift, bikeLean);
    if (!lowestFoot && lowBars > LOOSE_FOOT_BARS) this.loosenFoot((posture?.legOut ?? 0) * (1 - standing) * (1 - planted), bikeLean);
    this.lowerHipsToReachFeet(planted, lowestFoot);
    let extraLean = 0;
    let leastMissing = Infinity;
    let bestLean = 0;
    for (let step = 0; step < REACH_STEPS; step++) {
      leanTo(lean + extraLean);
      let missing = 0;
      for (const side of SIDES) {
        missing = Math.max(missing, position[`upper_arm_${side}`].distanceTo(position[`hand_${side}`]) - longestArm);
      }
      if (missing < leastMissing) [leastMissing, bestLean] = [missing, extraLean];
      if (missing === 0) break;
      // Leaning on past the bars takes the shoulders away from them again, so the hips move up instead.
      if (missing > leastMissing) {
        extraLean = bestLean;
        position.torso.z -= leastMissing * ARM_PULLS_BACK;
        for (const side of SIDES) this.carry(`thigh_${side}`);
        leastMissing = Infinity;
        continue;
      }
      if (hangsOff !== 0) {
        // The outer arm keeps its hand on the grip, so the hips go only as far aside as it reaches.
        const aside = Math.min(missing * ARM_PULLS_BACK, Math.abs(position.torso.x));
        position.torso.x -= Math.sign(hangsOff) * aside;
        for (const side of SIDES) this.carry(`thigh_${side}`);
      }
      if (seatDrop > 0) {
        const room = position.torso.z - (rest.torso.z - LOW_SEAT_HIPS_FORWARD);
        const moved = THREE.MathUtils.clamp(missing * 1.5, 0, Math.max(room, 0)) * (1 - standing);
        position.torso.z -= moved;
        for (const side of SIDES) this.carry(`thigh_${side}`);
        missing = Math.max(missing - moved, 0);
      }
      extraLean = Math.min(extraLean + missing / shoulderHeight, MOST_EXTRA_LEAN);
    }
    this.carryWithChest("head");
    const bowedByLean = THREE.MathUtils.clamp((lean + extraLean + curl - SEATED_LEAN) / LEAN_OF_HEAD_SHIFT, 0, MOST_HEAD_SHIFT);
    const bowed = standsUpright ? THREE.MathUtils.lerp(posture ? bowedByLean : 0, THREE.MathUtils.lerp(UPRIGHT_BOW, AIM_BOW, aiming), standing) : posture ? bowedByLean : standing;
    position.head.addScaledVector(HEAD_SHIFT, bowed * (1 - besideTank * BESIDE_TANK.headDown));
    if (posture) position.head.addScaledVector(HEAD_OVER_SHOULDERS, 1 - standing).addScaledVector(TUCKED_HEAD_SHIFT, tuck * (1 - standing));
    turn.head.setFromEuler(
      this.angles.set(-NOD * bowed - (posture?.nod ?? 0), -look - raised * WAVE_LOOK, bikeLean * HEAD_STAYS_LEVEL + aiming * AIM_HEAD_ROLL),
    );
    this.aim(aiming);
    this.raiseHand(raised, waveSwing);

    for (const side of SIDES) {
      this.pole.lerpVectors(SEATED_ELBOW, TUCKED_ELBOW, tuck).lerp(standsUpright ? UPRIGHT_ELBOW : STANDING_ELBOW, standing).lerp(AIM_ELBOWS[side], aiming);
      if (side === "right" && gripRoll === 0) this.pole.addScaledVector(THROTTLE_ELBOW, hold.throttle * (1 - standing)).lerp(RAISED_ELBOW, raised);
      const inside = Math.max(outward(side) * hangsOff, 0);
      this.pole.x += inside * HANGING_OFF.elbowAside;
      this.pole.y -= inside * HANGING_OFF.elbowDown;
      if (inside === 0) this.pole.lerp(OUTER_ELBOW, besideTank);
      this.pole.x *= outward(side);
      this.reach(side, "upper_arm", "lower_arm", "hand", this.armLength);
      if (inside > 0) this.clearRoad(side, "upper_arm", "lower_arm", "hand", this.armLength, ELBOW_IN, ELBOW_ABOVE_ROAD, bikeLean);
      if (hangsOff !== 0) this.straightenWrist(side, pose[`${side}Hand`], Math.abs(hangsOff) * HAND_FOLLOWS_ARM * (side === "right" ? 1 - raised : 1));
      this.openKnee(side, inside, Math.max(outward(side) * bend, 0) * (1 - standing), side === "left" ? planted : 0, inside > 0 ? 0 : besideTank);
      if (inside > 0) this.clearRoad(side, "thigh", "shin", "foot", this.legLength, KNEE, KNEE_ABOVE_ROAD, bikeLean);
    }
  }

  /** A body off the bike, above the ground at 0 and facing -Z. */
  stand(stance: Stance): void {
    const { rest, position, turn, angles } = this;
    const legLength = this.legLength.upper + this.legLength.lower;
    const hipJoint = rest.thigh_left.y - rest.torso.y;
    const straight = legLength * PLANTED_REACH + ANKLE_HEIGHT - hipJoint;
    position.torso.set(stance.hipsRight, THREE.MathUtils.lerp(straight * stance.hips, stance.seat + SEAT_TO_HIPS, stance.seated), -stance.hipsAhead);
    for (const side of SIDES) {
      const leg = stance[`${side}Leg`];
      const heelUp = ANKLE_HEIGHT * Math.cos(leg.heel) + BALL_OF_FOOT * Math.sin(leg.heel);
      position[`foot_${side}`].set(outward(side) * leg.aside, leg.up + heelUp, -leg.ahead);
      turn[`foot_${side}`].setFromEuler(angles.set(-leg.heel, 0, 0));
      const thigh = this.carry(`thigh_${side}`);
      const foot = position[`foot_${side}`];
      const sideways = Math.hypot(thigh.x - foot.x, thigh.z - foot.z);
      const highest = foot.y + Math.sqrt(Math.max((legLength * PLANTED_REACH) ** 2 - sideways ** 2, 0));
      position.torso.y -= Math.max(thigh.y - highest, 0);
    }
    turn.torso.setFromEuler(angles.set(UPRIGHT_BACK - stance.lean, -stance.turn, -stance.tilt));
    this.bodyTurn.setFromEuler(angles.set(-stance.lean - stance.chestLean, -stance.turn - stance.chestTurn, -stance.tilt - stance.chestTilt));
    turn.chest.setFromEuler(angles.set(UPRIGHT_BACK + UPRIGHT_CHEST - stance.lean - stance.chestLean, -stance.turn - stance.chestTurn, -stance.tilt - stance.chestTilt));
    this.carry("chest", turn.torso);
    this.carryWithChest("head");
    position.head.add(this.direction.copy(OFF_BIKE_HEAD_SHIFT).applyQuaternion(turn.chest));
    turn.head.setFromEuler(angles.set(LEVEL_HEAD - stance.nod, -stance.look - stance.turn, -stance.tilt - stance.chestTilt - stance.headTilt));

    const armLength = this.armLength.upper + this.armLength.lower;
    for (const side of SIDES) {
      const arm = stance[side];
      this.carryWithChest(`upper_arm_${side}`);
      position[`hand_${side}`].set(outward(side) * arm.aside, arm.up, -arm.ahead).clampLength(0, LONGEST_REACH).multiplyScalar(armLength)
        .applyQuaternion(this.bodyTurn).add(position[`upper_arm_${side}`]);
      this.pole.set(outward(side) * arm.elbowAside, arm.elbowUp, -arm.elbowAhead).applyQuaternion(this.bodyTurn);
      this.reach(side, "upper_arm", "lower_arm", "hand", this.armLength);
      this.liftShoulder(side);
      this.gestureTurn.setFromEuler(angles.set(0, 0, -outward(side) * arm.roll));
      turn[`hand_${side}`].copy(turn[`lower_arm_${side}`]).multiply(this.gestureTurn)
        .multiply(this.gestureTurn.setFromEuler(angles.set(0, outward(side) * arm.wrist, 0)));
      this.placeFingers(side, 0);

      this.carry(`thigh_${side}`);
      this.pole.set(outward(side) * stance[`${side}Leg`].kneeAside, 0, -1);
      this.reach(side, "thigh", "shin", "foot", this.legLength);
    }
  }

  /** A shoulder goes up with a raised arm, and the whole arm with it. */
  private liftShoulder(side: Side): void {
    const { position } = this;
    const shoulder = position[`upper_arm_${side}`];
    const rise = (position[`lower_arm_${side}`].y - shoulder.y) / this.armLength.upper;
    const raised = eased(between(rise, SHOULDER_LIFTS.from, SHOULDER_LIFTS.fully));
    this.raised[side] = raised;
    const lift = this.direction.copy(SHOULDER_OUT).addScaledVector(SHOULDER_LIFT, raised);
    lift.x *= outward(side);
    lift.applyQuaternion(this.bodyTurn);
    for (const part of ["upper_arm", "lower_arm", "hand"] as const) position[`${part}_${side}`].add(lift);
  }

  /** Turns the hand around the grip towards the line of the forearm. */
  private straightenWrist(side: Side, grip: THREE.Vector3, share: number): void {
    const hand = this.position[`hand_${side}`];
    const turn = this.turn[`hand_${side}`];
    const forearm = this.direction.subVectors(hand, this.position[`lower_arm_${side}`]).normalize();
    const ahead = this.openPole.copy(AHEAD).applyQuaternion(turn);
    const follow = this.gestureTurn.setFromUnitVectors(ahead, forearm).slerp(STILL, 1 - share);
    turn.premultiply(follow);
    hand.sub(grip).applyQuaternion(follow).add(grip);
    this.placeFingers(side);
    this.reach(side, "upper_arm", "lower_arm", "hand", this.armLength);
  }

  /** Turns an open knee or elbow back towards `closed`, just far enough to stay above the road. */
  private clearRoad(
    side: Side, upper: LimbPart, lower: LimbPart, end: LimbPart, length: { upper: number; lower: number }, closed: THREE.Vector3, above: number, bikeLean: number,
  ): void {
    const middle = this.position[`${lower}_${side}`];
    const isClear = () => middle.y * Math.cos(bikeLean) - middle.x * outward(side) * Math.sin(Math.abs(bikeLean)) >= above;
    if (isClear()) return;
    const open = this.openPole.copy(this.pole);
    const turnedBack = this.closedPole.copy(closed);
    turnedBack.x *= outward(side);
    let low = 0;
    let high = 1;
    for (let step = 0; step < CLEARING_STEPS; step++) {
      const share = (low + high) / 2;
      this.pole.lerpVectors(open, turnedBack, share);
      this.reach(side, upper, lower, end, length);
      if (isClear()) high = share;
      else low = share;
    }
    this.pole.lerpVectors(open, turnedBack, high);
    this.reach(side, upper, lower, end, length);
  }

  /** Puts the fingers on their hand, from 0 around the grip to 1 out on the lever. Without a reach they stay as they were. */
  placeFingers(side: Side, reach = this.fingerReach[side]): void {
    const { position, rest, turn } = this;
    this.fingerReach[side] = reach;
    const hand = turn[`hand_${side}`];
    const fingers = position[`fingers_${side}`].subVectors(rest[`fingers_${side}`], rest[`hand_${side}`]);
    fingers.z -= reach * FINGERS_STRETCH;
    fingers.applyQuaternion(hand).add(position[`hand_${side}`]);
    turn[`fingers_${side}`].setFromAxisAngle(KNUCKLE_LINE[side], reach * FINGERS_OPEN).premultiply(hand);
  }

  /** Takes the left foot from the footrest to the road, out first and then down, so it clears the bike. */
  private plantFoot(planted: number, stride: number, strideLift: number, bikeLean: number): void {
    if (planted === 0) return;
    const foot = this.position.foot_left;
    const ground = -PLANTED_FOOT.left * Math.tan(THREE.MathUtils.clamp(bikeLean, -STEEPEST_GROUND, STEEPEST_GROUND));
    const ankleHeight = ANKLE_HEIGHT * Math.cos(TIPTOE) + BALL_OF_FOOT * Math.sin(TIPTOE);
    foot.x = THREE.MathUtils.lerp(foot.x, -PLANTED_FOOT.left, Math.sin((planted * Math.PI) / 2));
    foot.y = THREE.MathUtils.lerp(foot.y, ground + ankleHeight + strideLift, planted ** 2);
    foot.z = THREE.MathUtils.lerp(foot.z, this.position.torso.z - PLANTED_FOOT.ahead - stride, planted);
    this.turn.foot_left.slerp(this.gestureTurn.setFromAxisAngle(ACROSS, -TIPTOE), planted);
  }

  /** Bends the leg, with the knee further out the more the rider hangs to its side. */
  private openKnee(side: Side, inside: number, bend: number, planted: number, againstTank: number): void {
    this.pole.copy(KNEE).lerp(PLANTED_KNEE, planted);
    this.pole.x += bend * INNER_KNEE_OPENS + inside * HANGING_OFF.kneeAside - againstTank * BESIDE_TANK.kneeIn;
    this.pole.y += inside * HANGING_OFF.kneeUp;
    this.pole.x *= outward(side);
    this.reach(side, "thigh", "shin", "foot", this.legLength);
  }

  /** Lets the inner leg hang beside the bike on the way into a bend, and puts it back before the bike is low. */
  private loosenFoot(legOut: number, bikeLean: number): void {
    const { from, fully, back, gone } = LOOSE_FOOT_LEAN;
    const lean = Math.abs(bikeLean);
    const loose = eased(legOut) * eased(between(lean, from, fully)) * (1 - eased(between(lean, back, gone)));
    if (loose === 0) return;
    const side: Side = bikeLean < 0 ? "left" : "right";
    const foot = this.position[`foot_${side}`];
    foot.x = THREE.MathUtils.lerp(foot.x, outward(side) * LOOSE_FOOT.x, loose);
    foot.y = THREE.MathUtils.lerp(foot.y, LOOSE_FOOT.y, loose);
    foot.z = THREE.MathUtils.lerp(foot.z, LOOSE_FOOT.z, loose);
    this.turn[`foot_${side}`].slerp(this.gestureTurn.setFromAxisAngle(ACROSS, LOOSE_FOOT_TOE), loose);
  }

  /** Takes both hands from the grips to where they would hold a rifle. */
  private aim(aiming: number): void {
    if (aiming === 0) return;
    const { position, turn } = this;
    const armLength = this.armLength.upper + this.armLength.lower;
    position.head.addScaledVector(AIM_HEAD_SHIFT, aiming);
    for (const side of SIDES) {
      const shoulder = position[`upper_arm_${side}`];
      const wanted = this.direction.copy(AIM_HANDS[side]).multiplyScalar(armLength).add(position.upper_arm_right);
      wanted.sub(shoulder).clampLength(0, armLength * LONGEST_REACH).add(shoulder);
      position[`hand_${side}`].lerp(wanted, aiming);
      turn[`hand_${side}`].slerp(this.gestureTurn.setFromEuler(this.angles.set(0, 0, AIM_ROLLS[side])), aiming);
      this.placeFingers(side);
    }
  }

  /** Takes the right hand from the grip to beside the head. The body stays as if both hands held on. */
  private raiseHand(raised: number, swing: number): void {
    if (raised === 0) return;
    const { position, turn } = this;
    const armLength = this.armLength.upper + this.armLength.lower;
    const wanted = this.direction.copy(RAISED_HAND).multiplyScalar(armLength).add(position.upper_arm_right);
    wanted.x += swing * WAVE_SWING;
    position.hand_right.lerp(wanted, raised).x += Math.sin(raised * Math.PI) * WAVE_DETOUR;
    this.gestureTurn.setFromEuler(this.angles.set(PALM_FORWARD, 0, -swing * WAVE_ROLL));
    turn.hand_right.slerp(this.gestureTurn, raised);
    this.placeFingers("right", this.fingerReach.right);
    turn.fingers_right.multiply(this.gestureTurn.setFromAxisAngle(ACROSS, raised * FINGERS_STRAIGHT));
  }

  private lowerHipsToReachFeet(planted: number, lowestFoot: RiderPose["lowestFoot"]): void {
    const { position } = this;
    const legLength = this.legLength.upper + this.legLength.lower;
    let highestHip = Infinity;
    for (const side of SIDES) {
      const longestLeg = legLength * (side === "left" ? THREE.MathUtils.lerp(LONGEST_REACH, PLANTED_REACH, planted) : LONGEST_REACH);
      const thigh = this.carry(`thigh_${side}`);
      const foot = position[`foot_${side}`];
      const { y, z } = lowestFoot && !(side === "left" && planted > 0) ? { y: lowestFoot.y + ANKLE_HEIGHT, z: lowestFoot.z } : foot;
      const sideways = Math.hypot(thigh.x - foot.x, thigh.z - z);
      const highestThigh = y + Math.sqrt(Math.max(longestLeg ** 2 - sideways ** 2, 0));
      highestHip = Math.min(highestHip, position.torso.y + highestThigh - thigh.y);
    }
    if (highestHip >= position.torso.y) return;
    position.torso.y = highestHip;
    for (const side of SIDES) this.carry(`thigh_${side}`);
  }

  /** Metres the hips move along the seat, positive to the back, until the arms span `wanted`. */
  private slideToBars(wanted: number, hang: number): number {
    const { position } = this;
    let slide = 0;
    for (const side of SIDES) {
      const shoulder = position[`upper_arm_${side}`];
      const hand = position[`hand_${side}`];
      const beside = (shoulder.x - hand.x) ** 2 + (shoulder.y - hand.y) ** 2;
      slide += (hand.z + Math.sqrt(Math.max(wanted ** 2 - beside, 0)) - shoulder.z) / 2;
    }
    return THREE.MathUtils.clamp(slide, -HIPS_FORWARD, THREE.MathUtils.lerp(HIPS_BACK, HANGING_HIPS_BACK, hang));
  }

  /** Moves a joint along with the chest. */
  private carryWithChest(name: JointName): void {
    this.position[name].copy(this.rest[name]).sub(this.rest.chest).applyQuaternion(this.turn.chest).add(this.position.chest);
  }

  /** Moves a joint along with the torso. */
  private carry(name: JointName, torsoTurn?: THREE.Quaternion): THREE.Vector3 {
    const moved = this.position[name].copy(this.rest[name]).sub(this.rest.torso);
    if (torsoTurn) moved.applyQuaternion(torsoTurn);
    return moved.add(this.position.torso);
  }

  private reach(side: Side, upper: LimbPart, lower: LimbPart, end: LimbPart, length: { upper: number; lower: number }): void {
    const start = this.position[`${upper}_${side}`];
    const middle = this.position[`${lower}_${side}`];
    const tip = this.position[`${end}_${side}`];
    bendLimb(start, tip, length.upper, length.lower, this.pole, middle);
    this.point(`${upper}_${side}`, start, middle);
    this.point(`${lower}_${side}`, middle, tip);
  }

  private point(name: LimbName, from: THREE.Vector3, to: THREE.Vector3): void {
    this.turn[name].setFromUnitVectors(this.restDirection[name], this.direction.subVectors(to, from).normalize());
  }
}
