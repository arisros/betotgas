import type { Game } from "../../game/game";
import type { RiderProfile } from "../../content/rider-profile";
import type { RestSpot } from "../../sim/road/rest-spots";
import { filmGroup, filmWalker } from "./film";
import type { Guest } from "./party";
import { momentOf, settledAt } from "./visit";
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
      let walker = this.walkers.get(id);
      if (!walker) this.walkers.set(id, (walker = new Walker(this.game, look)));
      walker.show(momentOf(this.spots[guest.spot]!, guest));
    }
  }

  film(ownId: number, guests: ReadonlyMap<number, Guest>): void {
    const own = guests.get(ownId)!;
    const spot = this.spots[own.spot]!;
    const walker = this.walkers.get(ownId);
    if (walker && !momentOf(spot, own).isSettled) return filmWalker(this.game, spot, walker.position, own.seconds);
    const settled = [...guests.values()].filter((guest) => guest.spot === own.spot && momentOf(spot, guest).isSettled);
    filmGroup(this.game, spot, settled.map(({ place }) => spot.places[place]!), own.seconds);
  }
}
