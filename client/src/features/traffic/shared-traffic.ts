import { FASTEST_BUS } from "../../sim/traffic/bus";
import { FASTEST_SUV, type SuvState } from "../../sim/traffic/suv";
import { FASTEST_CONVOY, MAX_CONVOY_BIKES } from "../../sim/traffic/convoy";
import { BARRIER_OFFSET } from "../../sim/road/road";
import type { VehicleKind } from "../../sim/traffic/fleet";
import { isSwitchedOff } from "../../sim/traffic/items";
import type { PutuPhase } from "../../sim/traffic/putu";
import type { Traffic } from "../../sim/traffic/traffic";

export const PLACES_MESSAGE = "traffic.places";

const PUTU_PHASES: readonly PutuPhase[] = ["waiting", "crossing", "crossed", "fallen"];

const VEHICLES_PER_MESSAGE = 32;
const SEND_INTERVAL_MS = 200;
/** A phone that sends nothing for this long is asleep or gone. */
const SILENCE_MS = 1500;
/** A phone that just joined takes over whatever it hears in this time. */
const SETTLING_MS = 10_000;
const FASTEST_VEHICLE = 20;
const OFF_ROAD = -1;
const BUS_JUMP_DISTANCE = 5;
/** How old the news of the bus usually is. It is fast enough for this to show. */
const BUS_NEWS_SECONDS = 0.1;

/** Whose traffic counts. The oldest wins, and the token decides between two of the same age. */
interface Claim {
  /** Milliseconds on the wall clock of the phone that started this traffic. */
  born: number;
  token: number;
}

interface PlacesMessage extends Claim {
  route: string;
  /** Position in the list of vehicles of the first one in this message. */
  first: number;
  /** Decimetres from where each vehicle came in, or -1 off the road. */
  places: number[];
  /** Centimetres per second. */
  speeds: number[];
  /** Decimetres, centimetres per second and centimetres from the centre line, or null off the road. Missing where no bus runs. */
  bus?: [number, number, number] | null;
  /** For both SUVs: null waiting, 0 done, else the same as `bus` and 1 once it has passed. */
  suvs?: SuvState[];
  /** Same tuple per convoy scooter, or null while the convoy is off the road. */
  convoy?: [number, number, number][] | null;
  /** 1 while every scooter in the convoy blinks its left turn signal. */
  convoySignal?: 0 | 1;
  /** Crossing index, phase code (0..3), d in cm, s in dm, fall time in tenths of a second. */
  putu?: [number, number, number, number, number];
}

const isWhole = (value: unknown, low: number, high: number): value is number =>
  Number.isInteger(value) && (value as number) >= low && (value as number) <= high;

const areWhole = (values: unknown, low: number, high: number): values is number[] =>
  Array.isArray(values) && values.length > 0 && values.length <= VEHICLES_PER_MESSAGE &&
  values.every((value) => isWhole(value, low, high));

const isOlder = (one: Claim, other: Claim) =>
  one.born < other.born || (one.born === other.born && one.token < other.token);

/** Keeps the traffic of one room equal. Every phone drives it, and the phone with the oldest traffic corrects the rest. */
export class SharedTraffic {
  private born = 0;
  private settledAt = 0;
  private quietUntil: number | null = null;
  private leader: (Claim & { heardAt: number }) | null = null;
  private lastSentAt = -Infinity;
  private nextFirst = 0;

  constructor(
    private readonly traffic: Traffic, private readonly route: string, private readonly roadLength: number,
    private readonly token: number,
  ) {}

  /** Call when this phone's traffic is new or was asleep, so older traffic in the room wins. */
  restart(now: number, wallClock: number): void {
    this.born = wallClock;
    this.settledAt = now + SETTLING_MS;
    this.quietUntil = null;
    this.leader = null;
  }

  isFollowing(now: number): boolean {
    if (this.leader && now - this.leader.heardAt > SILENCE_MS) this.leader = null;
    return this.leader !== null;
  }

