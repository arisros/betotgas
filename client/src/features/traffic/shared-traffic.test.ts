import { expect, test } from "vitest";
import { ROUTES } from "../../content/catalog";
import { createRoad } from "../../sim/road/road";
import { TRAFFIC_ITEMS } from "../../sim/traffic/items";
import { drivenLength, Traffic, type RoadUser } from "../../sim/traffic/traffic";
import { SharedTraffic } from "./shared-traffic";

const PUNCAK = createRoad(ROUTES.get("puncak"));
const LAWU = createRoad(ROUTES.get("lawu"));
const FRAME_MS = 50;
const LARGEST_MESSAGE = 1024;

interface Phone {
  traffic: Traffic;
  shared: SharedTraffic;
  riders: RoadUser[];
  isAwake: boolean;
}

/** Phones in one room. Messages arrive 100 ms late, and `loss` of them never do. */
class TestRoom {
  now = 0;
  sent = 0;
  largest = 0;
  readonly phones: Phone[] = [];
  private readonly onTheWay: { at: number; to: Phone; text: string }[] = [];
  private dice = 1;

  constructor(private readonly loss = 0, private readonly road = PUNCAK) {}

  join(token: number, wallClock = this.now, seed = "ABC234"): Phone {
    const traffic = new Traffic(this.road, seed);
    const shared = new SharedTraffic(traffic, this.road.route.id, drivenLength(this.road), token);
    shared.restart(this.now, wallClock);
    const phone = { traffic, shared, riders: [], isAwake: true };
    this.phones.push(phone);
    return phone;
  }

  run(seconds: number): void {
    for (const end = this.now + seconds * 1000; this.now < end; this.now += FRAME_MS) {
      for (const phone of this.phones) if (phone.isAwake) this.frame(phone);
      for (const { to, text } of this.onTheWay.filter(({ at }) => at === this.now)) {
        if (to.isAwake) to.shared.receive(JSON.parse(text), this.now);
      }
    }
  }

  farthestApart(one: Phone, other: Phone): number {
    return Math.max(...one.traffic.vehicles.map((vehicle, index) => {
      const twin = other.traffic.vehicles[index]!;
      return vehicle.isOnRoad && twin.isOnRoad ? Math.abs(one.traffic.shownAt(vehicle) - other.traffic.shownAt(twin)) : 0;
    }));
  }

  private frame(phone: Phone): void {
    const others = this.phones.filter((other) => other !== phone && other.isAwake);
    const message = phone.shared.nextMessage(this.now, others.length > 0);
    if (message) {
      const text = JSON.stringify(message);
      this.sent++;
      this.largest = Math.max(this.largest, new TextEncoder().encode(JSON.stringify({ type: "message", name: "traffic.places", data: message })).length);
      for (const to of others) if (this.roll() >= this.loss) this.onTheWay.push({ at: this.now + 100, to, text });
    }
    phone.traffic.update(FRAME_MS / 1000, phone.riders, !phone.shared.isFollowing(this.now));
  }

  private roll(): number {
    this.dice = (this.dice * 16807) % 2147483647;
    return this.dice / 2147483647;
  }
}

const inFrontOf = (phone: Phone): RoadUser => {
  const vehicle = phone.traffic.vehicles[2]!;
  return { s: vehicle.place + 25, d: vehicle.d, speed: 0, isDown: false };
};

test("a phone on an empty road stays empty beside a phone with all the traffic", () => {
  const room = new TestRoom(0, LAWU);
  const wild = room.join(1);
  const empty = room.join(9);
  empty.traffic.off = new Set(TRAFFIC_ITEMS);
  const rider = { s: 400, d: -1.8, speed: 15, isDown: false };
  wild.riders = [rider];
  empty.riders = [rider];
  const isBusy = ({ traffic }: Phone) => traffic.everyVehicle.some((vehicle) => vehicle.isOnRoad && Math.abs(traffic.shownAt(vehicle) - rider.s) > 250);
  let busySeconds = 0;
  for (let second = 0; second < 60; second++) {
    room.run(1);
    if (isBusy(empty)) busySeconds++;
  }
  expect([isBusy(wild), busySeconds]).toEqual([true, 0]);
  expect(empty.shared.isFollowing(room.now)).toBe(true);
});

