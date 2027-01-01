import { describe, expect, it } from "vitest";
import { BIKES } from "../../content/catalog";
import batu from "../../content/routes/batu";
import { FORK_START } from "../road/fork";
import { createRoad } from "../road/road";
import { autopilotInput } from "./autopilot";
import { STEP_SECONDS, startingState, step } from "./bike";
import { FADE_START } from "./brakes";

const road = createRoad(batu);

describe("riding to Batu on autopilot", () => {
  it.each(BIKES.all.flatMap((bike) => [["the main road", bike.id, false], ["the Klemuk fork", bike.id, true]] as const))(
    "finishes by %s on the %s without a crash", (_, id, takesFork) => {
      const { tuning } = BIKES.all.find((bike) => bike.id === id)!;
      let state = startingState();
      let wentByFork = false;
      for (let seconds = 0; seconds < 1500 && !state.finished; seconds += STEP_SECONDS) {
        state = step(state, autopilotInput(state, road, tuning, 16, takesFork), road, tuning);
        wentByFork ||= state.s >= FORK_START;
      }
      expect(state.finished).toBe(true);
      expect(state.crashes).toBe(0);
      expect(wentByFork).toBe(takesFork);
    },
  );
});

describe("a thumb held towards the fork at its mouth", () => {
  const { tuning } = BIKES.all[0]!;

  it.each([12, 16, 20, 25])("does not put the bike into the rail at %i m/s", (speed) => {
    for (const steer of [0.4, 0.7, 1]) {
      for (const from of [60, 80, 90]) {
        for (const held of [0.5, 0.8, 1.2]) {
          let state = { ...startingState(from), speed };
          for (let seconds = 0; seconds < 4 && state.s < FORK_START + 40 && !state.fall; seconds += STEP_SECONDS) {
            const throttle = state.speed < speed ? 1 : 0;
            const input = { throttle, frontBrake: 0, rearBrake: 0, isLifting: false, isStanding: false };
            state = step(state, { ...input, steer: seconds < held ? -steer : 0 }, road, tuning);
          }
          expect(state.fall, `steer ${steer} from ${from} for ${held} s`).not.toBe("barrier");
        }
      }
    }
  });
});

describe("the brakes on the way down the fork", () => {
  it("fade for a rider who drags the rear one all the way", () => {
    const { tuning } = BIKES.all[0]!;
    let state = { ...startingState(FORK_START + 500), speed: 12 };
    let hottest = 0;
    while (state.s < FORK_START + 2300 && state.s >= FORK_START) {
      const rider = autopilotInput(state, road, tuning, 12);
      const brake = state.speed > 12 ? 0.6 : 0;
      state = step(state, { ...rider, frontBrake: 0, rearBrake: brake }, road, tuning);
      hottest = Math.max(hottest, state.rearHeat);
    }
    expect(state.crashes).toBe(0);
    expect(hottest).toBeGreaterThan(FADE_START);
  });
});
