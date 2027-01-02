import { TRAFFIC_ITEMS, type SwitchedOff } from "../../sim/traffic/items";

/** What is switched off: the rider's own choice alone, and the choice of the leader in a room. */
export class RoomSwitches {
  private isInRoom = false;
  private isLeading = false;
  /** Null until this phone leads or hears from the leader. */
  private ofRoom: SwitchedOff | null = null;

  constructor(private own: SwitchedOff) {}

  get off(): SwitchedOff {
    if (!this.isInRoom) return this.own;
    // A leader with an older game says nothing and has all the traffic.
    return this.ofRoom ?? new Set();
  }

  get canChoose(): boolean {
    return !this.isInRoom || this.isLeading;
  }

  enter(isRoom: boolean): void {
    this.isInRoom = isRoom;
    this.isLeading = false;
    this.ofRoom = null;
  }

  /** A new leader keeps what the room had. */
  lead(isLeading: boolean): void {
    this.isLeading = isLeading;
    if (isLeading) this.ofRoom ??= this.own;
  }

  choose(off: SwitchedOff): void {
    if (!this.canChoose) return;
    this.own = off;
    if (this.isInRoom) this.ofRoom = off;
  }

  /** `data` comes from another phone. A newer game can name items that this one does not have. */
  hear(data: unknown): void {
    if (!Array.isArray(data) || this.isLeading) return;
    this.ofRoom = new Set(TRAFFIC_ITEMS.filter((item) => data.includes(item)));
  }
}
