import { INTO_FORK } from "../road/fork";
import { LANE_CENTER, type Road } from "../road/road";
import { type RideInput, type RideState, SELF_ALIGN } from "./bike";
import { brakePower } from "./brakes";
import { GRAVITY } from "./crash";
import type { BikeTuning } from "./tuning";

const COMFORTABLE_CORNERING = 3.6;

/** Metres from the tarmac to where a finished rider parks, on the verge in front of the plaza. */
const PARKED_OFF = 0.5;
const PARKED_SHARE = 0.62;
/** Metres between two parked riders. */
const SPOT_SPACING = 3.4;
/** Until this close to their spot a rider keeps to the lane, past the bikes that are parked already. */
const PULL_OVER_DISTANCE = 25;
const ROLLING_SPEED = 6;
const GENTLE_BRAKING = 1.6;
const HARDEST_BRAKE = 0.7;
/** Faster than this the bike brakes upright first and pulls over later. */
const PULL_OVER_SPEED = 13;
/** Metres before a fork where the autopilot moves towards it, and how far past what it takes to turn in. */
const FORK_LEAD = 60;
const FORK_MARGIN = 0.5;
/** A careful rider leans less while braking or on gravel, where there is less grip to spare. */
const BRAKING_STEER = 0.5;
const GRAVEL_STEER = 0.35;
/** Metres ahead of and behind the middle of the bike where gravel already counts. */
const GRAVEL_REACH = 2;

const atMost = (steer: number, most: number) => Math.min(Math.max(steer, -most), most);

function steerTowards(d: number, state: RideState, road: Road, tuning: BikeTuning): number {
  const lookAhead = 6 + state.speed * 0.7;
  const wantedHeading = Math.atan2(d - state.d, lookAhead);
  const wantedYaw =
    road.at(road.advance(state.s, state.speed * 0.3, d)).curvature * state.speed * (1 - tuning.bendAssist) +
    (wantedHeading - state.heading) * 1.8 -
    // A bike with a rider on the bars does not turn back along the road by itself.
    state.heading * SELF_ALIGN * Math.min(state.speed / 5, 1);
  const steer = Math.atan((wantedYaw * state.speed) / GRAVITY) / tuning.maxLean;
  const isOnGravel = [-GRAVEL_REACH, 0, GRAVEL_REACH]
    .some((ahead) => road.surfaceAt(road.advance(state.s, ahead, state.d), state.d) === "gravel");
  return isOnGravel ? atMost(steer, GRAVEL_STEER) : steer;
}

/** Where a finished rider stops. Spot 0 is beside the name of the place, and the others lie around it in turn. */
export function parkingPlace(road: Road, spot: number): number {
  const { start, end } = road.plazas.finish;
  const steps = Math.ceil(spot / 2) * (spot % 2 ? -1 : 1);
  return start + (end - start) * PARKED_SHARE + steps * SPOT_SPACING;
}

/** Rolls out after the finish and stops beside the plaza. */
export function arrivalInput(state: RideState, road: Road, tuning: BikeTuning, spot = 0): RideInput {
  const left = parkingPlace(road, spot) - state.s;
  const needed = left > 0.3 ? state.speed ** 2 / (2 * left) : Infinity;
  const frontPower = brakePower(state.frontHeat);
  const fullBraking = tuning.frontBrake * frontPower + tuning.rearBrake * 0.5 * brakePower(state.rearHeat);
  const brake = needed > GENTLE_BRAKING ? Math.min(needed / fullBraking, HARDEST_BRAKE / frontPower, 1) : 0;
  const d = state.speed > PULL_OVER_SPEED || left > PULL_OVER_DISTANCE ? LANE_CENTER : -road.halfWidthAt(state.s) - PARKED_OFF;
  const steer = steerTowards(d, state, road, tuning);
  return {
    throttle: brake === 0 && state.speed < ROLLING_SPEED ? 0.6 : 0, frontBrake: brake, rearBrake: brake * 0.5,
    steer: brake > 0 ? atMost(steer, BRAKING_STEER) : steer, isLifting: false, isStanding: false,
  };
}

/** `takesFork` rides into the fork of the road instead of past it. */
export function autopilotInput(state: RideState, road: Road, tuning: BikeTuning, topSpeed = 16, takesFork = false): RideInput {
  const { fork } = road.route;
  const isTurningIn = takesFork && fork !== undefined && state.s > fork.at - FORK_LEAD && state.s < fork.at;
  const d = isTurningIn ? LANE_CENTER + fork.side * (INTO_FORK + FORK_MARGIN) : LANE_CENTER;
  const steer = steerTowards(d, state, road, tuning);

  // A descent takes some of the braking, so the bike slows down earlier for a bend on one.
  const braking = Math.max(2.5 + Math.min(road.at(state.s).grade, 0) * GRAVITY, 1);
  let wantedSpeed = topSpeed;
  for (let ahead = 0; ahead < 60; ahead += 5) {
    const bend = Math.abs(road.at(road.advance(state.s, ahead, d)).curvature);
    const bendSpeed = Math.sqrt(COMFORTABLE_CORNERING / Math.max(bend, 1e-4));
    wantedSpeed = Math.min(wantedSpeed, Math.sqrt(bendSpeed ** 2 + 2 * braking * ahead));
  }
  const brake = Math.min(Math.max((state.speed - wantedSpeed - 0.5) / 4, 0), 0.6);
  return {
    throttle: state.speed < wantedSpeed ? 1 : 0, frontBrake: brake, rearBrake: brake * 0.5, steer,
    isLifting: false, isStanding: false,
  };
}
