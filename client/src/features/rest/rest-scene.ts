import type { Game } from "../../game/game";
import type { RiderProfile } from "../../content/rider-profile";
import { BENCH, type RestSpot } from "../../sim/road/rest-spots";
import { filmGroup, filmPose, filmStretch, filmView } from "./film";
import type { Guest } from "./party";
import { isPosing, momentOf, presenceAt, SETTLED_SECONDS } from "./visit";
import { Walker } from "./walker";

export { firstPoseOf, POSES, presenceAt, SETTLED_SECONDS } from "./visit";

/** Everybody on foot. Loaded when somebody first rests, so the poses stay out of the first download. */
export class RestScene {
  private readonly walkers = new Map<number, Walker>();

  constructor(private readonly game: Game, private readonly spots: readonly RestSpot[]) {}

  /** True when a rider here can see who rests at this spot. */
  isInSight({ spot }: Guest): boolean {
    const { road, ride, stage } = this.game;
    return Math.abs(this.spots[spot]!.s - road.progress(ride.s)) < stage.camera.far;
  }

  /**
   * Draws everybody in sight. The clothes of a rider on foot take long to cut, so they are only made for who rests,
   * one rider a frame. Returns true when all of them are dressed.
   */
  show(guests: ReadonlyMap<number, Guest>, lookOf: (id: number) => RiderProfile | undefined, ownId: number): boolean {
    const isResting = guests.has(ownId);
    for (const [id, walker] of this.walkers) {
      const guest = guests.get(id);
      if (guest && this.isInSight(guest)) continue;
      walker.dispose();
      this.walkers.delete(id);
    }
    let isDressed = true;
    let mayDress = true;
    for (const [id, guest] of guests) {
      const look = lookOf(id);
      if (!look || !this.isInSight(guest)) continue;
      let walker = this.walkers.get(id);
      if (!walker || (isResting && !walker.isDetailed)) {
        if (isResting && !mayDress) isDressed = false;
        else {
          walker?.dispose();
          this.walkers.set(id, (walker = new Walker(this.game, look, isResting)));
          mayDress = false;
        }
      }
      const spot = this.spots[guest.spot]!;
      walker?.show(momentOf(spot, guest, this.isCrowded(guests, guest.spot)), id === ownId ? 1 : presenceAt(guest.seconds));
    }
    return isDressed;
  }

  /** Places the camera, or returns false while this rider is not there yet. */
  film(ownId: number, guests: ReadonlyMap<number, Guest>, isChoosing: boolean): boolean {
    const own = guests.get(ownId)!;
    const spot = this.spots[own.spot]!;
    const walker = this.walkers.get(ownId);
    if (!walker) return false;
    const moment = momentOf(spot, own);
    if (!moment.isSettled) {
      filmStretch(this.game, spot, walker.position, own.seconds);
      return true;
    }
    const isCrowded = this.isCrowded(guests, own.spot);
    const settled = [...guests.values()]
      .filter((guest) => guest.spot === own.spot && isPosing(guest) === isPosing(own))
      .map((guest) => momentOf(spot, guest, isCrowded))
      .filter(({ isSettled }) => isSettled);
    if (isPosing(own) && isChoosing) filmPose(this.game, spot, moment, own.seconds);
    else if (isPosing(own)) filmGroup(this.game, spot, settled, own.seconds);
    else filmView(this.game, spot, settled, own.seconds - SETTLED_SECONDS);
    return true;
  }

  private isCrowded(guests: ReadonlyMap<number, Guest>, spot: number): boolean {
    return [...guests.values()].some((guest) => guest.spot === spot && guest.place >= BENCH.places);
  }
}
