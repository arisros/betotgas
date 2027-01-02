import { REST_PLACES, type RestSpot } from "../../sim/road/rest-spots";

/** A rider who is off the bike, as every phone in the room sees them. */
export interface Guest {
  /** Number of the spot along the route. */
  spot: number;
  /** Which of the places and parking spaces is theirs. */
  place: number;
  /** Since they got off. */
  seconds: number;
  pose: number;
}

/** A phone that is silent for this long has gone, as it repeats itself more often. */
const SILENT_MS = 7000;
/** Longer than anybody rests, so a broken message cannot break the picture. */
const LONGEST_REST = 86_400;

const isWholeBelow = (value: unknown, limit: number): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) < limit;

/** Number of the spot that the leader calls everybody to. */
export const readCall = (data: unknown, spots: readonly RestSpot[]): number | null => (isWholeBelow(data, spots.length) ? data : null);

/** Messages come from other phones, so nothing in them is trusted. */
export function readGuest(data: unknown, spots: readonly RestSpot[]): Guest | null {
  if (typeof data !== "object" || data === null) return null;
  const { spot, place, seconds, pose } = data as Record<keyof Guest, unknown>;
  const isValid = isWholeBelow(spot, spots.length) && isWholeBelow(place, REST_PLACES) && isWholeBelow(pose, 1000)
    && typeof seconds === "number" && seconds >= 0 && seconds < LONGEST_REST;
  return isValid ? { spot, place, seconds, pose } : null;
}

/** Who rests where, by player id. */
export class Party {
  private readonly known = new Map<number, Guest & { heardAt: number }>();

  get isEmpty(): boolean {
    return this.known.size === 0;
  }

  hear(id: number, guest: Guest | null, now: number): void {
    if (guest) this.known.set(id, { ...guest, heardAt: now });
    else this.known.delete(id);
  }

  /** Forgets those who left the room or went silent, and returns the others with the time they have now. */
  guests(present: ReadonlySet<number>, now: number): Map<number, Guest> {
    const here = new Map<number, Guest>();
    for (const [id, { heardAt, ...guest }] of this.known) {
      if (!present.has(id) || now - heardAt > SILENT_MS) this.known.delete(id);
      else here.set(id, { ...guest, seconds: guest.seconds + (now - heardAt) / 1000 });
    }
    return here;
  }

  clear(): void {
    this.known.clear();
  }
}

/** The best place at a spot that nobody has. A full room has as many riders as there are places. */
export function freePlace(guests: Iterable<Guest>, spot: number): number {
  const taken = new Set([...guests].filter((guest) => guest.spot === spot).map(({ place }) => place));
  for (let place = 0; place < REST_PLACES; place++) if (!taken.has(place)) return place;
  return 0;
}

/** A place for each rider who arrives in the same moment. Every phone counts the same way, so no two pick one. */
export function placeInOrder(ownId: number, riders: Iterable<number>, guests: ReadonlyMap<number, Guest>, spot: number): number {
  const taken = new Set([...guests].filter(([id, guest]) => id !== ownId && guest.spot === spot).map(([, { place }]) => place));
  const free = Array.from({ length: REST_PLACES }, (_, place) => place).filter((place) => !taken.has(place));
  const arriving = [...new Set([...riders, ownId])].filter((id) => id === ownId || guests.get(id)?.spot !== spot).sort((a, b) => a - b);
  return free[arriving.indexOf(ownId)] ?? 0;
}

/** The leader takes the picture and says when everybody rides on. Each rider does so alone while the leader is somewhere else. */
export const isInCharge = (id: number, leaderId: number | null, guests: ReadonlyMap<number, Guest>, spot: number): boolean =>
  leaderId === null || id === leaderId || guests.get(leaderId)?.spot !== spot;

/** Two riders can take one place in the same moment. The one with the higher id moves on. */
export function mustMove(ownId: number, own: Guest, guests: ReadonlyMap<number, Guest>): boolean {
  return [...guests].some(([id, guest]) => id < ownId && guest.spot === own.spot && guest.place === own.place);
}