test("a phone that joins late sees the traffic that is already there", () => {
  const room = new TestRoom();
  const first = room.join(9);
  first.riders = [inFrontOf(first)];
  room.run(90);
  const late = room.join(1);
  expect(room.farthestApart(first, late)).toBeGreaterThan(50);
  room.run(4);
  expect(room.farthestApart(first, late)).toBeLessThan(2);
  expect(first.shared.isFollowing(room.now)).toBe(false);
  expect(late.shared.isFollowing(room.now)).toBe(true);
});

test("a late phone with a clock that runs behind does not replace the traffic", () => {
  const room = new TestRoom();
  const first = room.join(9, 1_000_000);
  room.run(60);
  const late = room.join(1, 5);
  room.run(5);
  expect(first.shared.isFollowing(room.now)).toBe(false);
  expect(late.shared.isFollowing(room.now)).toBe(true);
});

test("the room stays equal with a third of the messages lost and riders who see different things", () => {
  const room = new TestRoom(0.33);
  const phones = [room.join(3), room.join(1), room.join(2)];
  phones[1]!.riders = [inFrontOf(phones[1]!)];
  room.run(120);
  for (const phone of phones) expect(room.farthestApart(phones[0]!, phone)).toBeLessThan(4);
  expect(phones.filter(({ shared }) => !shared.isFollowing(room.now))).toHaveLength(1);
}, 30_000);

test("another phone takes over when the leader falls asleep, and keeps the lead when it wakes up", () => {
  const room = new TestRoom();
  const [first, second, third] = [room.join(1), room.join(2), room.join(3)];
  room.run(20);
  expect(first.shared.isFollowing(room.now)).toBe(false);
  first.isAwake = false;
  room.run(10);
  expect(second.shared.isFollowing(room.now)).toBe(false);
  expect(room.farthestApart(second, third)).toBeLessThan(2);
  first.isAwake = true;
  first.shared.restart(room.now, room.now);
  room.run(4);
  expect(first.shared.isFollowing(room.now)).toBe(true);
  expect(room.farthestApart(first, second)).toBeLessThan(2);
});

test("messages fit in what the server relays, and a phone alone sends none", () => {
  const room = new TestRoom();
  room.join(2 ** 31 - 1, Date.UTC(2030, 0));
  room.run(5);
  expect(room.sent).toBe(0);
  room.join(2 ** 31 - 2, Date.UTC(2030, 0));
  room.run(30);
  expect(room.sent).toBeGreaterThan(50);
  expect(room.sent).toBeLessThanOrEqual(30 * 5 + 10);
  expect(room.largest).toBeLessThan(LARGEST_MESSAGE);
});

test("wrong data from another phone changes nothing", () => {
  const room = new TestRoom();
  const phone = room.join(5);
  const good = { route: "puncak", born: 0, token: 1, first: 0, places: [500], speeds: [800] };
  const before = JSON.stringify(phone.traffic.vehicles);
  const wrong = [
    null, 5, "places", [], {}, { ...good, route: "bukit-kopi" }, { ...good, born: -1 }, { ...good, born: "0" }, { ...good, token: 1.5 },
    { ...good, first: -1 }, { ...good, first: 9999 }, { ...good, first: phone.traffic.vehicles.length - 1, places: [1, 2], speeds: [1, 2] },
    { ...good, places: [] }, { ...good, places: [NaN] }, { ...good, places: [null] }, { ...good, places: [1e9] }, { ...good, places: { length: 1 } },
    { ...good, speeds: [-1] }, { ...good, speeds: [99999] }, { ...good, speeds: [1, 2] },
    { ...good, places: Array(33).fill(1), speeds: Array(33).fill(1) },
  ];
  for (const data of wrong) phone.shared.receive(data, 0);
  expect(JSON.stringify(phone.traffic.vehicles)).toBe(before);
  phone.shared.receive(good, 0);
  expect(phone.traffic.vehicles[0]!.place).toBe(50);
});

