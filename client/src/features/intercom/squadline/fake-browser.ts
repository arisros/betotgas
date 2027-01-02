import { vi } from "vitest";

export class FakeTrack {
  readyState = "live";
  onended: (() => void) | null = null;
  stop(): void {
    this.readyState = "ended";
  }
}

/** Only what the package touches, moved by hand from the tests. */
export class FakeConnection {
  static all: FakeConnection[] = [];
  static get last(): FakeConnection {
    return FakeConnection.all.at(-1)!;
  }
  connectionState = "new";
  isClosed = false;
  sent: (FakeTrack | null)[] = [];
  told: string[] = [];
  answer = "";
  lines: string[] = [];
  onconnectionstatechange?: () => void;
  ontrack?: (event: object) => void;
  localDescription = { sdp: "offer" };
  control = { readyState: "open", send: (text: string) => this.told.push(text), onmessage: (_: { data: string }) => {} };

  constructor() {
    FakeConnection.all.push(this);
  }
  addTransceiver(_: string, { direction }: { direction: string }) {
    this.lines.push(direction);
    return { sender: { replaceTrack: async (track: FakeTrack | null) => void this.sent.push(track) } };
  }
  createDataChannel = () => this.control;
  createOffer = async () => ({});
  setLocalDescription = async () => {};
  setRemoteDescription = async ({ sdp }: { sdp: string }) => void (this.answer = sdp);
  close(): void {
    this.isClosed = true;
  }
  becomes(state: string): void {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
  says(message: object): void {
    this.control.onmessage({ data: JSON.stringify(message) });
  }
}

export function fakeBrowser() {
  FakeConnection.all = [];
  const page = new EventTarget();
  const network = Object.assign(new EventTarget(), { type: "wifi" });
  const fakes = {
    audioSession: { type: "playback" },
    getUserMedia: vi.fn(async (_: object) => ({ getAudioTracks: () => [new FakeTrack()] })),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    network,
    page,
    connection: FakeConnection,
  };
  vi.stubGlobal("RTCPeerConnection", FakeConnection);
  vi.stubGlobal("navigator", { audioSession: fakes.audioSession, mediaDevices: { getUserMedia: fakes.getUserMedia }, connection: network });
  vi.stubGlobal("document", fakes.document);
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
  return fakes;
}

export const settle = () => vi.advanceTimersByTimeAsync(0);
