import { expect, test } from "vitest";
import page from "../../index.html?raw";

test("buttons over the road lie above the places for thumbs, and screens above both", () => {
  const order = ["view", "controls", "hud", "screens"].map((id) => page.indexOf(`id="${id}"`));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(0);
});
