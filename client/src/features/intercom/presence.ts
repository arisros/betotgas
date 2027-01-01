/** Which riders are connected to the voice of the room. Every phone says it about itself. */
export class Presence {
  private readonly others = new Set<number>();

  /** `isConnected` comes from another phone. */
  hear(isConnected: unknown, from: number): void {
    if (isConnected === true) this.others.add(from);
    else if (isConnected === false) this.others.delete(from);
  }

  /** Forgets who left, because the next rider can get the same id. */
  keepOnly(roster: readonly { id: number }[]): void {
    for (const id of this.others) if (!roster.some((rider) => rider.id === id)) this.others.delete(id);
  }

  riders(ownId: number | null, isConnected: boolean): ReadonlySet<number> {
    return new Set(isConnected && ownId !== null ? [...this.others, ownId] : this.others);
  }
}

export const isSameGroup = (one: ReadonlySet<number>, other: ReadonlySet<number>) =>
  one.size === other.size && [...one].every((id) => other.has(id));
