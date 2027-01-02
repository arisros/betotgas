import { expect, test } from "vitest";
import { brakePower } from "../../sim/ride/brakes";
import { heatRing } from "./brake-heat";

test("a cool brake shows no ring", () => {
  for (const heat of [0, 0.1, 0.15]) expect(heatRing(heat).opacity).toBe(0);
});

test("the ring is there before the brake loses force, and red as soon as it does", () => {
  for (let percent = 0; percent <= 100; percent += 5) {
    const heat = percent / 100;
    const { opacity, isFading } = heatRing(heat);
    if (brakePower(heat) < 1) expect({ opacity, isFading }, `heat ${heat}`).toEqual({ opacity: 1, isFading: true });
    else expect(isFading, `heat ${heat}`).toBe(false);
  }
  expect(heatRing(0.4)).toMatchObject({ opacity: 1, isFading: false });
});
