import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { restSpots } from "../../sim/road/rest-spots";
import { createRoad } from "../../sim/road/road";
import { freePlace, isInCharge, mustMove, Party, placeInOrder, readCall, readGuest } from "./party";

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

test("riders who arrive together all get another place, in any order of arrival", () => {
  const riders = [7, 2, 9, 4];
  const resting = new Map([[2, guest(1)]]);
  const arriving = [4, 7, 9];
  const together = arriving.map((id) => placeInOrder(id, riders, resting, 0));
  expect(together).toEqual([0, 2, 3]);
  const oneByOne = new Map(resting);
  for (const id of arriving) oneByOne.set(id, guest(placeInOrder(id, riders, oneByOne, 0)));
  expect(new Set([...oneByOne.values()].map(({ place }) => place)).size).toBe(4);
  expect(placeInOrder(4, riders, new Map([[2, guest(0, 1)]]), 0)).toBe(1);
});

test("a call is only for a spot that this route has", () => {
  expect(readCall(0, spots)).toBe(0);
  for (const broken of [null, "0", -1, 0.5, spots.length, {}]) expect(readCall(broken, spots)).toBeNull();
});

test("the leader is in charge of a spot, and the riders themselves only where the leader is not", () => {
  const [leader, friend] = [2, 5];
  const together = new Map([[leader, guest(0)], [friend, guest(1)]]);
  expect([leader, friend].map((id) => isInCharge(id, leader, together, 0))).toEqual([true, false]);
  expect(isInCharge(friend, leader, new Map([[friend, guest(1)]]), 0)).toBe(true);
  expect(isInCharge(friend, leader, new Map([[leader, guest(0, 1)], [friend, guest(1)]]), 0)).toBe(true);
  expect(isInCharge(-1, null, new Map(), 0)).toBe(true);
});
