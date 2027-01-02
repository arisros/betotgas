import { expect, test } from "vitest";
import { BUILDS } from "../../content/builds";
import { BIKES, OUTFITS } from "../../content/catalog";
import { BIKE_COLORS } from "../../game/profile";
import { BODIES, HELMETS } from "../../content/rider-look";
import { pictureOf } from "./pictures";

test("every choice in the menu has a picture, so run `npm run menu-pictures` after adding one", () => {
  const choices = { bike: BIKES.all, helmet: HELMETS, outfit: OUTFITS.all, body: BODIES, build: BUILDS };
  for (const kind of ["bike", "helmet", "outfit", "body", "build"] as const) {
    for (const { id } of choices[kind]) expect(pictureOf(kind, id), `${kind}-${id}`).toBeDefined();
  }
});

test("a bike with its own paint uses a colour that the menu offers", () => {
  for (const { id, color } of BIKES.all) if (color) expect(BIKE_COLORS, id).toContain(color);
});
