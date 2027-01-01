import { build } from "../../game/shell";
import type { Leader } from "../../net/room";

interface Rider {
  id: number;
  name: string;
}

export const leadTitle = ({ isStandIn }: Leader) => (isStandIn ? "Leader sementara" : "Leader");

/** A crown, which is only an outline for a rider who stands in. */
export function createLeadMark(leader: Leader): HTMLElement {
  const mark = build(`<strong class="lead" role="img"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.500 18.500L2.500 7.500l5.500 4 4-7 4 7 5.500-4-1 11z"/></svg></strong>`);
  mark.title = leadTitle(leader);
  mark.setAttribute("aria-label", leadTitle(leader));
  mark.classList.toggle("is-stand-in", leader.isStandIn);
  return mark;
}

/** What to tell the room when the lead changes hands, or an empty text. */
export function leadNews(before: Leader | null, now: Leader | null, riders: readonly Rider[], ownId: number | null): string {
  const rider = riders.find(({ id }) => id === now?.id);
  if (!now || !rider) return "";
  const who = rider.id === ownId ? "Lo" : rider.name;
  if (!before) return now.isStandIn && rider.id === ownId ? "Lo jadi leader sementara" : "";
  if (before.id === now.id && before.isStandIn === now.isStandIn) return "";
  if (now.isStandIn) return `${who} jadi leader sementara`;
  return before.isStandIn && before.id !== now.id ? `${who} jadi leader lagi` : `${who} jadi leader`;
}