test("friends in a room see the same bus at the same place, and one who joins late too", () => {
  const room = new TestRoom(0.2, LAWU);
  const [first, second] = [room.join(1), room.join(2)];
  const user: RoadUser = { s: 800, d: -1.6, speed: 0, isDown: false };
  first.riders = second.riders = [user];
  const apart = (one: Phone, other: Phone) => {
    const [a, b] = [one.traffic.bus!, other.traffic.bus!];
    expect(a.vehicle.isOnRoad).toBe(b.vehicle.isOnRoad);
    return Math.abs(a.s - b.s) + Math.abs(a.vehicle.d - b.vehicle.d);
  };
  let seen = 0;
  for (let time = 0; time < 40; time++) {
    room.run(1);
    if (!first.traffic.bus!.vehicle.isOnRoad) continue;
    seen++;
    expect(apart(first, second)).toBeLessThan(2);
  }
  expect(seen).toBeGreaterThan(5);
  const late = room.join(3);
  late.riders = [user];
  room.run(4);
  expect(apart(first, late)).toBeLessThan(2);
  expect(room.largest).toBeLessThan(LARGEST_MESSAGE);
});

test("a wrong bus from another phone changes nothing", () => {
  const room = new TestRoom(0, LAWU);
  const phone = room.join(5);
  const good = { route: "lawu", born: 0, token: 1, first: 0, places: [500], speeds: [800] };
  for (const bus of [5, [], [1, 2], [-1, 0, 0], [500, 99999, 0], [500, 0, 9999], [500, 0, NaN]]) phone.shared.receive({ ...good, bus }, 0);
  expect(phone.traffic.bus!.vehicle.isOnRoad).toBe(false);
  phone.shared.receive({ ...good, bus: [1000, 3000, 65] }, 0);
  expect(phone.traffic.bus!.vehicle).toMatchObject({ isOnRoad: true, place: 103, speed: 30, d: 0.65 });
});

test("friends in a room see the same convoy and its left turn signal, and wrong convoy data changes nothing", () => {
  const room = new TestRoom(0.2, PUNCAK);
  const [first, second] = [room.join(1), room.join(2)];
  const user: RoadUser = { s: 120, d: -1.6, speed: 12, isDown: false };
  first.riders = second.riders = [user];
  let seen = 0;
  for (let time = 0; time < 30; time++) {
    user.s += user.speed;
    room.run(1);
    if (!first.traffic.convoy.isOnRoad) continue;
    seen++;
    expect(second.traffic.convoy.isOnRoad).toBe(true);
    expect(second.traffic.convoy.isSignalingLeft).toBe(first.traffic.convoy.isSignalingLeft);
    const apart = Math.max(...first.traffic.convoy.vehicles.map((scooter, index) => {
      const twin = second.traffic.convoy.vehicles[index]!;
      return Math.abs(first.traffic.convoy.sOf(scooter) - second.traffic.convoy.sOf(twin)) + Math.abs(scooter.d - twin.d);
    }));
    expect(apart).toBeLessThan(2);
  }
  expect(seen).toBeGreaterThan(3);
  expect(room.largest).toBeLessThan(LARGEST_MESSAGE);

  const phone = room.join(9);
  const good = { route: "puncak", born: 0, token: 1, first: 0, places: [500], speeds: [800] };
  for (const convoy of [5, [], [[1, 2]], [[-1, 0, 0]], [[500, 99999, 0]], Array(5).fill([500, 900, -100])]) {
    phone.shared.receive({ ...good, convoy, convoySignal: 1 }, 0);
  }
  expect(phone.traffic.convoy.isOnRoad).toBe(false);
  phone.shared.receive({ ...good, convoy: [[2000, 1000, 95], [1938, 1000, 85], [1876, 1000, 100]], convoySignal: 1 }, 0);
  expect(phone.traffic.convoy.isOnRoad).toBe(true);
  expect(phone.traffic.convoy.isSignalingLeft).toBe(true);
  expect(phone.traffic.convoy.vehicles[0]).toMatchObject({ isOnRoad: true, place: 201, speed: 10, d: 0.95 });
});

