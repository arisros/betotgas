import { BARRIER_OFFSET, FINISH_MARGIN, LANE_CENTER, type Road } from "../road/road";
import { brakePower, DRY_ROAD, easedInBend, FRONT_WHEEL, HARDEST_BRAKE_USE, LOCKED_BRAKE_LOSS, nextHeat, nextLock, REAR_WHEEL } from "./brakes";
import { bounceOffBarrier, fallDown, GRAVITY, slideDown, type Fall } from "./crash";
import {
  BITE_SECONDS, clutchKick, engineBrakingShare, engineHelp, fullDrive, gearedDrive, hasClutch, isOpenForBlip, isShiftingUp, kickGear, nextClutch, nextEffort,
  nextEngineSpeed, nextFreeEngineSpeed, nextGear, nextShift, overRevDrag, pickedGear, revGapDrag,
} from "./engine";
import type { BikeTuning } from "./tuning";

export const STEP_SECONDS = 1 / 120;

const FRONT_WEIGHT_SHARE = 0.5;
const CRASH_MIN_SPEED = 5;
const BARRIER_CRASH_SPEED = 4.5;
const REAR_SLIDE_CRASH_LEAN = 0.3;
/** A bike that has begun to wobble does not steady itself while a tyre slides deeper than this. */
const DEEP_SLIDE = 0.7;
/** A rear tyre in a deep slide that grips again at once throws over a bike that is already this unsteady. */
const HIGHSIDE_UNSTEADINESS = 0.7;
/** Seconds the rider holds up a bike whose tyre is only just lost. */
const LONGEST_WOBBLE_SECONDS = 0.9;
/** Share of the grip in use at which a lost tyre is barely gone, and at which nobody can hold the bike up. */
const BARELY_LOST_GRIP_USE = 1.3;
const HOPELESS_GRIP_USE = 2.2;
const STEADIES_PER_SECOND = 2;
/** Slide above which the bike sways, and how hard and how fast it does, in radians per second squared and per second. */
const SWAY_START = 0.3;
const SWAY_PUSH = 24;
const SWAY_RATE = 16;
/** Seconds a rear tyre has to settle after the road itself gives it more grip, enough to leave a deep slide. */
const REGRIP_SECONDS = 0.13;
/** Metres per second squared. Grass holds a fast bike back, but a bike that pulls away has to get out of it. */
const VERGE_DRAG = { walking: 0.2, riding: 2.5 };
const FULL_VERGE_DRAG_SPEED = 8;
/** Metres per second squared. */
const GRAVEL_DRAG = 0.5;
/** Metres per second and per second squared at which the feet push the bike backwards. */
const BACKING_SPEED = 1;
const BACKING_PUSH = 1.5;
const FEET_STOP = 4;
/** Radians per metre at full lock. */
const BACKING_TURN = 0.45;
/** Share of the grip in use above which a tyre starts to slide. */
const SLIDE_START = 0.97;
const SLIDE_PER_OVERLOAD = 4;
const DEEPEST_SLIDE = 1.6;
const SLIDE_RESPONSE = 3;
/** A braked rear wheel still follows the front, so its tail steps out slowly enough to be caught. */
const BRAKED_REAR_RESPONSE = 0.7;
/** In a wet bend a fitting gear makes the rear tyre slide a little, and only too low a gear loses it. */
const ENGINE_ON_WHEEL = { ...REAR_WHEEL, wetUse: 1.05 };
/** Metres per second a lost, locked rear drifts out of the bend for each radian of lean. */
const LOCKED_REAR_DRIFT = 1.5;
const RUNS_WIDE = 0.4;
const LEAN_GRIP_SHARE = 0.97;
/** Share of the grip that a full pull of the brakes takes from the lean, so the bike sits up a little and slows down. */
const BRAKES_TAKE_FROM_LEAN = 0.5;
/** Share of the grip that turning with the road takes at most while braking fully. */
const BRAKED_ASSIST_SHARE = 0.6;
/** A leaned bike sits up and tucks its front when the front brake bites. */
const LEANED_BRAKE_COST = 0.7;
/** Scales every bike's own `leanResponse` alike, so a thumb is answered sooner and the bikes keep their differences. */
const LEAN_QUICKNESS = 1.4;
/** Spinning wheels hold the bike up, so it leans more slowly at speed. */
const SPEED_SLOWS_LEAN = 0.4;
const TOP_SPEED = 30;
/** Per second, how fast a bike left alone turns back along the road. */
export const SELF_ALIGN = 0.8;
/** Steering at which the rider has the bars and nothing turns the bike back, so a held lean holds its radius. */
const HANDS_ON_STEER = 0.15;
/** Radians before full lean at which the footrest touches down. */
const PEG_CLEARANCE = 0.04;
const WHEELIE_MIN_SPEED = 2;
const WHEELIE_START_THROTTLE = 0.3;
const WHEELIE_DROP_RATE = 2.4;
const WHEELIE_RESPONSE = 7;
/** Radians per second a clutch kick gives the front. A weaker kick only shakes it, and the rider's weight holds back a harder one. */
const KICK_LIFT = { weakest: 0.88, hardest: 4 };
/** Metres per second squared of engine power that only just holds a raised front, and that raises it as fast as it goes. */
const HOLDING_POWER = 2.9;
const LIFTING_POWER = 4.6;
/** Share of the rise at which the front sinks when the engine has nothing left. */
const DEEPEST_SINK = 0.4;
/** Metres per second squared a damper adds at most, before its valve opens. */
const DAMPER_LIMIT = 22;
/** Pushes this small come from braking and driving, and change nothing about the grip. */
const SMOOTH_PUSH = 4;
/** Metres per second squared at which a hit is as hard as it gets. */
const HARDEST_PUSH = 40;
/** The most a hit counts for on gravel, since its stones are a rattle and not a row of bumps. */
const GRAVEL_RATTLE_PUSH = 4;
const JOLT_FADES_PER_SECOND = 5;
const SLOPE_FELT = 1.6;
/** Metres a second from which all of it is felt. A start from a standstill pulls as on the real hill. */
const SLOPE_FELT_FROM = 10;
/** Radians per second squared for each unit of sideways slope under the front wheel. */
const EDGE_PULL = 25;
const STEEPEST_EDGE = 0.5;
const EDGE_REACH = 0.1;
const STANDING_SECONDS = 0.45;
/** Seconds of sprinting until the rider is out of breath, and of rest until they have it back. */
const SPRINT_SECONDS = 14;
const REST_SECONDS = 18;
/** Share of breath below which a sprint gets weaker. */
const PANTING = 0.25;
const STANDING_AIR_DRAG = 1.25;
const STANDING_VERGE_DRAG = 0.5;

