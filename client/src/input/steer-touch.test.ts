import { describe, expect, it } from "vitest";
import { SteerTouch } from "./steer-touch";

describe("SteerTouch", () => {
  it("starts straight and reaches full lock on both sides", () => {
    const touch = new SteerTouch(1, 200, null);
    expect(touch.steer).toBe(0);
    touch.moveTo(270);
    expect(touch.steer).toBe(1);
    touch.moveTo(200);
    touch.moveTo(130);
    expect(touch.steer).toBe(-1);
  });

  it("reaches full left from a thumb near the side of the screen", () => {
    const touch = new SteerTouch(1, 50, null);
    touch.moveTo(12);
    expect(touch.steer).toBe(-1);
  });

  it("answers at once when a finger that went too far turns back", () => {
    const touch = new SteerTouch(1, 200, null);
    touch.moveTo(400);
    expect(touch.steer).toBe(1);
    touch.moveTo(365);
    expect(touch.steer).toBeCloseTo(0.5);
  });

  it("steers from a press on an arrow without a drag", () => {
    expect(new SteerTouch(1, 40, 114).steer).toBe(-1);
    expect(new SteerTouch(1, 188, 114).steer).toBe(1);
    expect(new SteerTouch(1, 114, 114).steer).toBe(0);
  });

  it("leans gently from an arrow until the finger drags", () => {
    const touch = new SteerTouch(1, 188, 114);
    const gentle = touch.steerPerSecond(0);
    touch.moveTo(160);
    expect(touch.steerPerSecond(0)).toBeGreaterThan(gentle);
  });
});
