import { describe, expect, it } from "vitest";
import type { Vehicle } from "./fleet";
import { glide } from "./sideways";

const STEP = 1 / 60;

function drive(speed: number, line: number, fastest: number) {
  const vehicle = { d: 0, speed, sideSpeed: 0 } as Vehicle;
  const sideSpeeds = [0];
  for (let step = 0; step < 600 && vehicle.d !== line; step++) {
    Object.assign(vehicle, glide(vehicle, line, STEP, fastest));
    sideSpeeds.push(vehicle.sideSpeed);
  }
  return { vehicle, sideSpeeds };
}

describe("glide", () => {
  it("eases in and out and arrives on the line", () => {
    const { vehicle, sideSpeeds } = drive(20, -2, 2);
    expect(vehicle.d).toBe(-2);
    const jumps = sideSpeeds.slice(1).map((speed, index) => Math.abs(speed - sideSpeeds[index]!));
    expect(Math.max(...jumps)).toBeLessThan(0.15);
    expect(Math.min(...sideSpeeds)).toBeGreaterThanOrEqual(-2);
  });

  it("only creeps aside when it stands still", () => {
    const { vehicle, sideSpeeds } = drive(0, 1.25, 1.2);
    expect(vehicle.d).toBe(1.25);
    expect(Math.max(...sideSpeeds)).toBeLessThanOrEqual(0.5);
  });
});
