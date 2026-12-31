import type { Description, Presence } from "./signals";

/** Longer than a full room needs to send its offers one after another. */
export const ANSWER_WAIT_MS = 15_000;
export const FORGET_AFTER_MS = 12_000;
export const MAX_ATTEMPTS = 4;
/** More than a room holds, so a phone that makes up friends cannot open lines without end. */
export const MAX_FRIENDS = 16;

/** One voice connection to one friend. */
export interface Line {
  offer(): Promise<string>;
  answer(sdp: string): Promise<string>;
  accept(sdp: string): Promise<void>;
  setMicrophone(track: MediaStreamTrack | null): void;
  setAudible(isAudible: boolean): void;
  close(): void;
}

export interface CallEvents {
  openLine(onState: (state: "connected" | "failed") => void): Line;
  send(description: Description): void;
  onUnreachable(name: string): void;
}

interface Friend {
  presence: Presence;
  seenAt: number;
  line: Line | null;
  call: number;
  attempts: number;
  startedAt: number;
  isConnected: boolean;
}

type Wishes = Pick<Presence, "isTalking" | "isListening">;

export function needsLine(own: Wishes, friend: Wishes): boolean {
  return (own.isTalking && friend.isListening) || (friend.isTalking && own.isListening);
}

/** Keeps a line open to every friend who has something to say or to hear. */
export class Calls {
  private readonly friends = new Map<string, Friend>();
  private wishes: Wishes = { isTalking: false, isListening: true };
  private microphone: MediaStreamTrack | null = null;
  private lastCall = 0;

  constructor(private readonly me: string, private readonly events: CallEvents) {}

  get talking(): string[] {
    return [...this.friends.values()].filter(({ presence }) => presence.isTalking).map(({ presence }) => presence.name);
  }

  setOwn(wishes: Wishes, microphone: MediaStreamTrack | null, now: number): void {
    this.wishes = wishes;
    this.microphone = microphone;
    for (const { line } of this.friends.values()) {
      line?.setMicrophone(microphone);
      line?.setAudible(wishes.isListening);
    }
    this.update(now);
  }

  /** Returns the friend as they were before, or null for a new one. */
  meet(presence: Presence, now: number): Presence | null {
    if (presence.me === this.me) return presence;
    const known = this.friends.get(presence.me);
    const before = known?.presence ?? null;
    if (known) Object.assign(known, { presence, seenAt: now });
    else if (this.friends.size < MAX_FRIENDS) {
      this.friends.set(presence.me, {
        presence, seenAt: now, line: null, call: 0, attempts: 0, startedAt: 0, isConnected: false,
      });
    }
    this.update(now);
    return before;
  }

  /** Call now and then, to try again and to forget who left. */
  update(now: number): void {
    for (const [token, friend] of this.friends) {
      if (now - friend.seenAt > FORGET_AFTER_MS) this.forget(token);
      else if (!needsLine(this.wishes, friend.presence)) {
        // An open line stays, or the first words are lost each time a mic goes on.
        if (!this.wishes.isListening && !friend.presence.isListening) this.hangUp(friend);
        friend.attempts = 0;
      } else if (this.me < token) this.keepCalling(token, friend, now);
    }
  }

  async receive({ me: from, kind, call, sdp }: Description): Promise<void> {
    const friend = this.friends.get(from);
    if (!friend) return;
    if (kind === "answer") {
      if (friend.line && friend.call === call) await friend.line.accept(sdp);
      return;
    }
    // Only the phone with the lower token calls, so two offers never cross.
    if (this.me < from || (friend.line && call <= friend.call)) return;
    const line = this.open(friend, call);
    const answer = await line.answer(sdp);
    if (friend.line === line) this.events.send({ me: this.me, to: from, kind: "answer", call, sdp: answer });
  }

  private forget(token: string): void {
    const friend = this.friends.get(token);
    if (friend) this.hangUp(friend);
    this.friends.delete(token);
  }

  close(): void {
    for (const token of [...this.friends.keys()]) this.forget(token);
  }

  private keepCalling(token: string, friend: Friend, now: number): void {
    if (friend.isConnected || (friend.line && now - friend.startedAt < ANSWER_WAIT_MS)) return;
    if (friend.attempts >= MAX_ATTEMPTS) {
      if (friend.line) this.events.onUnreachable(friend.presence.name);
      this.hangUp(friend);
      return;
    }
    friend.attempts++;
    friend.startedAt = now;
    const call = ++this.lastCall;
    const line = this.open(friend, call);
    line.offer().then(
      (sdp) => {
        if (friend.line === line) this.events.send({ me: this.me, to: token, kind: "offer", call, sdp });
      },
      () => this.hangUp(friend, line),
    );
  }

  private open(friend: Friend, call: number): Line {
    this.hangUp(friend);
    friend.call = call;
    const line = this.events.openLine((state) => {
      if (friend.line !== line) return;
      if (state === "failed") {
        // Keeps the line on the calling side, so the next update waits before it tries again.
        friend.isConnected = false;
        return;
      }
      friend.isConnected = true;
      friend.attempts = 0;
    });
    friend.line = line;
    line.setMicrophone(this.microphone);
    line.setAudible(this.wishes.isListening);
    return line;
  }

  private hangUp(friend: Friend, line = friend.line): void {
    line?.close();
    if (friend.line !== line) return;
    friend.line = null;
    friend.isConnected = false;
  }
}
