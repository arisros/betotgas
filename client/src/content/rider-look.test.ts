import { expect, test } from "vitest";
import { OUTFITS } from "./catalog";
import { dressedAs, HELMETS } from "./rider-look";
import { WARDROBE } from "./wardrobe";

test("without a choice the rider wears the outfit as it comes", () => {
  for (const outfit of OUTFITS.all) {
    expect(dressedAs({ outfit: outfit.id, body: "", helmet: "", build: "" })).toMatchObject(outfit);
  }
});

test("a chosen body and helmet replace the ones of the outfit", () => {
  const worn = dressedAs({ outfit: "touring", body: "female", helmet: "adventure", build: "tall" });
  expect(worn).toMatchObject({ id: "touring", body: "female", helmet: "adventure", build: "tall" });
  expect([...WARDROBE.hair.keys()]).toContain(worn.hair);
  expect(dressedAs({ outfit: "adventure-f", body: "male", helmet: "", build: "" }).hair).toBeUndefined();
});

test("a friend with a choice from a newer version still gets dressed", () => {
  expect(dressedAs({ outfit: "touring", body: "robot", helmet: "jetpack", build: "giant" }))
    .toMatchObject({ body: "male", helmet: "racing", build: "typical" });
});

test("a chosen helmet colour and visor colour go over the ones of the outfit", () => {
  const look = { outfit: "classic", body: "", helmet: "", build: "" };
  const { colors } = OUTFITS.get("classic");
  expect(dressedAs({ ...look, helmetColor: "#23262a", visorColor: "#e8a92c" }).colors)
    .toEqual({ ...colors, helmet: "#23262a", visor: "#e8a92c" });
  expect(dressedAs({ ...look, helmetColor: "", visorColor: "" }).colors).toEqual(colors);
});

test("a rider keeps their own skin in every outfit", () => {
  for (const { id, colors } of OUTFITS.all) {
    const look = { outfit: id, body: "", helmet: "", build: "" };
    expect(dressedAs({ ...look, skinColor: "#654838" }).colors, id).toEqual({ ...colors, skin: "#654838" });
    expect(dressedAs({ ...look, skinColor: "" }).colors, id).toEqual(colors);
  }
});

test("only a plain helmet loses its stripes", () => {
  const isPlain = (helmetStyle: string) =>
    dressedAs({ outfit: "touring", body: "", helmet: "", build: "", helmetStyle }).hasPlainHelmet;
  expect(["plain", "stripes", "", "from-the-future"].map(isPlain)).toEqual([true, false, false, false]);
});

test("every helmet has a name to show", () => {
  for (const { id, name } of HELMETS) expect(name, id).not.toBe(id);
});
