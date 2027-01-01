import { expect, test } from "vitest";
import { ROUTES } from "../content/catalog";
import { createRoad } from "../sim/road/road";
import { AIRS, copyOfAir, mixAirs, skyAt } from "./air";

test("a route without skies keeps its time of day", () => {
  expect(skyAt({}, 500)).toEqual({ from: "dusk", to: "dusk", share: 0 });
  expect(skyAt({ air: "morning" }, 500)).toMatchObject({ from: "morning", share: 0 });
});

test("a sky is reached at its place and held between two of the same name", () => {
  const skies = [{ s: 100, sky: "sunrise" }, { s: 300, sky: "cloudy" }, { s: 500, sky: "cloudy" }] as const;
  expect(skyAt({ skies }, 0)).toMatchObject({ from: "sunrise", share: 0 });
  expect(skyAt({ skies }, 200)).toEqual({ from: "sunrise", to: "cloudy", share: 0.5 });
  expect(skyAt({ skies }, 400)).toMatchObject({ from: "cloudy", to: "cloudy" });
  expect(skyAt({ skies }, 900)).toMatchObject({ from: "cloudy", share: 0 });
});

test("mixing keeps the colours that the shaders hold, and leaves the named skies alone", () => {
  const air = copyOfAir("dusk");
  const { zenith } = air.clear;
  const sunset = AIRS.sunset.clear.zenith.getHex();
  mixAirs(air, { from: "overcast", to: "sunset", share: 1 });
  expect(air.clear.zenith).toBe(zenith);
  expect(zenith.getHex()).toBe(sunset);
  mixAirs(air, { from: "overcast", to: "sunset", share: 0 });
  expect(AIRS.sunset.clear.zenith.getHex()).toBe(sunset);
  expect(air.sunDirection.length()).toBeCloseTo(1);
});

test.each(ROUTES.all.map((route) => [route.id, route] as const))("the skies of %s change slowly, and close before the rain", (_, route) => {
  const { skies = [], wetZone } = route;
  const { length } = createRoad(route);
  expect(new Set(skies.map(({ sky }) => sky)).size).toBeGreaterThanOrEqual(4);
  skies.slice(1).forEach(({ s, sky }, index) => {
    const before = skies[index]!;
    expect(s).toBeGreaterThan(before.s);
    // At 60 km/h every change takes at least 16 seconds.
    if (sky !== before.sky) expect(s - before.s).toBeGreaterThanOrEqual(270);
  });
  expect(skies.at(-1)!.s).toBeLessThanOrEqual(length);
  for (const s of [wetZone.start, wetZone.end]) {
    const { from, to, share } = skyAt(route, s);
    expect(from === to || share < 0.1 ? from : share > 0.9 ? to : "between").toBe("overcast");
  }
});
