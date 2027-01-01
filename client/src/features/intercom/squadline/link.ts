import { CHANNEL, parse, type FromServer, type ToServer } from "./protocol";
import { tuned, type SoundSettings } from "./sound-settings";

/** How long a connection may look broken before it is replaced. */
const PATIENCE_MS = 1500;
const CONNECT_MS = 15_000;

export interface LinkEvents {
  connected(): void;
  lost(): void;
  message(message: FromServer): void;
  voice(slot: number, track: MediaStreamTrack): void;
}

/** One connection to the server. It is thrown away when it breaks. */
export class Link {
  readonly #connection = new RTCPeerConnection();
  readonly #line: RTCRtpTransceiver;
  readonly #control: RTCDataChannel;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isClosed = false;

  constructor(slots: number, private readonly events: LinkEvents) {
    this.#line = this.#connection.addTransceiver("audio", { direction: "sendonly" });
    const lines = Array.from({ length: slots }, () => this.#connection.addTransceiver("audio", { direction: "recvonly" }));
    this.#control = this.#connection.createDataChannel(CHANNEL);
    this.#connection.ontrack = ({ track, transceiver }) => this.events.voice(lines.indexOf(transceiver), track);
    this.#connection.onconnectionstatechange = () => this.#follow();
    this.#control.onmessage = ({ data }) => {
      const message = parse(data);
      if (message && !this.#isClosed) this.events.message(message);
    };
  }

  async open(exchange: (offer: string) => Promise<string>, sound: SoundSettings): Promise<void> {
    this.#loseAfter(CONNECT_MS);
    await this.#connection.setLocalDescription(await this.#connection.createOffer());
    const answer = await exchange(this.#connection.localDescription!.sdp);
    if (!this.#isClosed) await this.#connection.setRemoteDescription({ type: "answer", sdp: tuned(answer, sound) });
  }

  get isConnected(): boolean {
    return this.#connection.connectionState === "connected";
  }

  send(track: MediaStreamTrack | null): void {
    this.#line.sender.replaceTrack(track).catch(() => {});
  }

  tell(message: ToServer): void {
    if (this.#control.readyState === "open") this.#control.send(JSON.stringify(message));
  }

  close(): void {
    this.#isClosed = true;
    clearTimeout(this.#timer);
    this.#connection.close();
  }

  #follow(): void {
    if (this.#isClosed) return;
    const { connectionState } = this.#connection;
    if (connectionState === "connected") {
      clearTimeout(this.#timer);
      this.events.connected();
    } else if (connectionState === "failed" || connectionState === "closed") {
      this.events.lost();
    } else if (connectionState === "disconnected") {
      this.#loseAfter(PATIENCE_MS);
    }
  }

  #loseAfter(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.events.lost(), ms);
  }
}
