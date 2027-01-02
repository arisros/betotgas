import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { restSpots } from "../../sim/road/rest-spots";
import { createRoad } from "../../sim/road/road";
import { freePlace, mustMove, Party, readGuest } from "./party";

const spots = restSpots(createRoad(ROUTES.get("puncak")));
const guest = (place: number, spot = 0) => ({ spot, place, seconds: 0, pose: 0 });

test("a broken message from another phone is no guest", () => {
  expect(readGuest(guest(3), spots)).toEqual(guest(3));
  for (const broken of [null, 7, {}, guest(10), guest(-1), guest(0.5), guest(0, spots.length), { ...guest(1), seconds: NaN }, { ...guest(1), seconds: "1" }, { ...guest(1), pose: -2 }]) {
    expect(readGuest(broken, spots)).toBeNull();
  }
});

test("a guest's time goes on between messages, until they leave or go silent", () => {
  const party = new Party();
  party.hear(4, guest(0), 1000);
  expect(party.guests(new Set([4]), 3000).get(4)!.seconds).toBe(2);
  expect(party.guests(new Set([4]), 9000).size).toBe(0);
  party.hear(4, guest(0), 9000);
  expect(party.guests(new Set([5]), 9100).size).toBe(0);
  party.hear(4, guest(0), 9000);
  party.hear(4, null, 9100);
  expect(party.guests(new Set([4]), 9100).size).toBe(0);
});

test("everyone gets a place of their own, and the lower id keeps one that two took", () => {
  expect(freePlace([guest(0), guest(1), guest(2, 5)], 0)).toBe(2);
  const both = new Map([[1, guest(0)], [6, guest(0)]]);
  expect(mustMove(6, guest(0), both)).toBe(true);
  expect(mustMove(1, guest(0), both)).toBe(false);
});
