import { TRAFFIC_ITEMS, type SwitchedOff } from "../../sim/traffic/items";

/** What is switched off: the rider's own choice alone, and the choice of the leader in a room. */
export class RoomSwitches {
  private isInRoom = false;
  private isLeading = false;
  private leaderId: number | null = null;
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
    this.leaderId = null;
    this.ofRoom = null;
  }

  /** Call when the room has another leader. If that is this rider, they keep what the room had. */
  follow(leaderId: number | null, ownId: number | null): void {
    this.leaderId = leaderId;
    this.isLeading = leaderId !== null && leaderId === ownId;
    if (this.isLeading) this.ofRoom ??= this.own;
  }

  choose(off: SwitchedOff): void {
    if (!this.canChoose) return;
    this.own = off;
    if (this.isInRoom) this.ofRoom = off;
  }

  /** Only the leader counts. A newer game can name items that this one does not have. */
  hear(data: unknown, from: number): void {
    if (from !== this.leaderId || !Array.isArray(data)) return;
    this.ofRoom = new Set(TRAFFIC_ITEMS.filter((item) => data.includes(item)));
  }
}
