import type { RiderProfile } from "../content/rider-profile";
import { decodeSnapshot, encodeRideState, PROTOCOL_VERSION, type NetworkRideState, type PlayerState } from "./codec";
import { RideLane } from "./ride-lane";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 10_000;
const MAX_BUFFERED_BYTES = 512;
/** The server drops a socket that stays silent, so a state goes there now and then while the lane carries them. */
const SOCKET_REPEAT_MS = 5000;

export type RejectReason = "full" | "version" | "invalid";

export interface RosterEntry extends RiderProfile {
  id: number;
}

/** The rider who may start the ride and change the route. */
export interface Leader {
  id: number;
  /** Only until the leader of the room is back. */
  isStandIn: boolean;
}

export interface RoomEvents {
  /** The route changes when the leader takes the room to another one. */
  onRoster(players: RosterEntry[], ownId: number, route: string, leader: Leader): void;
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
  private lane: RideLane | null = null;
  private socketUsedAt = -Infinity;
  private ownId: number | null = null;
  private failedAttempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private sequence = 0;
  /** Intervals that passed without a send. The next one counts them, because friends tell the time by the sequence. */
  private skipped = 0;
  private hasLeft = false;
  /** The profile as the server last got it. */
  private toldProfile = "";

  constructor(
    readonly code: string,
    private profile: RiderProfile,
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
    const now = performance.now();
    const isLaneEnough = this.lane?.isTrusted(now) && now - this.socketUsedAt < SOCKET_REPEAT_MS;
    const usesSocket = !isLaneEnough && socket.bufferedAmount <= MAX_BUFFERED_BYTES;
    if (!usesSocket && !this.lane?.isOpen) return;
    this.sequence = (this.sequence + this.skipped) & 0xffff;
    this.skipped = 0;
    const frame = encodeRideState({ ...state, sequence: this.sequence });
    this.lane?.send(frame);
    if (!usesSocket) return;
    this.socketUsedAt = now;
    socket.send(frame);
  }

  sendMessage(name: string, data: unknown): void {
    if (this.ownId === null || this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "message", name, data }));
  }

  /** Without a connection the others see it once this phone is back. */
  changeProfile(profile: RiderProfile): void {
    this.profile = { ...profile };
    this.tellProfile();
  }

  /** The server listens to the leader only. */
  changeRoute(route: string): void {
    if (this.ownId === null || this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "route", route }));
  }

  /** For good, so a leader gives up the lead. */
  leave(): void {
    if (this.ownId !== null && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "leave" }));
    this.disconnect();
  }

  /** To come back soon. The room keeps the lead for this phone. */
  disconnect(): void {
    this.hasLeft = true;
    clearTimeout(this.retryTimer);
    this.closeLane();
    this.socket?.close();
  }

  private tellProfile(): void {
    const wanted = JSON.stringify(this.profile);
    if (wanted === this.toldProfile || this.ownId === null || this.socket?.readyState !== WebSocket.OPEN) return;
    this.toldProfile = wanted;
    this.socket.send(JSON.stringify({ type: "profile", ...this.profile }));
  }

  private connect(): void {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/ws/${this.code}`);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onopen = () => {
      this.toldProfile = JSON.stringify(this.profile);
      socket.send(JSON.stringify({ type: "join", version: PROTOCOL_VERSION, route: this.route, phone: this.phone, ...this.profile }));
    };
    socket.onmessage = ({ data }) => {
      if (typeof data === "string") this.receiveControl(data);
      else this.receiveSnapshot(data);
    };
    socket.onclose = () => {
      this.ownId = null;
      this.closeLane();
      if (this.hasLeft) return;
      this.events.onConnectionChange(false);
      const delay = Math.min(FIRST_RETRY_MS * 2 ** this.failedAttempts++, MAX_RETRY_MS);
      this.retryTimer = setTimeout(() => this.connect(), delay);
    };
  }

  private closeLane(): void {
    this.lane?.close();
    this.lane = null;
  }

  private receiveControl(text: string): void {
    const message = JSON.parse(text);
    if (message.type === "welcome") {
      this.ownId = message.id;
      this.failedAttempts = 0;
      this.tellProfile();
      this.closeLane();
      if (message.voice && "RTCPeerConnection" in globalThis) {
        this.lane = new RideLane(message.voice, (snapshot) => this.receiveSnapshot(snapshot));
      }
      this.events.onConnectionChange(true, message.route, message.voice);
    } else if (message.type === "roster" && this.ownId !== null) {
      this.events.onRoster(message.players, this.ownId, message.route, message.leader);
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
