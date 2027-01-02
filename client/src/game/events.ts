/** In the lobby a room gathers and downloads what it lacks, before the ride. */
export type Screen = "menu" | "lobby" | "ride" | "pause" | "finish";

export interface GameEvents {
  /** The screen that is now showing. */
  screen: Screen;
  /** A rider pressed start. The value is the room code, or null when riding alone. */
  start: string | null;
  /** The ride ended and the menu is back, with a message to show or an empty text. */
  leave: string;
  crash: undefined;
  /** The bike was put somewhere else. The value is how many metres further along the route that is. */
  moved: number;
  /** A picture for the album, with the caption that is printed on it. */
  photo: { picture: Blob; caption: string };
  /** The bike was built again from `game.profile`, which can have changed. */
  profile: undefined;
  /** `game.roster`, `game.ownId`, `game.voicePass` or `game.changeRoomRoute` changed. */
  roster: undefined;
  /** `game.speaking` changed. */
  speaking: undefined;
  /** `game.inVoice` changed. */
  inVoice: undefined;
}

type Listener<Value> = (value: Value) => void;

export class Events<Map> {
  private readonly listeners: { [Name in keyof Map]?: Listener<Map[Name]>[] } = {};

  on<Name extends keyof Map>(name: Name, listener: Listener<Map[Name]>): void {
    (this.listeners[name] ??= []).push(listener);
  }

  emit<Name extends keyof Map>(name: Name, value: Map[Name]): void {
    this.listeners[name]?.forEach((listener) => listener(value));
  }
}
