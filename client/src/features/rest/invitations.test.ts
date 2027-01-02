import { expect, test } from "vitest";
import { distanceTo, Invitations } from "./invitations";

test("several riders at one spot ask together", () => {
  const invitations = new Invitations();
  expect(invitations.add(3, "Ayu", 1)).toBe(true);
  expect([invitations.spot, invitations.from]).toEqual([1, "Ayu"]);
  invitations.add(4, "Galih", 1);
  invitations.add(5, "Rian", 1);
  expect(invitations.from).toBe("Ayu dan 2 lainnya");
});

test("a rider asks once for a spot, also after the leader said no", () => {
  const invitations = new Invitations();
  invitations.add(3, "Ayu", 1);
  expect(invitations.add(3, "Ayu", 1)).toBe(false);
  invitations.close();
  expect(invitations.add(3, "Ayu", 1)).toBe(false);
  expect(invitations.spot).toBeNull();
  expect(invitations.add(3, "Ayu", 2)).toBe(true);
});

test("another spot waits until the first one is answered", () => {
  const invitations = new Invitations();
  invitations.add(3, "Ayu", 1);
  expect(invitations.add(4, "Galih", 2)).toBe(false);
  invitations.close();
  expect(invitations.add(4, "Galih", 2)).toBe(true);
});

test("says where the spot is", () => {
  expect([distanceTo(310), distanceTo(-120), distanceTo(10)]).toEqual(["300 m di depan", "100 m di belakang", "di dekat lo"]);
});
