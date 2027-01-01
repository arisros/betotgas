import type { RiderProfile } from "../content/rider-profile";
import { decodeSnapshot, encodeRideState, PROTOCOL_VERSION, type NetworkRideState, type PlayerState } from "./codec";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 10_000;
const MAX_BUFFERED_BYTES = 512;

export type RejectReason = "full" | "version" | "invalid";

export interface RosterEntry extends RiderProfile {
  id: number;
}

export interface RoomEvents {
  onRoster(players: RosterEntry[], ownId: number): void;
  onStates(states: PlayerState[], ownId: number): void;
  onMessage(name: string, data: unknown, fromPlayer: number): void;
  /** The route is the one the first rider in the room chose. The voice pass is missing when the server has no voice. */
  onConnectionChange(isConnected: boolean, route?: string, voicePass?: string): void;
  onRejected(reason: RejectReason): void;
}

export function createRoomCode(): string {
  const random = crypto.getRandomValues(new Uint32Array(ROOM_CODE_LENGTH));
  return Array.from(random, (value) => ROOM_CODE_ALPHABET[value % ROOM_CODE_ALPHABET.length]).join("");
}

export function normalizeRoomCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const isValid = code.length === ROOM_CODE_LENGTH && [...code].every((char) => ROOM_CODE_ALPHABET.includes(char));
  return isValid ? code : null;
}

export class Room {
  private socket: WebSocket | null = null;
  private ownId: number | null = null;
  private failedAttempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private sequence = 0;
  /** Intervals that passed without a send. The next one counts them, because friends tell the time by the sequence. */
  private skipped = 0;
  private hasLeft = false;

  constructor(
    readonly code: string,
    private readonly profile: RiderProfile,
    private readonly route: string,
    /** The same for every connection of this phone. */
    private readonly phone: string,
    private readonly events: RoomEvents,
  ) {
    this.connect();
  }

  /** `intervals` is how many send intervals passed since the last call. */
  send(state: Omit<NetworkRideState, "sequence">, intervals: number): void {
    const { socket } = this;
    if (this.ownId === null || socket?.readyState !== WebSocket.OPEN) return;
    this.skipped += intervals;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) return;
    this.sequence = (this.sequence + this.skipped) & 0xffff;
    this.skipped = 0;
    socket.send(encodeRideState({ ...state, sequence: this.sequence }));
  }

  sendMessage(name: string, data: unknown): void {
    if (this.ownId === null || this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "message", name, data }));
  }

  leave(): void {
    this.hasLeft = true;
    clearTimeout(this.retryTimer);
    this.socket?.close();
  }

  private connect(): void {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/ws/${this.code}`);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onopen = () =>
      socket.send(JSON.stringify({ type: "join", version: PROTOCOL_VERSION, route: this.route, phone: this.phone, ...this.profile }));
    socket.onmessage = ({ data }) => {
      if (typeof data === "string") this.receiveControl(data);
      else this.receiveSnapshot(data);
    };
    socket.onclose = () => {
      this.ownId = null;
      if (this.hasLeft) return;
      this.events.onConnectionChange(false);
      const delay = Math.min(FIRST_RETRY_MS * 2 ** this.failedAttempts++, MAX_RETRY_MS);
      this.retryTimer = setTimeout(() => this.connect(), delay);
    };
  }

  private receiveControl(text: string): void {
    const message = JSON.parse(text);
    if (message.type === "welcome") {
      this.ownId = message.id;
      this.failedAttempts = 0;
      this.events.onConnectionChange(true, message.route, message.voice);
    } else if (message.type === "roster" && this.ownId !== null) {
      this.events.onRoster(message.players, this.ownId);
    } else if (message.type === "message") {
      this.events.onMessage(message.name, message.data, message.from);
    } else if (message.type === "rejected") {
      this.leave();
      this.events.onRejected(message.reason);
    }
  }

  private receiveSnapshot(buffer: ArrayBuffer): void {
    const states = decodeSnapshot(buffer);
    if (states && this.ownId !== null) this.events.onStates(states, this.ownId);
  }
}