test("friends in a room see the crossing putu vendor and knocked-over cart together", () => {
  const room = new TestRoom(0, PUNCAK);
  const first = room.join(1, 0);
  room.run(11);
  const second = room.join(2, 11_000);
  const spot = first.traffic.putu.s;
  first.riders = second.riders = [{ s: spot - 35, d: -1.6, speed: 12, isDown: false }];
  room.run(2.5);
  expect(first.traffic.putu.phase).toBe("crossing");
  expect(second.traffic.putu.phase).toBe("crossing");
  expect(Math.abs(first.traffic.putu.d - second.traffic.putu.d)).toBeLessThan(0.5);

  first.traffic.putu.hit(16, 0);
  room.run(1);
  expect(second.traffic.putu.phase).toBe("fallen");
  expect(second.traffic.putu.cakes.length).toBeGreaterThan(0);
  expect(room.largest).toBeLessThan(LARGEST_MESSAGE);
});

test("a malformed putu payload from another phone is ignored", () => {
  const room = new TestRoom(0, PUNCAK);
  const phone = room.join(5);
  const good = { route: "puncak", born: 0, token: 1, first: 0, places: [500], speeds: [800] };
  const initialD = phone.traffic.putu.d;
  for (const putu of [null, 5, [], [0, 9, 0, 0, 0], [-1, 1, 0, 0, 0], [0, 1, 9999, 0, 0], [0, 1, 0, 0, -1]]) {
    phone.shared.receive({ ...good, putu }, 0);
  }
  expect(phone.traffic.putu.phase).toBe("waiting");
  expect(phone.traffic.putu.d).toBe(initialD);
});

/** In this room both SUVs come, early and close together. */
const PAIR_ROOM = "pair5";

test("friends in a room see the same two SUVs, and one who joins late too", () => {
  const room = new TestRoom(0.2, LAWU);
  const [first, second] = [room.join(1, 0, PAIR_ROOM), room.join(2, 0, PAIR_ROOM)];
  const user: RoadUser = { s: 100, d: -1.6, speed: 12, isDown: false };
  first.riders = second.riders = [user];
  /** How far apart the SUVs that both phones have on the road are. */
  const apart = (one: Phone, other: Phone) => Math.max(0, ...one.traffic.suvs.all.map((suv, index) => {
    const twin = other.traffic.suvs.all[index]!;
    return suv.vehicle.isOnRoad && twin.vehicle.isOnRoad ? Math.abs(suv.s - twin.s) + Math.abs(suv.vehicle.d - twin.vehicle.d) : 0;
  }));
  const shown = (phone: Phone) => phone.traffic.suvs.all.map((suv) => `${suv.vehicle.isOnRoad} ${suv.isDone}`).join();
  let seen = 0;
  let unlike = 0;
  for (let time = 0; time < 40; time++) {
    user.s += user.speed;
    room.run(1);
    // News of one coming or going may be a message or two late, but no longer.
    unlike = shown(first) === shown(second) ? 0 : unlike + 1;
    expect(unlike).toBeLessThan(2);
    expect(apart(first, second)).toBeLessThan(2);
    if (first.traffic.suvs.all.every((suv) => suv.vehicle.isOnRoad)) seen++;
  }
  expect(seen).toBeGreaterThan(3);
  const late = room.join(3, room.now, PAIR_ROOM);
  late.riders = [user];
  room.run(4);
  expect(shown(late)).toBe(shown(first));
  expect(apart(first, late)).toBeLessThan(2);
  expect(room.largest).toBeLessThan(LARGEST_MESSAGE);
});

test("wrong SUVs from another phone change nothing", () => {
  const room = new TestRoom(0, LAWU);
  const phone = room.join(5, 0, PAIR_ROOM);
  const good = { route: "lawu", born: 0, token: 1, first: 0, places: [500], speeds: [800] };
  for (const suvs of [5, [], [null], [null, 1], [null, [1, 2, 3]], [null, [500, 99999, 0, 0]], [null, [500, 0, 9999, 0]], [null, [500, 0, 0, 2]]]) {
    phone.shared.receive({ ...good, suvs }, 0);
  }
  expect(phone.traffic.suvs.state()).toEqual([null, null]);
  phone.shared.receive({ ...good, suvs: [0, [1000, 3000, 65, 1]] }, 0);
  const [done, coming] = phone.traffic.suvs.all;
  expect(done!.isDone).toBe(true);
  expect(coming).toMatchObject({ isDone: false, hasPassed: true });
  expect(coming!.vehicle).toMatchObject({ isOnRoad: true, place: 103, speed: 30, d: 0.65 });
});
