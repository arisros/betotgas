import { describe, expect, it } from "vitest";
import batu from "../content/routes/batu";
import { createRoad, TARMAC_HALF_WIDTH } from "../sim/road/road";
import { clearOfFork, clearOfRoad, forkView } from "./fork-view";

const road = createRoad(batu);
const view = forkView(road)!;
const fork = batu.fork!;

describe("the fork seen as a road of its own", () => {
  it("is numbered from 0 to where it comes back", () => {
    expect(view.length).toBeGreaterThan(2500);
    expect(Math.hypot(view.at(0).x - road.at(fork.at).x, view.at(0).z - road.at(fork.at).z)).toBeLessThan(0.01);
    expect(Math.hypot(view.at(view.length).x - road.at(fork.rejoin).x, view.at(view.length).z - road.at(fork.rejoin).z)).toBeLessThan(2);
  });

  it("draws in what is 3.6 m out on the road to the edge of its narrow tarmac", () => {
    const middle = view.toWorld(1000, 0);
    const edge = view.toWorld(1000, TARMAC_HALF_WIDTH);
    expect(Math.hypot(edge.x - middle.x, edge.z - middle.z)).toBeCloseTo(fork.halfWidth);
  });

  it("lies level with the road wherever the two share their tarmac", () => {
    for (const [mouth, end, step] of [[fork.at, 0, 1], [fork.rejoin, view.length, -1]] as const) {
      const beside = Array.from({ length: 401 }, (_, index) => road.at(mouth - 200 + index));
      for (let walked = 0; walked <= 200; walked++) {
        const point = view.at(end + step * walked);
        const gap = (other: (typeof beside)[number]) => Math.hypot(other.x - point.x, other.z - point.z);
        const nearest = beside.reduce((a, b) => (gap(b) < gap(a) ? b : a));
        if (gap(nearest) < 7) expect(Math.abs(point.y - nearest.y), `${end + step * walked} m`).toBeLessThan(0.1);
      }
    }
  });

  it("keeps each road's banks under the other one at the mouths", () => {
    for (const s of [30, view.length - 30]) {
      const { x, y, z } = view.toWorld(s, 0);
      expect(clearOfFork(road).ceiling(x, z)).toBeLessThan(y);
      expect(clearOfFork(road).isOnOtherRoad(x, z)).toBe(true);
    }
    const { x, y, z } = road.toWorld(fork.at, 0);
    expect(clearOfRoad(road).ceiling(x, z)).toBeLessThan(y);
  });

  it("leaves the rest of both roads alone", () => {
    const { x, z } = road.toWorld(2000, 0);
    expect(clearOfFork(road).ceiling(x, z)).toBe(Infinity);
  });
});
