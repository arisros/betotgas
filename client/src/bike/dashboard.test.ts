import { afterEach, expect, test, vi } from "vitest";
import { Dashboard, type Readings } from "./dashboard";
import { faceGeometry, faceOf, needleAngle, tachometer } from "./dashboard-faces";

afterEach(() => vi.unstubAllGlobals());

test.each(["matic", "matic-sport", "adventure", "ayam-jago", "elang", "raja", "niaga", "tawon", "chopper", "sepeda", "trail", "kilat"])("the %s dashboard is drawn again only when something on it changes", (bike) => {
  const fillText = vi.fn();
  const context = new Proxy({ fillText, canvas: {} } as Record<string, unknown>, { get: (target, name) => target[String(name)] ?? (() => {}) });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
  const dashboard = new Dashboard(faceOf(bike, false), small);
  const readings: Readings = {
    kilometresPerHour: 40, engineSpeed: 0.5, gear: 3, fuel: 0.9, time: "07:45",
    isLeftLit: false, isRightLit: false, isHighBeam: false, isFuelLow: false, hasStalled: false, isSliding: false,
  };
  const isDrawnFor = (change: Partial<Readings>) => {
    fillText.mockClear();
    dashboard.show({ ...readings, ...change });
    return fillText.mock.calls.length > 0;
  };
  expect(isDrawnFor({})).toBe(true);
  expect(isDrawnFor({ fuel: 0.899, engineSpeed: 0.5001 })).toBe(false);
  expect(isDrawnFor({ time: "07:46" })).toBe(true);
  expect(isDrawnFor({ time: "07:46", isSliding: true })).toBe(true);
  expect(isDrawnFor({ time: "07:46", isSliding: true, fuel: 0.5 })).toBe(true);
});

const small = { idleRpm: 1500, limiterRpm: 9000, gears: 4 };
const fast = { idleRpm: 1500, limiterRpm: 14000, gears: 6 };

test("an engine that revs higher has a longer scale", () => {
  expect(tachometer(small, 0).bars).toBe(18);
  expect(tachometer(fast, 0).bars).toBe(28);
});

test("the scale shows idle at rest and is full at the limiter", () => {
  expect(tachometer(small, 0).lit).toBe(3);
  expect(tachometer(small, 1).lit).toBe(18);
  expect(tachometer(small, 1.2).lit).toBe(18);
});

test("only the top of the scale is red", () => {
  const { bars, redFrom } = tachometer(fast, 0.5);
  expect(redFrom).toBeGreaterThan(bars * 0.8);
  expect(redFrom).toBeLessThan(bars);
});

test("the needle rests on zero, moves clockwise and stops just past the scale", () => {
  const dial = { from: 1, to: 5 };
  expect(needleAngle(dial, 0)).toBe(1);
  expect(needleAngle(dial, 60)).toBeGreaterThan(needleAngle(dial, 40));
  expect(needleAngle(dial, 300)).toBe(needleAngle(dial, 200));
  expect(needleAngle(dial, 300)).toBeLessThan(5.2);
});

test("a scooter has another face than a bike with gears, also when the bike is new", () => {
  expect(faceOf("matic", true)).not.toBe(faceOf("adventure", false));
  expect(faceOf("new-scooter", true)).toBe(faceOf("matic", true));
  expect(faceOf("new-bike", false)).toBe(faceOf("adventure", false));
});

test.each(["matic", "matic-sport", "adventure", "ayam-jago", "elang", "raja", "niaga", "tawon", "chopper", "sepeda", "trail", "kilat"])("the %s face keeps its size, shows no stretched edges and faces the rider", (bike) => {
  const face = faceOf(bike, false);
  const geometry = faceGeometry(face);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  expect(max.x - min.x).toBeGreaterThan(face.width * 0.95);
  expect(max.y - min.y).toBeCloseTo(face.height);
  expect(geometry.getAttribute("normal").getZ(0)).toBe(1);
  for (const share of geometry.getAttribute("uv").array) expect(share).toBeCloseTo(Math.min(Math.max(share, 0), 1));
});

test("an electric bike shows its charge, and neither revs nor a gear", () => {
  const face = faceOf("matic", true);
  const draw = vi.spyOn(face, "draw").mockImplementation(() => {});
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ canvas: {}, fillRect() {} }) }) });
  new Dashboard(face, { idleRpm: 0, limiterRpm: 6000, gears: 0, isElectric: true }).show({
    kilometresPerHour: 0, engineSpeed: 0, gear: 1, fuel: 0.5,
    isLeftLit: false, isRightLit: false, isHighBeam: false, isFuelLow: false, hasStalled: false, isSliding: false,
  });
  expect(draw.mock.calls[0]![1]).toMatchObject({ revs: undefined, gear: undefined, fuelSteps: 3, charge: 50, isElectric: true });
  draw.mockRestore();
});
