import type { Leader } from "../../net/room";

export interface Gathering {
  /** Everyone in the room, by the order in which the server seats them. */
  riders: readonly { id: number; name: string }[];
  ownId: number | null;
  leader: Leader | null;
  /** How far each other phone is with its downloads, from 0 to 1. */
  shares: ReadonlyMap<number, number>;
  /** Riders who are on the road already. */
  riding: ReadonlySet<number>;
  isReady: boolean;
}

export interface NextStep {
  /** Whether this rider may start the ride for everyone. */
  canStart: boolean;
  /** The others left, so this phone follows as soon as it can. */
  mustFollow: boolean;
  text: string;
}

export function nextStep({ riders, ownId, leader: lead, shares, riding, isReady }: Gathering): NextStep {
  const leader = riders.find(({ id }) => id === lead?.id);
  if (ownId === null || !lead || !leader) return { canStart: false, mustFollow: false, text: "Nyambung ke room..." };
  if (riding.size > 0) {
    return { canStart: false, mustFollow: isReady, text: "Yang lain udah jalan. Lo nyusul begitu download kelar." };
  }
  if (!isReady) return { canStart: false, mustFollow: false, text: "Lagi download motor dan baju semua rider." };
  if (leader.id !== ownId) return { canStart: false, mustFollow: false, text: `Nunggu ${leader.name}${lead.isStandIn ? " (leader sementara)" : ""} pencet Gas.` };
  const role = lead.isStandIn ? "Lo leader sementara. " : "";
  const late = riders.filter(({ id }) => id !== ownId && (shares.get(id) ?? 0) < 1).map(({ name }) => name);
  if (late.length > 0) {
    const who = late.length === 1 ? late[0] : `${late.length} rider`;
    return { canStart: true, mustFollow: false, text: `${role}${who} masih download. Gas aja, nanti nyusul.` };
  }
  return { canStart: true, mustFollow: false, text: role + (riders.length > 1 ? "Semua siap." : "Ajak teman dulu, atau langsung gas.") };
}