  /** What to send now, or null. */
  nextMessage(now: number, hasFriends: boolean): PlacesMessage | null {
    if (!hasFriends) {
      this.quietUntil = null;
      return null;
    }
    this.quietUntil ??= now < this.settledAt ? now + SILENCE_MS : now;
    if (this.isFollowing(now) || now < this.quietUntil || now - this.lastSentAt < SEND_INTERVAL_MS) return null;
    this.lastSentAt = now;
    const first = this.nextFirst;
    const part = this.traffic.vehicles.slice(first, first + VEHICLES_PER_MESSAGE);
    this.nextFirst = first + part.length < this.traffic.vehicles.length ? first + part.length : 0;
    return {
      route: this.route, born: this.born, token: this.token, first,
      places: part.map(({ isOnRoad, place }) => (isOnRoad ? Math.round(place * 10) : OFF_ROAD)),
      speeds: part.map(({ speed }) => Math.round(speed * 100)),
      ...this.busState(),
      suvs: this.suvState(),
      ...this.convoyState(),
      ...this.putuState(),
    };
  }

  private busState(): Pick<PlacesMessage, "bus"> {
    if (!this.traffic.bus) return {};
    const { isOnRoad, place, speed, d } = this.traffic.bus.vehicle;
    return { bus: isOnRoad ? [Math.round(place * 10), Math.round(speed * 100), Math.round(d * 100)] : null };
  }

  private suvState(): SuvState[] {
    return this.traffic.suvs.state().map((state) =>
      state && [Math.round(state[0] * 10), Math.round(state[1] * 100), Math.round(state[2] * 100), state[3]]);
  }

  private convoyState(): Pick<PlacesMessage, "convoy" | "convoySignal"> {
    const { convoy } = this.traffic;
    if (!convoy.isOnRoad) return { convoy: null };
    return {
      convoy: convoy.vehicles
        .filter(({ isOnRoad }) => isOnRoad)
        .map(({ place, speed, d }) => [Math.round(place * 10), Math.round(speed * 100), Math.round(d * 100)]),
      convoySignal: convoy.isSignalingLeft ? 1 : 0,
    };
  }

  private putuState(): Pick<PlacesMessage, "putu"> {
    const { putu } = this.traffic;
    if (!putu.isActive) return {};
    return {
      putu: [
        putu.index,
        PUTU_PHASES.indexOf(putu.phase),
        Math.round(putu.d * 100),
        Math.round(putu.s * 10),
        Math.min(Math.round(putu.fallSeconds * 10), 600),
      ],
    };
  }

  receive(data: unknown, now: number): void {
    const message = this.checked(data);
    if (!message || message.token === this.token) return;
    const isFollowing = this.isFollowing(now);
    const isFromLeader = isFollowing && message.token === this.leader!.token;
    const current = isFollowing ? this.leader! : { born: this.born, token: this.token };
    const takesAny = isFromLeader || (!isFollowing && now < this.settledAt);
    if (!takesAny && !isOlder(message, current)) return;
    this.leader = { born: message.born, token: message.token, heardAt: now };
    this.born = message.born;
    this.settledAt = now;
    message.places.forEach((place, index) => {
      this.traffic.correct(message.first + index, place === OFF_ROAD ? null : place / 10, message.speeds[index]! / 100);
    });
    // The sender may not know yet what is switched off in the room.
    const { off, bus, suvs, convoy } = this.traffic;
    const follows = (kind: VehicleKind, isHere: boolean | undefined) => isHere === true || !isSwitchedOff(off, kind);
    if (message.bus === null) bus?.correct(null, 0, 0, BUS_JUMP_DISTANCE);
    else if (message.bus && follows("bus", bus?.vehicle.isOnRoad)) {
      const [place, speed, d] = message.bus;
      const expected = place / 10 + (speed / 100) * BUS_NEWS_SECONDS;
      bus?.correct(Math.min(expected, this.roadLength), speed / 100, d / 100, BUS_JUMP_DISTANCE);
    }
    if (message.suvs && follows("suv", suvs.vehicles.some(({ isOnRoad }) => isOnRoad))) {
      suvs.correct(message.suvs.map((state): SuvState => {
        if (!state) return state;
        const [place, speed, d, passed] = state;
        const expected = place / 10 + (speed / 100) * BUS_NEWS_SECONDS;
        return [Math.min(expected, this.roadLength), speed / 100, d / 100, passed];
      }), BUS_JUMP_DISTANCE);
    }
    if (message.convoy === null) convoy.correct(null, false, BUS_JUMP_DISTANCE);
    else if (message.convoy && follows("scooter", convoy.isOnRoad)) {
      const states = message.convoy.map(([place, speed, d]) => {
        const expected = place / 10 + (speed / 100) * BUS_NEWS_SECONDS;
        return [Math.min(expected, this.roadLength), speed / 100, d / 100] as const;
      });
      convoy.correct(states, message.convoySignal === 1, BUS_JUMP_DISTANCE);
    }
    if (message.putu) {
      const [index, phaseCode, dCm, sDm, fallTenth] = message.putu;
      this.traffic.putu.syncFromNetwork(index, PUTU_PHASES[phaseCode]!, dCm / 100, sDm / 10, fallTenth / 10);
    }
  }

