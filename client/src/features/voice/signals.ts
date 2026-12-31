/** What a phone tells the room now and then, because a message can be lost. */
export interface Presence {
  /** Made up for one stay in a room, so it survives a reconnect that changes the player id. */
  me: string;
  name: string;
  isTalking: boolean;
  isListening: boolean;
}

export interface Description {
  me: string;
  to: string;
  kind: "offer" | "answer";
  /** Number of the attempt. An answer repeats the number of its offer. */
  call: number;
  sdp: string;
}

interface Part extends Description {
  part: number;
  parts: number;
}

/** The server drops frames over 1024 bytes, and JSON escapes the line ends. */
export const PART_LENGTH = 600;
const MAX_PARTS = 16;
const MAX_NAME_LENGTH = 24;
const MAX_UNFINISHED = 32;

const isToken = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9]{1,16}$/.test(value);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

export function createToken(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(2)), (value) => value.toString(36)).join("");
}

export function readPresence(data: unknown): Presence | null {
  const { me, name, isTalking, isListening } = (data ?? {}) as Partial<Presence>;
  if (!isToken(me) || typeof name !== "string") return null;
  return { me, name: name.slice(0, MAX_NAME_LENGTH), isTalking: isTalking === true, isListening: isListening === true };
}

export function splitDescription(description: Description): Part[] {
  const { sdp } = description;
  const parts = Math.ceil(sdp.length / PART_LENGTH);
  return Array.from({ length: parts }, (_, part) => ({
    ...description, part, parts, sdp: sdp.slice(part * PART_LENGTH, (part + 1) * PART_LENGTH),
  }));
}

function readPart(data: unknown): Part | null {
  const { me, to, kind, call, part, parts, sdp } = (data ?? {}) as Partial<Part>;
  if (!isToken(me) || !isToken(to) || (kind !== "offer" && kind !== "answer") || typeof sdp !== "string") return null;
  if (!isCount(call) || !isCount(part) || !isCount(parts) || parts > MAX_PARTS || part >= parts) return null;
  return { me, to, kind, call, part, parts, sdp };
}

/** Puts the parts for this phone back together. */
export class DescriptionReader {
  private readonly unfinished = new Map<string, Map<number, string>>();

  constructor(private readonly me: string) {}

  read(data: unknown): Description | null {
    const received = readPart(data);
    if (!received || received.to !== this.me || received.me === this.me) return null;
    const { part, parts, sdp, ...description } = received;
    const key = `${description.me} ${description.kind} ${description.call} ${parts}`;
    const pieces = this.unfinished.get(key) ?? new Map<number, string>();
    pieces.set(part, sdp);
    this.unfinished.delete(key);
    if (pieces.size === parts) {
      return { ...description, sdp: Array.from({ length: parts }, (_, index) => pieces.get(index)).join("") };
    }
    this.unfinished.set(key, pieces);
    if (this.unfinished.size > MAX_UNFINISHED) this.unfinished.delete(this.unfinished.keys().next().value!);
    return null;
  }
}

/** The server cuts off a phone above 30 frames a second, and the ride already takes 10 of them. */
export const SEND_GAP_MS = 200;

export class SlowSender {
  private readonly waiting: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  push(...sends: (() => void)[]): void {
    this.waiting.push(...sends);
    if (this.timer === undefined) this.sendNext();
  }

  clear(): void {
    this.waiting.length = 0;
  }

  private sendNext(): void {
    this.timer = undefined;
    const send = this.waiting.shift();
    if (!send) return;
    this.timer = setTimeout(() => this.sendNext(), SEND_GAP_MS);
    send();
  }
}
