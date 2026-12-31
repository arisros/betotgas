import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { startingState } from "../ride/bike";
import { createRoad } from "../road/road";
import {
  PUTU_CAKE_COUNT,
  PUTU_END_D,
  PUTU_START_D,
  PUTU_TRIGGER_AHEAD,
  PUTU_TRIGGER_LEAD_SECONDS,
  PutuVendor,
} from "./putu";
import { Traffic } from "./traffic";

const PUNCAK = createRoad(ROUTES.get("puncak"));

test("vendor waits on the right verge and crosses from right to left as a rider approaches", () => {
  const putu = new PutuVendor(PUNCAK, "seed-a");
  expect(putu.crossings.length).toBeGreaterThanOrEqual(2);
  expect(putu.phase).toBe("waiting");
  expect(putu.d).toBe(PUTU_START_D);
  expect(putu.isWhistling).toBe(true);

  const spot = putu.s;
  // Far rider does not trigger crossing yet (waits until speed-based lead distance)
  putu.step(0.5, [{ s: spot - PUTU_TRIGGER_AHEAD - 40, d: -1.6, speed: 15, isDown: false }], true);
  expect(putu.phase).toBe("waiting");
  expect(putu.d).toBe(PUTU_START_D);

  // Mid-distance rider at cruising speed also waits a little longer so cart meets them near mid-road
  const cruisingLead = 15 * PUTU_TRIGGER_LEAD_SECONDS;
  putu.step(0.5, [{ s: spot - cruisingLead - 15, d: -1.6, speed: 15, isDown: false }], true);
  expect(putu.phase).toBe("waiting");

  // Approaching rider within lead distance triggers crossing from right (+d) to left (-d)
  putu.step(0.5, [{ s: spot - cruisingLead + 5, d: -1.6, speed: 15, isDown: false }], true);
  expect(putu.phase).toBe("crossing");
  const dAfterStart = putu.d;
  expect(dAfterStart).toBeLessThan(PUTU_START_D);

  // Continues moving leftward until reaching the left verge
  for (let i = 0; i < 600; i++) {
    putu.step(1 / 60, [{ s: spot - 50, d: -1.6, speed: 10, isDown: false }], true);
  }
  expect(putu.phase).toBe("crossed");
  expect(putu.d).toBe(PUTU_END_D);
  expect(putu.isWhistling).toBe(true);
});

test("cart is still near the middle of the road when a cruising rider arrives", () => {
  for (const speed of [12, 16, 22]) {
    const putu = new PutuVendor(PUNCAK, `seed-mid-${speed}`);
    const spot = putu.s;
    let riderS = spot - 140;
    while (riderS < spot) {
      putu.step(1 / 60, [{ s: riderS, d: -1.6, speed, isDown: false }], true);
      riderS += speed / 60;
    }
    expect(putu.phase).toBe("crossing");
    expect(putu.d).toBeGreaterThan(-1.5);
    expect(putu.d).toBeLessThan(1.0);
  }
});

test("crashing into the cart tips it over, stops the whistle, and scatters flying kue putu cakes", () => {
  const putu = new PutuVendor(PUNCAK, "seed-crash");
  const spot = putu.s;
  // Move vendor into the left lane where the player rides
  for (let i = 0; i < 220; i++) {
    putu.step(1 / 60, [{ s: spot - 40, d: -1.6, speed: 14, isDown: false }], true);
  }
  expect(putu.phase).toBe("crossing");
  expect(putu.d).toBeLessThan(1);

  const ride = {
    ...startingState(putu.s - 0.1),
    d: putu.d,
    speed: 18,
    heading: 0,
  };
  const { ride: after, hitNow } = putu.checkContact(ride);
  expect(hitNow).toBe(true);
  expect(after.crashes).toBe(1);
  expect(after.crashSecondsLeft).toBeGreaterThan(0);

  expect(putu.phase).toBe("fallen");
  expect(putu.isWhistling).toBe(false);
  expect(putu.cakes).toHaveLength(PUTU_CAKE_COUNT);
  expect(putu.cakes.every((cake) => cake.vy > 2.5)).toBe(true);

  const initialCartS = putu.s;
  const initialVendorD = putu.vendorD;

  // After ~0.35s cakes are airborne above the cart height and cart is tipping over
  for (let i = 0; i < 21; i++) putu.step(1 / 60, [], true);
  expect(putu.cakes.some((cake) => cake.y > 1.8)).toBe(true);
  expect(putu.tipAngle).toBeGreaterThan(0.8);
  expect(putu.s).toBeGreaterThan(initialCartS);
  expect(putu.vendorD).toBeGreaterThan(initialVendorD);

  // After 4 seconds the cart lies on its side and every cake has bounced and settled on the road
  for (let i = 0; i < 240; i++) putu.step(1 / 60, [], true);
  expect(putu.tipAngle).toBeGreaterThan(Math.PI / 2 - 0.1);
  expect(putu.cakes.every((cake) => cake.settled)).toBe(true);
  const spreadS = Math.max(...putu.cakes.map((c) => c.s)) - Math.min(...putu.cakes.map((c) => c.s));
  const spreadD = Math.max(...putu.cakes.map((c) => c.d)) - Math.min(...putu.cakes.map((c) => c.d));
  expect(spreadS).toBeGreaterThan(1.5);
  expect(spreadD).toBeGreaterThan(1.5);
});

test("vendor advances to the next crossing after riders leave the current spot far behind", () => {
  const putu = new PutuVendor(PUNCAK, "seed-advance");
  const firstSpot = putu.anchorS;
  expect(putu.index).toBe(0);
  putu.step(1 / 60, [{ s: firstSpot + 260, d: -1.6, speed: 20, isDown: false }], true);
  expect(putu.index).toBe(1);
  expect(putu.anchorS).toBeGreaterThan(firstSpot + 500);
  expect(putu.phase).toBe("waiting");
  expect(putu.d).toBe(PUTU_START_D);
});

test("traffic vehicles slow down for the crossing putu cart and resume once it crosses", () => {
  const traffic = new Traffic(PUNCAK, "seed-yield");
  const spot = traffic.putu.s;
  // Trigger crossing and move cart into left lane
  for (let i = 0; i < 220; i++) {
    traffic.putu.step(1 / 60, [{ s: spot - 30, d: -1.6, speed: 12, isDown: false }], true);
  }
  expect(traffic.putu.isOnTarmac).toBe(true);
  const vehicle = traffic.vehicles.find((v) => v.direction === 1 && v.isOnRoad)!;
  vehicle.d = traffic.putu.d;
  vehicle.place = traffic.putu.s - PUNCAK.start - 20;
  vehicle.speed = 10;
  const speedBefore = vehicle.speed;
  traffic.update(0.5, [], true);
  expect(vehicle.speed).toBeLessThan(speedBefore);

  // Once the vendor finishes crossing to the left verge, vehicles are no longer blocked
  for (let i = 0; i < 600; i++) {
    traffic.putu.step(1 / 60, [{ s: spot - 30, d: -1.6, speed: 12, isDown: false }], true);
  }
  expect(traffic.putu.phase).toBe("crossed");
  expect(traffic.putu.isOnTarmac).toBe(false);
});
