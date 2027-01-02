import type { Game } from "../../game/game";
import type { RiderProfile } from "../../content/rider-profile";
import { BENCH, type RestSpot } from "../../sim/road/rest-spots";
import { filmGroup, filmView, filmWalker } from "./film";
import type { Guest } from "./party";
import { isPosing, momentOf, settledAt } from "./visit";
import { Walker } from "./walker";

export { settledAt };

/** Everybody on foot. Loaded when somebody first rests, so the poses stay out of the first download. */
export class RestScene {
  private readonly walkers = new Map<number, Walker>();

  constructor(private readonly game: Game, private readonly spots: readonly RestSpot[]) {}

  show(guests: ReadonlyMap<number, Guest>, lookOf: (id: number) => RiderProfile | undefined): void {
    for (const [id, walker] of this.walkers) {
      if (guests.has(id)) continue;
      walker.dispose();
      this.walkers.delete(id);
    }
    for (const [id, guest] of guests) {
      const look = lookOf(id);
      if (!look) continue;
      const spot = this.spots[guest.spot]!;
      let walker = this.walkers.get(id);
      // Nobody takes the helmet off for a picture only.
      if (!walker) this.walkers.set(id, (walker = new Walker(this.game, look, spot.hasCoffee)));
      walker.show(momentOf(spot, guest, this.isCrowded(guests, guest.spot)));
    }
  }

  film(ownId: number, guests: ReadonlyMap<number, Guest>): void {
    const own = guests.get(ownId)!;
    const spot = this.spots[own.spot]!;
    const walker = this.walkers.get(ownId);
    const moment = momentOf(spot, own);
    if (walker && !moment.isSettled) return filmWalker(this.game, spot, walker.position, moment.rest.act === "walk", own.seconds);
    const isCrowded = this.isCrowded(guests, own.spot);
    const settled = [...guests.values()]
      .filter((guest) => guest.spot === own.spot && isPosing(guest) === isPosing(own))
      .map((guest) => momentOf(spot, guest, isCrowded))
      .filter(({ isSettled }) => isSettled);
    if (isPosing(own)) filmGroup(this.game, spot, settled, own.seconds);
    else filmView(this.game, spot, settled, own.seconds - settledAt(spot, own.place));
  }

  private isCrowded(guests: ReadonlyMap<number, Guest>, spot: number): boolean {
    return [...guests.values()].some((guest) => guest.spot === spot && guest.place >= BENCH.places);
  }
}
