import { expect, test } from "vitest";
import { plateText } from "./plate";

test("a rider without a number gets the same one every time, in the region of the road", () => {
  expect(plateText("", "Budi", "puncak")).toEqual(plateText("", "Budi", "puncak"));
  expect(plateText("", "Budi", "puncak").number).toMatch(/^F \d{4} [A-Z]{2}$/);
  expect(plateText("", "Budi", "lawu").number).toMatch(/^A[DE] /);
});

test("made up numbers stay in the motorbike range and the date in the calendar", () => {
  for (let rider = 0; rider < 500; rider++) {
    const { number, validUntil } = plateText("", `rider ${rider}`, "puncak");
    const digits = Number(number.split(" ")[1]);
    expect(digits).toBeGreaterThanOrEqual(2000);
    expect(digits).toBeLessThanOrEqual(6999);
    expect(validUntil).toMatch(/^(0[1-9]|1[0-2])·(28|29|30|31)$/);
  }
});

test("a chosen number shows as it is", () => {
  expect(plateText("D 1 KOPI", "Budi", "lawu").number).toBe("D 1 KOPI");
});
