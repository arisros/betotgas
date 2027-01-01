import type { RosterEntry } from "../../net/room";

type Rider = Pick<RosterEntry, "id" | "name" | "color">;

/** The server calls a voice by the player id and a number, such as `3-17`. */
export const playerOf = (member: string) => Number.parseInt(member, 10);

/** A reconnect changes the player id, so a mute is kept by how the rider looks in the list. */
export const muteKey = ({ name, color }: Rider) => `${color} ${name}`;

/** Voices whose mute is not what this rider chose, with what it should be. */
export function mutesToChange(
  members: readonly string[], muted: readonly string[], roster: readonly Rider[], chosen: ReadonlySet<string>,
): { member: string; isMuted: boolean }[] {
  return members.flatMap((member) => {
    const rider = roster.find(({ id }) => id === playerOf(member));
    if (!rider) return [];
    const isMuted = chosen.has(muteKey(rider));
    return isMuted === muted.includes(member) ? [] : [{ member, isMuted }];
  });
}