  private checked(data: unknown): PlacesMessage | null {
    if (typeof data !== "object" || data === null) return null;
    const { route, born, token, first, places, speeds, bus, suvs, convoy, convoySignal, putu } = data as Record<string, unknown>;
    const count = this.traffic.vehicles.length;
    if (route !== this.route || !isWhole(born, 0, Number.MAX_SAFE_INTEGER) || !isWhole(token, 0, Number.MAX_SAFE_INTEGER)) return null;
    if (!isWhole(first, 0, count - 1)) return null;
    if (!areWhole(places, OFF_ROAD, Math.ceil(this.roadLength * 10)) || !areWhole(speeds, 0, FASTEST_VEHICLE * 100)) return null;
    if (places.length !== speeds.length || first + places.length > count) return null;
    if (bus !== undefined && bus !== null && !this.isMovingTuple(bus, FASTEST_BUS)) return null;
    if (suvs !== undefined && !this.isSuvStates(suvs)) return null;
    if (convoy !== undefined && convoy !== null && !this.isConvoyState(convoy)) return null;
    if (convoySignal !== undefined && convoySignal !== 0 && convoySignal !== 1) return null;
    if (putu !== undefined && !this.isPutuState(putu)) return null;
    return { route, born, token, first, places, speeds, bus, suvs, convoy, convoySignal, putu };
  }

  private isMovingTuple(value: unknown, fastest: number): value is [number, number, number] {
    if (!Array.isArray(value) || value.length !== 3) return false;
    const [place, speed, d] = value as unknown[];
    return isWhole(place, 0, Math.ceil(this.roadLength * 10)) && isWhole(speed, 0, fastest * 100) &&
      isWhole(d, -BARRIER_OFFSET * 100, BARRIER_OFFSET * 100);
  }

  private isSuvStates(value: unknown): value is SuvState[] {
    return Array.isArray(value) && value.length === this.traffic.suvs.all.length && value.every((state) =>
      state === null || state === 0 || (Array.isArray(state) && state.length === 4 &&
        this.isMovingTuple(state.slice(0, 3), FASTEST_SUV) && (state[3] === 0 || state[3] === 1)));
  }

  private isConvoyState(value: unknown): value is [number, number, number][] {
    return Array.isArray(value) && value.length >= 1 && value.length <= MAX_CONVOY_BIKES &&
      value.every((item) => this.isMovingTuple(item, FASTEST_CONVOY));
  }

  private isPutuState(value: unknown): value is [number, number, number, number, number] {
    if (!Array.isArray(value) || value.length !== 5) return false;
    const [index, phaseCode, dCm, sDm, fallTenth] = value as unknown[];
    const maxIndex = Math.max(this.traffic.putu.crossings.length - 1, 0);
    return isWhole(index, 0, maxIndex) && isWhole(phaseCode, 0, PUTU_PHASES.length - 1) &&
      isWhole(dCm, -BARRIER_OFFSET * 100, BARRIER_OFFSET * 100) &&
      isWhole(sDm, -1000, Math.ceil(this.roadLength * 10) + 1000) &&
      isWhole(fallTenth, 0, 600);
  }
}
