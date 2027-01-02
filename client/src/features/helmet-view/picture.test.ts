import { expect, test } from "vitest";
import { HELMET_VIEWS, type HelmetView } from "../../content/helmet-views";
import { HELMETS } from "../../content/rider-look";
import { pixelAt } from "./picture";

const SCREENS = [["sideways", 844, 390], ["upright", 390, 844]] as const;
const views = Object.entries(HELMET_VIEWS) as [string, HelmetView][];
const alphaAt = (view: HelmetView, across: number, up: number, width: number, height: number) =>
  pixelAt(view, [89, 111, 144], across, up, width, height)[3] / 255;

test("every description belongs to a helmet in the wardrobe", () => {
  const helmets = HELMETS.map(({ id }) => id);
  for (const [helmet] of views) expect(helmets).toContain(helmet);
});

test.each(SCREENS)("the road, the hands and the instruments stay clear on a phone held %s", (_, width, height) => {
  for (const [helmet, view] of views) {
    for (const across of [-0.7, -0.4, 0, 0.4, 0.7]) {
      for (const up of [0.6, 0.3, 0, -0.3, -0.6]) {
        expect(alphaAt(view, across, up, width, height), `${helmet} at ${across}, ${up}`).toBeLessThan(0.1);
      }
    }
  }
});

test("a full face helmet is dark all around, and a retro one only at the top", () => {
  const [, width, height] = SCREENS[0];
  const edges = [[0, 1], [0, -1], [1, 0], [-1, 0]] as const;
  const darkEdges = (view: HelmetView) => edges.map(([across, up]) => alphaAt(view, across, up, width, height) > 0.4);
  expect(darkEdges(HELMET_VIEWS.racing!)).toEqual([true, true, true, true]);
  expect(darkEdges(HELMET_VIEWS.classic!)).toEqual([true, false, false, false]);
});