export interface RideInput {
  /** 0 to 1. */
  throttle: number;
  frontBrake: number;
  rearBrake: number;
  /** -1 full left to 1 full right. */
  steer: number;
  /** Pulling up on the bars, which lifts the front of a scooter while the throttle is open. */
  isLifting: boolean;
  isStanding: boolean;
  /** Holding the clutch lever in. A scooter has none and ignores it. */
  isClutchIn?: boolean;
  /** The foot on the gear pedal: -1 presses for a lower gear and 1 lifts for a higher one. Left out while the bike shifts by itself. */
  gearLever?: -1 | 0 | 1;
  /** Pushing the bike backwards with the feet, which works from a standstill with the throttle shut. */
  isBackingUp?: boolean;
}

export interface RideState {
  s: number;
  d: number;
  /** Relative to the road, positive to the right. */
  heading: number;
  /** Below zero while the feet push the bike backwards. */
  speed: number;
  acceleration: number;
  /** 0 is idle and 1 is the limiter. */
  engineSpeed: number;
  /** 0 is the first gear. A scooter stays there. */
  gear: number;
  /** Where the rider's foot holds the gear pedal, so a held press is one gear. */
  gearLever: number;
  /** Seconds left of the last gear change, below zero for a lower gear. Only for show, like `clutch`. */
  shift: number;
  /** 1 while the clutch lever is pulled in. */
  clutch: number;
  /** Whether the rider holds the clutch in, apart from the shifts the bike does by itself. */
  isClutchIn: boolean;
  /** Seconds the clutch still slips after the rider let it go. */
  biteSecondsLeft: number;
  /** The throttle over the last seconds, from 0 to 1, which decides when the rider changes gear. */
  effort: number;
  lean: number;
  leanRate: number;
  /** 0 is full grip, 1 is a lost tyre. */
  frontSlide: number;
  rearSlide: number;
  /** 0 is steady and 1 is a bike that the rider can no longer hold up after a tyre is lost. */
  unsteadiness: number;
  /** Radians into the sway of a sliding bike, below zero when it began to the left. */
  swayPhase: number;
  /** Share of the grip in use, where more than 1 is more than the tyre has. */
  frontGripUse: number;
  rearGripUse: number;
  /** How hot each brake is. It fades above `FADE_START`, and 1 is as hot as it gets. */
  frontHeat: number;
  rearHeat: number;
  /** 0 while a wheel turns with the road and 1 when its brake holds it still. */
  frontLock: number;
  rearLock: number;
  frontHeight: number;
  frontHeightRate: number;
  rearHeight: number;
  rearHeightRate: number;
  /** Metres per second squared the road pushes each end up, or below zero while it drops away. */
  frontPush: number;
  rearPush: number;
  /** How hard the last bump hit each wheel, from 0 to 1. It fades. */
  frontJolt: number;
  rearJolt: number;
  /** Radians the front wheel is up. */
  wheelie: number;
  wheelieRate: number;
  /** 0 is seated, 1 is up on the pegs. */
  standing: number;
  /** 1 is rested, 0 is out of breath from sprinting on a bicycle. */
  breath: number;
  /** What put the bike down, until the rider is up again. */
  fall: Fall | null;
  /** Radians the bike on the ground has turned away from the way it slides. */
  spin: number;
  spinRate: number;
  crashSecondsLeft: number;
  crashes: number;
  scraping: boolean;
  /** 1 while the bike touches the barrier. It fades, since a touch can be shorter than a frame. */
  barrierTouch: number;
  finished: boolean;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const approach = (value: number, target: number, change: number) =>
  value < target ? Math.min(value + change, target) : Math.max(value - change, target);

export function startingState(s = 10, d = LANE_CENTER): RideState {
  return {
    s, d, heading: 0, speed: 0, acceleration: 0, engineSpeed: 0, gear: 0, gearLever: 0, shift: 0, clutch: 0, lean: 0, leanRate: 0,
    isClutchIn: false, biteSecondsLeft: 0, effort: 0,
    frontSlide: 0, rearSlide: 0, unsteadiness: 0, swayPhase: 0, frontGripUse: 0, rearGripUse: 0,
    frontHeat: 0, rearHeat: 0, frontLock: 0, rearLock: 0,
    frontHeight: 0, frontHeightRate: 0, rearHeight: 0, rearHeightRate: 0,
    frontPush: 0, rearPush: 0, frontJolt: 0, rearJolt: 0,
    wheelie: 0, wheelieRate: 0, standing: 0, breath: 1,
    fall: null, spin: 0, spinRate: 0, crashSecondsLeft: 0, crashes: 0, scraping: false, barrierTouch: 0, finished: false,
  };
}

/** The same ride on another bike, which can have fewer gears. */
export function rideOnWith(state: RideState, tuning: BikeTuning): RideState {
  return { ...state, gear: Math.min(state.gear, tuning.gearSpeeds.length - 1) };
}

/** How a tyre is used besides its load. `lock` and `sidewaysLoss` say how much of its hold a locked wheel has given up. */
interface TyreUse { cornering: number; grip: number; lock: number; sidewaysLoss: number; demandCost?: number }

/** What a tyre gives of the asked braking or driving force, since cornering takes its share of the grip first. */
function tyreForce(demand: number, load: number, { cornering, grip, lock, sidewaysLoss, demandCost = 1 }: TyreUse) {
  const limit = load * grip;
  const sideways = (cornering * load) / GRAVITY / (1 - sidewaysLoss * lock);
  const available = Math.sqrt(Math.max(limit ** 2 - sideways ** 2, 0.01)) / demandCost;
  const braking = available * (1 - LOCKED_BRAKE_LOSS * lock);
  const force = clamp(demand, -braking, available);
  const used = Math.max(demand * demandCost, -HARDEST_BRAKE_USE * limit);
  return { force, gripUse: Math.hypot(used, sideways) / limit, spare: (braking + Math.min(demand, 0)) / limit };
}

/** A tyre slides as far as it is overloaded and grips again when the rider eases off. */
function nextSlide(slide: number, gripUse: number, response = SLIDE_RESPONSE): number {
  const target = clamp((gripUse - SLIDE_START) * SLIDE_PER_OVERLOAD, 0, DEEPEST_SLIDE);
  return clamp(slide + (target - slide) * response * STEP_SECONDS, 0, 1);
}

/** A tyre that is barely lost leaves time to save the bike, and one that is asked far too much leaves none. */
function nextUnsteadiness(unsteadiness: number, slide: number, gripUse: number): number {
  if (slide < (unsteadiness > 0 ? DEEP_SLIDE : 1)) return Math.max(unsteadiness - STEADIES_PER_SECOND * STEP_SECONDS, 0);
  if (gripUse < SLIDE_START) return unsteadiness;
  const hope = clamp((HOPELESS_GRIP_USE - gripUse) / (HOPELESS_GRIP_USE - BARELY_LOST_GRIP_USE), 0, 1);
  return hope === 0 ? 1 : Math.min(unsteadiness + STEP_SECONDS / (LONGEST_WOBBLE_SECONDS * hope), 1);
}

/** The bike sways to the side it leans to first, so left and right bends feel alike. An upright one only skids straight on. */
function swayStep({ frontSlide, rearSlide, swayPhase, lean, speed }: RideState): { swayPhase: number; swayPush: number } {
  const slideShare = clamp((Math.max(frontSlide, rearSlide) - SWAY_START) / (1 - SWAY_START), 0, 1);
  const leanShare = Math.min(Math.abs(lean) / REAR_SLIDE_CRASH_LEAN, 1);
  const strength = slideShare * leanShare * clamp(speed / CRASH_MIN_SPEED, 0, 1);
  if (strength === 0) return { swayPhase: 0, swayPush: 0 };
  const side = (swayPhase || lean) < 0 ? -1 : 1;
  const phase = swayPhase + side * SWAY_RATE * STEP_SECONDS;
  return { swayPhase: phase, swayPush: SWAY_PUSH * strength * Math.sin(phase) };
}

function vergeDrag(speed: number, standing: number): number {
  const drag = VERGE_DRAG.walking + (VERGE_DRAG.riding - VERGE_DRAG.walking) * clamp(speed / FULL_VERGE_DRAG_SPEED, 0, 1);
  return drag * (1 - standing * (1 - STANDING_VERGE_DRAG));
}

/** Radians per second the bike turns with the road by itself. On the brakes it runs wide instead of asking more than the tyres have. */
function bendAssist(curvature: number, speed: number, lever: number, grip: number, tuning: BikeTuning): number {
  const wanted = tuning.bendAssist * curvature * speed;
  const most = (BRAKED_ASSIST_SHARE * grip * GRAVITY) / Math.max(speed, 1);
  return wanted + (clamp(wanted, -most, most) - wanted) * lever;
}

/** 0 while the footrest is clear of the road and 1 when it is pressed onto it. */
export function pegScrape(lean: number, tuning: BikeTuning): number {
  return clamp((Math.abs(lean) - tuning.maxLean) / PEG_CLEARANCE + 1, 0, 1);
}

/** Moves one end of the bike on its spring. The road only pushes, so a bike that is thrown up falls back by gravity. */
function springStep(height: number, rate: number, target: number, roadRate: number, tuning: BikeTuning) {
  const damper = clamp(tuning.suspensionDamping * (roadRate - rate), -DAMPER_LIMIT, DAMPER_LIMIT);
  const acceleration = Math.max(tuning.suspensionStiffness * (target - height) + damper, -GRAVITY);
  const nextRate = rate + acceleration * STEP_SECONDS;
  const push = Math.sign(acceleration) * Math.max(Math.abs(acceleration) - SMOOTH_PUSH, 0);
  return { height: height + nextRate * STEP_SECONDS, rate: nextRate, push };
}

const nextJolt = (jolt: number, push: number) =>
  Math.max(jolt - JOLT_FADES_PER_SECOND * STEP_SECONDS, Math.min(Math.max(push, 0) / HARDEST_PUSH, 1), 0);

/** The edge of a pothole pulls the front wheel towards the middle of the hole. */
function edgePull(road: Road, s: number, d: number, speed: number): number {
  const slope = (road.bumpHeight(s, d + EDGE_REACH) - road.bumpHeight(s, d - EDGE_REACH)) / (2 * EDGE_REACH);
  return -clamp(slope, -STEEPEST_EDGE, STEEPEST_EDGE) * EDGE_PULL * clamp(speed / 5, 0, 1);
}

/** How readily a push at the rear wheel lifts the front. A short bike with its weight up high lifts sooner. */
const liftShare = (tuning: BikeTuning) => tuning.massHeightRatio / FRONT_WEIGHT_SHARE;

function kickLift(kick: number, tuning: BikeTuning): number {
  const lift = kick * liftShare(tuning);
  return lift < KICK_LIFT.weakest ? 0 : Math.min(lift, KICK_LIFT.hardest);
}

/** 1 while the engine raises the front with ease, 0 where it only just holds it and less where it cannot. Speed uses power up. */
function spareLift(speed: number, tuning: BikeTuning): number {
  const lift = (tuning.power / Math.max(speed, 1)) * liftShare(tuning);
  return clamp((lift - HOLDING_POWER) / (LIFTING_POWER - HOLDING_POWER), -DEEPEST_SINK, 1);
}

/** A scooter is pulled up by the bars. A bike with a clutch is lifted by its kick, or by an engine that is strong enough. */
function wheelieStep(
  state: RideState, input: RideInput, throttle: number, rearLever: number, drive: number, isClutchIn: boolean, kick: number, tuning: BikeTuning,
) {
  const isDown = state.wheelie === 0;
  const isOpen = throttle > WHEELIE_START_THROTTLE;
  const isMoving = state.speed > WHEELIE_MIN_SPEED;
  const canHold = !state.finished && (hasClutch(tuning) ? !isClutchIn && (isMoving || isOpen) : input.isLifting && isMoving);
  const kickRate = kickLift(kick, tuning);
  const spare = spareLift(state.speed, tuning);
  const isLifted = hasClutch(tuning) ? kickRate > 0 || drive * liftShare(tuning) > GRAVITY : canHold && isOpen && spare > 0;
  if (isDown && !isLifted) return { wheelie: 0, wheelieRate: 0 };
  const heldRate = throttle * (tuning.wheelieRise * spare + tuning.wheelieFall) - tuning.wheelieFall;
  const targetRate = (canHold ? heldRate : -WHEELIE_DROP_RATE) - rearLever * WHEELIE_DROP_RATE;
  const startRate = state.wheelieRate + kickRate;
  const wheelieRate = startRate + (targetRate - startRate) * WHEELIE_RESPONSE * STEP_SECONDS;
  const wheelie = state.wheelie + wheelieRate * STEP_SECONDS;
  return wheelie > 0 ? { wheelie, wheelieRate } : { wheelie: 0, wheelieRate: 0 };
}

export function step(state: RideState, input: RideInput, road: Road, tuning: BikeTuning): RideState {
  if (state.crashSecondsLeft > 0) {
    const down = slideDown(state, road, STEP_SECONDS);
    return down.crashSecondsLeft > 0 ? down : { ...startingState(down.s), crashes: down.crashes };
  }

  const point = road.at(state.s);
  const gripUnder = (shift: number) =>
    tuning.tyreGrip * road.gripAt(state.s + shift * Math.cos(state.heading), state.d + shift * Math.sin(state.heading));
  const steadyGrip = tuning.tyreGrip * road.steadyGripAt(state.s, state.d);
  const throttle = clamp(input.throttle, 0, 1);
  const steer = clamp(input.steer, -1, 1);
  const frontIsUp = state.wheelie > 0;
  const frontLever = frontIsUp ? 0 : clamp(input.frontBrake, 0, 1);
  const rearLever = clamp(input.rearBrake, 0, 1);
  const { speed } = state;
  const isBackingUp = Boolean(input.isBackingUp) && speed <= 0 && throttle === 0 && !state.finished;

  const lever = Math.max(frontLever, rearLever);
  const assist = bendAssist(point.curvature, speed, lever, steadyGrip, tuning);
  const steeredForRider = Math.max((Math.sign(steer) * assist * speed) / GRAVITY, 0);
  const leftForLean = steadyGrip * Math.sqrt(LEAN_GRIP_SHARE ** 2 - (BRAKES_TAKE_FROM_LEAN * lever) ** 2) - lever * steeredForRider;
  const leanLimit = Math.min(tuning.maxLean, Math.atan(Math.max(leftForLean, 0)));
  const targetLean = steer * leanLimit * clamp(speed / 4, 0, 1) * (1 - 0.6 * clamp(state.wheelie / 0.4, 0, 1));
  const leanResponse = tuning.leanResponse * LEAN_QUICKNESS * (1 - SPEED_SLOWS_LEAN * clamp(speed / TOP_SPEED, 0, 1));
  const leanAcceleration = leanResponse ** 2 * (targetLean - state.lean) - 1.9 * leanResponse * state.leanRate;
  const pull = frontIsUp ? 0 : edgePull(road, state.s + tuning.wheelbase / 2, state.d, speed);
  const { swayPhase, swayPush } = swayStep(state);
  const leanRate = state.leanRate + (leanAcceleration + pull + swayPush) * STEP_SECONDS;
  const lean = state.lean + leanRate * STEP_SECONDS;

  const handsOff = 1 - clamp(Math.abs(steer) / HANDS_ON_STEER, 0, 1);
  const selfAlign = SELF_ALIGN * handsOff * state.heading * clamp(speed / 5, 0, 1);
  const assistedYaw = assist - selfAlign;
  const grippingYaw = (GRAVITY * Math.tan(lean) * speed) / (speed ** 2 + 12) + assistedYaw;
  const yawRate = speed < 0 ? speed * steer * BACKING_TURN : grippingYaw * (1 - RUNS_WIDE * state.frontSlide);
  const cornering = speed * yawRate;

  const isClutchIn = hasClutch(tuning) && !state.finished && Boolean(input.isClutchIn);
  const kick = state.isClutchIn && !isClutchIn && !state.finished ? clutchKick(state.engineSpeed, state.gear, speed, tuning) : 0;
  const biteSecondsLeft = isClutchIn ? BITE_SECONDS : Math.max(state.biteSecondsLeft - STEP_SECONDS, 0);
  const isBiting = !isClutchIn && biteSecondsLeft > 0;
  const wantsKick = isClutchIn && throttle > WHEELIE_START_THROTTLE;
  const brakeFade = 1 - Math.min(brakePower(state.frontHeat), brakePower(state.rearHeat));
  const help = tuning.isPedalled || throttle > 0 ? 0 : engineHelp(lever, -state.acceleration, brakeFade, point.grade);
  const effort = nextEffort(state.effort, throttle, STEP_SECONDS, help);
  const riddenGear = nextGear(state.gear, effort, speed, tuning);
  const keepsGear = isBiting || (state.wheelie > 0 && riddenGear < state.gear);
  const gearLever = input.gearLever ?? 0;
  const isManual = input.gearLever !== undefined && hasClutch(tuning) && !state.finished;
  const shiftedGear = wantsKick ? kickGear(speed, tuning) : keepsGear ? state.gear : riddenGear;
  const gear = isManual ? pickedGear(state.gear, gearLever, state.gearLever, speed, tuning) : shiftedGear;
  const shift = nextShift(state.shift, gear - state.gear, STEP_SECONDS);
  const isOpen = isClutchIn || (isManual && isOpenForBlip(shift));
  const engineSpeed = isOpen
    ?nextFreeEngineSpeed(state.engineSpeed, throttle, STEP_SECONDS)
    : nextEngineSpeed(state.engineSpeed, gear, throttle, speed, point.grade, tuning, STEP_SECONDS, isBiting, help);
  const isShifting = !isBiting && isShiftingUp(engineSpeed, gear, speed, tuning);
  const isFreewheeling = isOpen || isShifting;
  const sprinting = tuning.sprint ? throttle * state.standing : 0;
  const breath = clamp(state.breath + (sprinting > 0 ? -sprinting / SPRINT_SECONDS : 1 / REST_SECONDS) * STEP_SECONDS, 0, 1);
  const push = throttle * (1 + (tuning.sprint ?? 0) * state.standing * Math.min(state.breath / PANTING, 1));
  const askedDrive = isFreewheeling ? 0 : push * (isManual ? gearedDrive(gear, speed, tuning) : fullDrive(speed, tuning));
  const engineBraking = isFreewheeling ? 0 : engineBrakingShare(engineSpeed, throttle, speed, tuning) * tuning.engineBrake;
  const standing = approach(state.standing, input.isStanding ? 1 : 0, STEP_SECONDS / STANDING_SECONDS);

  const frontShare = frontIsUp ? 0 : FRONT_WEIGHT_SHARE;
  const loadShift = -tuning.massHeightRatio * state.acceleration;
  const frontLoad = Math.max((GRAVITY + state.frontPush) * frontShare + loadShift, 0.3);
  const rearLoad = Math.max((GRAVITY + state.rearPush) * (1 - frontShare) - loadShift, 0.3);
  const clutch =nextClutch(state.clutch, shift, throttle, speed, tuning, STEP_SECONDS, isClutchIn);
  const frontGrip = gripUnder(tuning.wheelbase / 2);
  const rearGrip = gripUnder(-tuning.wheelbase / 2);
  const demandCost = 1 + LEANED_BRAKE_COST * Math.tan(Math.abs(lean));
  const roadGrip = steadyGrip / tuning.tyreGrip;
  // The fingers ease off as the rider turns in, before the bike has followed.
  const steeredLean = Math.max(Math.abs(lean), Math.abs(targetLean));
  const frontBrake = easedInBend(frontLever * tuning.frontBrake * brakePower(state.frontHeat), { load: frontLoad, grip: frontGrip, cornering, lean: steeredLean, demandCost, roadGrip, lock: state.frontLock }, FRONT_WHEEL);
  const rearTyre = { load: rearLoad, grip: rearGrip, cornering, lean: steeredLean, demandCost: 1, roadGrip, lock: state.rearLock };
  const wheelDrag = isManual && !isFreewheeling
    ? easedInBend(engineBraking, rearTyre, ENGINE_ON_WHEEL) + overRevDrag(engineSpeed, gear, speed, tuning) + revGapDrag(engineSpeed, gear, throttle, speed, tuning)
    : 0;
  const askedRearBrake =rearLever * tuning.rearBrake * brakePower(state.rearHeat);
  const easedRear = easedInBend(askedRearBrake + wheelDrag, rearTyre, REAR_WHEEL);
  const rearBrake = Math.max(easedRear - wheelDrag, 0);
  const drive = tuning.hasTractionControl && roadGrip >= DRY_ROAD
    ? easedInBend(askedDrive, { load: rearLoad, grip: rearGrip, cornering, lean: steeredLean, demandCost: 1, roadGrip, lock: 0 }, REAR_WHEEL)
    : askedDrive;
  const { wheelie, wheelieRate } = wheelieStep(state, input, throttle, rearLever, drive, isClutchIn, kick, tuning);
  const front = tyreForce(-frontBrake, frontLoad, {
    cornering, grip: frontGrip, lock: state.frontLock, sidewaysLoss: FRONT_WHEEL.sidewaysLoss, demandCost,
  });
  const rear = tyreForce(drive - rearBrake - wheelDrag, rearLoad, {
    cornering, grip: rearGrip, lock: state.rearLock, sidewaysLoss: REAR_WHEEL.sidewaysLoss,
  });
  // The brakes only hold a wheel that stands still, however hard they are pulled.
  const frontGripUse = speed > 0 ? front.gripUse : 0;
  const rearGripUse = speed > 0 ? rear.gripUse : 0;
  const frontLock = speed > 0 && !frontIsUp ? nextLock(state.frontLock, front.spare, FRONT_WHEEL, STEP_SECONDS) : 0;
  const rearLock = speed > 0 ? nextLock(state.rearLock, rear.spare, REAR_WHEEL, STEP_SECONDS) : 0;
  const frontHeat = nextHeat(state.frontHeat, frontBrake, frontLock, speed, FRONT_WHEEL, STEP_SECONDS, tuning.brakeHeatRoom);
  const rearHeat = nextHeat(state.rearHeat, rearBrake, rearLock, speed, REAR_WHEEL, STEP_SECONDS, tuning.brakeHeatRoom);
  const frontSlide = nextSlide(state.frontSlide, frontGripUse);
  const rearWheel = -tuning.wheelbase / 2;
  const isGripping = rearGripUse < SLIDE_START;
  const isCaughtByRoad = isGripping && gripUnder(rearWheel) > gripUnder(rearWheel - speed * REGRIP_SECONDS);
  const rearSlide = nextSlide(state.rearSlide, rearGripUse, rearBrake + wheelDrag > drive && !isCaughtByRoad ? BRAKED_REAR_RESPONSE : SLIDE_RESPONSE);

  const isLeaning = Math.abs(lean) > REAR_SLIDE_CRASH_LEAN;
  const rearFallSlide = isLeaning ? rearSlide : 0;
  const isFrontWorse = frontSlide >= rearFallSlide;
  const frontFallUse = frontLock >= 1 ? Math.max(frontGripUse, HOPELESS_GRIP_USE) : frontGripUse;
  const unsteadiness = nextUnsteadiness(state.unsteadiness, Math.max(frontSlide, rearFallSlide), isFrontWorse ? frontFallUse : rearGripUse);

  const surface = road.surfaceAt(state.s, state.d);
  const looseDrag = surface === "verge" ? vergeDrag(speed, standing) : surface === "gravel" ? GRAVEL_DRAG : 0;
  const coasting =
    tuning.rollingDrag + tuning.airDrag * speed ** 2 * (1 + standing * (STANDING_AIR_DRAG - 1)) +
    (isManual ? 0 : engineBraking) + looseDrag;
  // A phone shows no tilt, so a hill has to pull harder than it would to be felt. A rider's legs get no such extra.
  const slope = -GRAVITY * point.grade * Math.cos(state.heading)
    * (tuning.sprint ? 1 : 1 + (SLOPE_FELT - 1) * clamp(speed / SLOPE_FELT_FROM, 0, 1));
  const isHeldStill = speed === 0 && drive + slope <= coasting + frontLever + rearLever;
  const riddenSpeed = isHeldStill
    ? 0
    : Math.max(0, speed + (front.force + rear.force + slope - coasting) * STEP_SECONDS);
  const walkedSpeed = isBackingUp ? approach(speed, -BACKING_SPEED, BACKING_PUSH * STEP_SECONDS) : approach(speed, 0, FEET_STOP * STEP_SECONDS);
  const nextSpeed = isBackingUp || speed < 0 ? walkedSpeed : riddenSpeed;

  const roadScale = Math.max(1 - state.d * point.curvature, 0.2);
  const progress = (nextSpeed * Math.cos(state.heading)) / roadScale;
  const heading = clamp(
    state.heading + (yawRate - point.curvature * progress) * STEP_SECONDS, -0.9, 0.9,
  );
  const sideways = nextSpeed * Math.sin(heading) + Math.sign(cornering) * -frontSlide * 0.8 - LOCKED_REAR_DRIFT * rearLock * rearSlide * lean;
  const s = road.advance(state.s, progress * STEP_SECONDS, state.d);
  const d = state.d + sideways * STEP_SECONDS;

  const wheelOn = (shift: number) => {
    const height = road.bumpHeight(s + shift, d);
    return { height, rate: (height - road.bumpHeight(state.s + shift, state.d)) / STEP_SECONDS };
  };
  const frontRoad = wheelOn(tuning.wheelbase / 2);
  const rearRoad = wheelOn(-tuning.wheelbase / 2);
  const frontSpring = springStep(
    state.frontHeight, state.frontHeightRate, frontRoad.height - loadShift * tuning.suspensionTravel, frontRoad.rate, tuning,
  );
  const rearSpring = springStep(
    state.rearHeight, state.rearHeightRate, rearRoad.height + loadShift * tuning.suspensionTravel, rearRoad.rate, tuning,
  );
  const frontPush = frontIsUp ? 0 : frontSpring.push;
  const feltPush = (push: number, shift: number) =>
    road.surfaceAt(s + shift, d) === "gravel" ? Math.min(push, GRAVEL_RATTLE_PUSH) : push;

  const landingRate = frontIsUp && wheelie === 0 ? state.wheelieRate * 0.4 : 0;

  const next: RideState = {
    ...state,
    s, d, heading, lean, leanRate, frontSlide, rearSlide, unsteadiness, swayPhase, frontGripUse, rearGripUse,
    frontHeat, rearHeat, frontLock, rearLock,
    speed: nextSpeed, engineSpeed, gear, gearLever, shift, clutch, isClutchIn, biteSecondsLeft, effort,
    acceleration: approach(state.acceleration, (nextSpeed - speed) / STEP_SECONDS, 60 * STEP_SECONDS),
    frontHeight: frontSpring.height, frontHeightRate: frontSpring.rate + landingRate,
    rearHeight: rearSpring.height, rearHeightRate: rearSpring.rate,
    frontPush, rearPush: rearSpring.push,
    frontJolt: nextJolt(state.frontJolt, feltPush(frontPush, tuning.wheelbase / 2)),
    rearJolt: nextJolt(state.rearJolt, feltPush(rearSpring.push, -tuning.wheelbase / 2)),
    wheelie, wheelieRate, standing, breath,
    scraping: false,
    barrierTouch: Math.max(state.barrierTouch - JOLT_FADES_PER_SECOND * STEP_SECONDS, 0),
    finished: state.finished || road.progress(s) >= road.length - FINISH_MARGIN,
  };

  const hasSnappedBack = state.rearSlide > DEEP_SLIDE && state.unsteadiness > HIGHSIDE_UNSTEADINESS && isGripping && !isCaughtByRoad;
  if (wheelie > tuning.wheelieLimit) return fallDown(next, "flip");
  if (nextSpeed > CRASH_MIN_SPEED) {
    if (isLeaning && hasSnappedBack) return fallDown(next, "highside");
    if (unsteadiness >= 1) return fallDown(next, isFrontWorse ? "front" : "rear");
  }

  const edge = road.edgeAt(s, Math.sign(d));
  if (Math.abs(d) > edge) {
    const side = Math.sign(d);
    const isWalled = road.isWalled(s, side);
    if (isWalled && sideways * side > BARRIER_CRASH_SPEED && !road.isForkMouth(s, side)) return bounceOffBarrier(fallDown(next, "barrier"), edge);
    next.d = side * edge;
    next.heading = nextSpeed < 0 ? 0 : -side * Math.min(Math.abs(heading) * 0.4, 0.06);
    next.speed *= 0.995;
    // An open forecourt or a bare verge has nothing to scrape along.
    if (isWalled && edge === BARRIER_OFFSET) {
      next.scraping = true;
      next.barrierTouch = 1;
    }
  }
  return next;
}
