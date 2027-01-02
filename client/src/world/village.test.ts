import { describe, expect, it } from "vitest";
import batu from "../content/routes/batu";
import { createRoad } from "../sim/road/road";
import { forkView } from "./fork-view";
import { villagePlots } from "./village";

const road = createRoad(batu);
const view = forkView(road)!;
const plots = villagePlots(view);
const between = (start: number, end: number, side: number) =>
  plots.filter((plot) => plot.s >= start && plot.s < end && Math.sign(plot.d) === side);

describe("the villages on the Songgoriti way", () => {
  it("has houses on both sides of the way through most of both villages", () => {
    for (const [start, end] of [[20, 880], [1800, 2790]] as const) {
      for (let s = start; s + 200 <= end; s += 200) {
        for (const side of [-1, 1]) expect(between(s, s + 200, side).length, `${side} from ${s}`).toBeGreaterThan(0);
      }
    }
  });

  it("leaves the way between them green", () => {
    expect(plots.filter((plot) => plot.s > 900 && plot.s < 1780)).toEqual([]);
  });

  it("keeps every house off the tarmac, also where the way winds back", () => {
    for (let s = 0; s <= view.length; s += 2) {
      const { x, z } = view.toWorld(s, 0);
      for (const plot of plots) {
        expect(Math.hypot(plot.x - x, plot.z - z), `house at ${plot.s}`).toBeGreaterThan(view.halfWidthAt(s) + plot.width / 2);
      }
    }
  });

  it("builds nothing on another road", () => {
    expect(villagePlots(road)).toEqual([]);
  });
});
