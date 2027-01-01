import { expect, test } from "vitest";
import { muteKey, mutesToChange, playerOf } from "./voices";

const galih = { id: 3, name: "Galih", color: "#2a62b8" };
const ayu = { id: 4, name: "Ayu", color: "#f2a413" };

test("a voice belongs to the player id before the number", () => {
  expect(playerOf("3-17")).toBe(3);
  expect(playerOf("0-1")).toBe(0);
});

test("a mute follows the rider to a new connection and a new player id", () => {
  const chosen = new Set([muteKey(galih)]);
  expect(mutesToChange(["3-17", "4-18"], [], [galih, ayu], chosen)).toEqual([{ member: "3-17", isMuted: true }]);
  expect(mutesToChange(["3-17"], ["3-17"], [galih, ayu], chosen)).toEqual([]);
  expect(mutesToChange(["5-20"], [], [{ ...galih, id: 5 }, ayu], chosen)).toEqual([{ member: "5-20", isMuted: true }]);
});

test("whoever gets the old player id is heard", () => {
  const chosen = new Set([muteKey(galih)]);
  expect(mutesToChange(["3-21"], [], [{ ...ayu, id: 3 }], chosen)).toEqual([]);
  expect(mutesToChange(["3-17"], ["3-17"], [galih], new Set())).toEqual([{ member: "3-17", isMuted: false }]);
  expect(mutesToChange(["9-9"], [], [galih], chosen)).toEqual([]);
});
