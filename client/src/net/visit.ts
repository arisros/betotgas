const VISIT_VERSION = 1;
const STORAGE_KEY = "betotgas-visitor";
const KEY_BYTES = 16;
const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;
const MAX_RIDE_SECONDS = 86_400;
const MAX_ERRORS = 5;
const MAX_ERROR_LETTERS = 200;

export interface VisitedRide {
  route: string;
  bike: string;
  name: string;
  body: string;
  /** The room code, or null when riding alone. */
  room: string | null;
}

function createKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Random, and only used to count people. It is not the key of the rider's progress. */
function visitorKey(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved;
    const made = createKey();
    localStorage.setItem(STORAGE_KEY, made);
    return made;
  } catch {
    return createKey();
  }
}

/** Tells the server that someone is playing, also when they ride alone. The game never waits for it. */
export class VisitReport {
  private socket: WebSocket | null = null;
  private readonly visitor = visitorKey();
  private readonly page = createKey();
  private ride: (VisitedRide & { number: number }) | null = null;
  private rideStartedAt = 0;
  private isRideKnown = false;
  private crashes = 0;
  private hasFinished = false;
  private rides = 0;
  /** By message, and whether the server has it. */
  private readonly errors = new Map<string, boolean>();
  private failures = 0;
  private isWelcome = false;
  private wasWelcome = false;

  constructor() {
    this.connect();
  }

  startRide(ride: VisitedRide): void {
    this.ride = { ...ride, number: ++this.rides };
    this.rideStartedAt = performance.now();
    this.isRideKnown = false;
    this.crashes = 0;
    this.hasFinished = false;
    this.sendRide();
  }

  crash(): void {
    this.crashes++;
    this.send({ type: "crash" });
  }

  finish(): void {
    this.hasFinished = true;
    this.send({ type: "finish" });
  }

  returnToMenu(): void {
    if (!this.ride) return;
    this.ride = null;
    this.send({ type: "menu" });
  }

  /** Each problem is told once, because a broken frame repeats 60 times a second. */
  error(text: string): void {
    const message = text.slice(0, MAX_ERROR_LETTERS);
    if (this.errors.size >= MAX_ERRORS || this.errors.has(message)) return;
    this.errors.set(message, false);
    this.sendErrors();
  }

  private connect(): void {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/ws/visit`);
    this.socket = socket;
    socket.onopen = () => {
      const { visitor, page, wasWelcome } = this;
      socket.send(JSON.stringify({ type: "hello", version: VISIT_VERSION, visitor, page, resumed: wasWelcome }));
    };
    // The only message is the welcome. Before it, the server may already have given up on this connection.
    socket.onmessage = () => {
      this.failures = 0;
      this.isWelcome = this.wasWelcome = true;
      this.sendRide();
      this.sendErrors();
    };
    socket.onclose = () => {
      this.isWelcome = false;
      const delay = Math.min(FIRST_RETRY_MS * 2 ** this.failures++, MAX_RETRY_MS);
      setTimeout(() => this.connect(), delay);
    };
  }

  private sendRide(): void {
    if (!this.ride) return;
    const seconds = Math.min(Math.round((performance.now() - this.rideStartedAt) / 1000), MAX_RIDE_SECONDS);
    const { ride, crashes, hasFinished: finished, isRideKnown: resumed } = this;
    if (this.send({ type: "ride", ...ride, seconds, crashes, finished, resumed })) this.isRideKnown = true;
  }

  private sendErrors(): void {
    for (const [message, isKnown] of this.errors) {
      if (!isKnown && this.send({ type: "error", message })) this.errors.set(message, true);
    }
  }

  private send(message: object): boolean {
    if (!this.isWelcome || this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }
}
