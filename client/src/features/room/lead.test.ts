import { expect, test, vi } from "vitest";

vi.mock("../../game/shell", () => ({ build: vi.fn() }));
const { leadNews } = await import("./lead");

const riders = [{ id: 0, name: "Budi" }, { id: 1, name: "Aris" }];
const leader = (id: number, isStandIn = false) => ({ id, isStandIn });

test("the room hears who stands in and who is back", () => {
  expect(leadNews(leader(1), leader(0, true), riders, 1)).toBe("Budi jadi leader sementara");
  expect(leadNews(leader(0, true), leader(1), riders, 0)).toBe("Aris jadi leader lagi");
  expect(leadNews(leader(0, true), leader(1), riders, 1)).toBe("Lo jadi leader lagi");
});

test("a stand-in who keeps the lead, and a lead that is passed on, are for good", () => {
  expect(leadNews(leader(0, true), leader(0), riders, 0)).toBe("Lo jadi leader");
  expect(leadNews(leader(1), leader(0), riders, 1)).toBe("Budi jadi leader");
});

test("who joins hears only that they stand in, and nothing is said twice", () => {
  expect(leadNews(null, leader(0), riders, 0)).toBe("");
  expect(leadNews(null, leader(0, true), riders, 1)).toBe("");
  expect(leadNews(null, leader(0, true), riders, 0)).toBe("Lo jadi leader sementara");
  expect(leadNews(leader(0, true), leader(0, true), riders, 0)).toBe("");
  expect(leadNews(leader(0), null, [], null)).toBe("");
});
