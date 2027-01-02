/** What riders who got off ask of the leader: come to this spot too. */
export class Invitations {
  spot: number | null = null;
  private names: string[] = [];
  private readonly heard = new Set<string>();

  /** Each rider asks once for each spot, and repeats only what can get lost. Returns whether this is news. */
  add(rider: number, name: string, spot: number): boolean {
    const key = `${rider}_${spot}`;
    if (this.heard.has(key) || (this.spot !== null && this.spot !== spot)) return false;
    this.heard.add(key);
    this.spot = spot;
    this.names.push(name);
    return true;
  }

  get from(): string {
    const [first, ...others] = this.names;
    return others.length === 0 ? first ?? "" : `${first} dan ${others.length} lainnya`;
  }

  close(): void {
    this.spot = null;
    this.names = [];
  }

  clear(): void {
    this.close();
    this.heard.clear();
  }
}

/** How far a spot is for somebody who rides, in words. */
export function distanceTo(metres: number): string {
  const far = Math.round(Math.abs(metres) / 50) * 50;
  return far === 0 ? "di dekat lo" : `${far} m di ${metres > 0 ? "depan" : "belakang"}`;
}
