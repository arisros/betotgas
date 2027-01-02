const LABEL = "squadline-data";
const CONNECT_MS = 15_000;
const FIRST_RETRY_MS = 5000;
const MAX_RETRY_MS = 60_000;
/** Without a snapshot for this long, the phone goes back to the socket until the lane answers again. */
const TRUST_MS = 1000;
/** A phone that is this far behind leaves states out, since newer ones follow. */
const MAX_WAITING_BYTES = 200;

/**
 * Carries ride states next to the WebSocket, without waiting for lost ones. It uses UDP where the network allows it, and
 * connects again by itself for as long as it is not closed.
 */
export class RideLane {
  private connection: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private heardAt = -Infinity;
  private isClosed = false;

  constructor(private readonly pass: string, private readonly onSnapshot: (snapshot: ArrayBuffer) => void) {
    void this.open();
  }

  get isOpen(): boolean {
    return this.channel?.readyState === "open";
  }

  /** Whether snapshots come in here, so that states do not have to go over the socket too. */
  isTrusted(now: number): boolean {
    return this.isOpen && now - this.heardAt < TRUST_MS;
  }

  send(state: Uint8Array<ArrayBuffer>): void {
    if (this.isOpen && this.channel!.bufferedAmount <= MAX_WAITING_BYTES) this.channel!.send(state);
  }

  close(): void {
    this.isClosed = true;
    this.drop();
  }

  private async open(): Promise<void> {
    const connection = new RTCPeerConnection();
    const channel = connection.createDataChannel(LABEL, { ordered: false, maxRetransmits: 0 });
    this.connection = connection;
    this.channel = channel;
    channel.binaryType = "arraybuffer";
    channel.onopen = () => {
      clearTimeout(this.timer);
      this.failures = 0;
    };
    channel.onmessage = ({ data }) => {
      this.heardAt = performance.now();
      this.onSnapshot(data);
    };
    connection.onconnectionstatechange = () => {
      const isLost = connection.connectionState === "disconnected" || connection.connectionState === "failed";
      if (isLost && connection === this.connection) this.retry();
    };
    this.timer = setTimeout(() => this.retry(), CONNECT_MS);
    try {
      await connection.setLocalDescription(await connection.createOffer());
      const headers = { Authorization: `Bearer ${this.pass}` };
      const reply = await fetch("/api/ride", { method: "POST", headers, body: connection.localDescription!.sdp });
      if (connection !== this.connection) return;
      // The pass is over, or this server has no lanes.
      if (reply.status >= 400 && reply.status < 500) return this.close();
      if (!reply.ok) throw new Error(`status ${reply.status}`);
      await connection.setRemoteDescription({ type: "answer", sdp: await reply.text() });
    } catch {
      if (connection === this.connection) this.retry();
    }
  }

  private retry(): void {
    this.drop();
    if (this.isClosed) return;
    this.timer = setTimeout(() => void this.open(), Math.min(FIRST_RETRY_MS * 2 ** this.failures++, MAX_RETRY_MS));
  }

  private drop(): void {
    clearTimeout(this.timer);
    this.connection?.close();
    this.connection = null;
    this.channel = null;
    this.heardAt = -Infinity;
  }
}
