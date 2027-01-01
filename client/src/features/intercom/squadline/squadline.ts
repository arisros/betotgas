import { Link } from "./link";
import { openMicrophone, problemOf, restoreSound } from "./microphone";
import type { SoundSettings } from "./sound-settings";
import { START, next, type Effect, type Happening, type Snapshot, type State } from "./state";

export type { Microphone, MicrophoneProblem, Snapshot, Status } from "./state";

const HELLO_MS = 10_000;

/** Throw this from `exchange` when trying again is useless, for example when the person may not join. */
export class Refused extends Error {}

export interface Options extends Partial<SoundSettings> {
  /** Carries the offer to your server and gives back the answer of `Voice::join`. */
  exchange(offer: string): Promise<string>;
  /** Voices that can be heard at the same time. */
  slots?: number;
  /** Milliseconds the microphone stays open after `hush()`, or Infinity until `close()`. Opening it again can make the browser ask again. */
  keepMicrophone?: number;
}

type Connection = EventTarget & { type?: string };
const connectionOf = (from: Navigator) => (from as Navigator & { connection?: Connection }).connection;
const networkType = () => connectionOf(navigator)?.type;

/** The voice of one person in one room. */
export class Squadline {
  readonly #options: Required<Options>;
  readonly #listeners = new Set<(snapshot: Snapshot) => void>();
  readonly #speakers: HTMLAudioElement[] = [];
  readonly #settled = new Set<() => void>();
  #state: State = START;
  #link: Link | undefined;
  #microphone: MediaStreamTrack | undefined;
  #volume = 1;
  #opening = 0;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #hello: ReturnType<typeof setTimeout> | undefined;
  #pause: ReturnType<typeof setTimeout> | undefined;

  constructor(options: Options) {
    this.#options = { slots: 4, keepMicrophone: 3000, bitrate: 24_000, packet: 40, ...options };
  }

  get state(): Snapshot {
    return this.#state;
  }

  /** Calls back after every change, until the returned function is called. */
  on(_event: "change", listener: (snapshot: Snapshot) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Connects without asking for the microphone. Call it from a tap, so the browser lets sound play. */
  listen(): void {
    this.#happen({ type: "listen" });
    this.resume();
  }

  /** Opens the microphone if needed. Gives whether the others can hear it now, or will once the connection is up. */
  async talk(): Promise<boolean> {
    clearTimeout(this.#pause);
    this.#happen({ type: "talk" });
    this.resume();
    if (this.#state.microphone === "opening") await new Promise<void>((resolve) => this.#settled.add(resolve));
    return this.#state.wantsToTalk;
  }

  hush(): void {
    this.#happen({ type: "hush" });
  }

  /** Uses a microphone that the app opened itself, for example with Chrome's `<microphone>` button. */
  useMicrophone(stream: MediaStream): void {
    const track = stream.getAudioTracks()[0];
    if (!track) return;
    this.#opening++;
    this.#take(track);
  }

  /** Stops one person's voice for this person only. */
  mute(member: string, isMuted: boolean): void {
    this.#happen({ type: "mute", member, isMuted });
  }

  /** From 0 to 1. An iPhone only knows 0 and 1, since its buttons set the rest. */
  get volume(): number {
    return this.#volume;
  }

  set volume(volume: number) {
    this.#volume = Math.min(1, Math.max(0, volume));
    this.#speakers.forEach((speaker) => this.#adjust(speaker));
  }

  /** Lets blocked sound play. Call it from a tap. */
  resume(): void {
    this.#speakers.filter(({ srcObject, paused }) => srcObject && paused).forEach((speaker) => this.#play(speaker));
  }

  /** Leaves the voice, for example until the app is back in its room. An open microphone stays as after `hush()`. */
  disconnect(): void {
    this.#happen({ type: "disconnect" });
  }

  /** Closes the microphone now, unless the person talks. The next `talk()` opens it again. */
  releaseMicrophone(): void {
    this.#happen({ type: "paused" });
  }

  /** Ends everything. `listen()` and `talk()` start it again. */
  close(): void {
    this.#happen({ type: "close" });
    this.#speakers.forEach((speaker) => (speaker.srcObject = null));
  }

  #happen(happening: Happening): void {
    const before = this.#state;
    const [state, effects] = next(before, happening);
    this.#state = state;
    const isRunning = state.status !== "off" && state.status !== "failed";
    this.#watch(isRunning);
    effects.forEach((effect) => this.#run(effect));
    if ((!isRunning && !state.isOpen) || happening.type === "notOpened") restoreSound();
    if (state.microphone !== "opening") {
      this.#settled.forEach((settle) => settle());
      this.#settled.clear();
    }
    if (state !== before) this.#listeners.forEach((listener) => listener(this.#state));
  }

  #run(effect: Effect): void {
    switch (effect.do) {
      case "connect":
        return void this.#connect();
      case "disconnect":
        clearTimeout(this.#retry);
        clearTimeout(this.#hello);
        this.#link?.close();
        this.#link = undefined;
        return;
      case "wait":
        this.#retry = setTimeout(() => this.#happen({ type: "waited" }), effect.ms);
        return;
      case "expectHello":
        clearTimeout(this.#hello);
        this.#hello = setTimeout(() => this.#happen({ type: "helloMissing" }), HELLO_MS);
        return;
      case "tell":
        return this.#link?.tell(effect.message);
      case "startSending":
        return this.#link?.send(this.#microphone ?? null);
      case "stopSending":
        return this.#link?.send(null);
      case "openMicrophone":
        return void this.#open();
      case "closeMicrophoneSoon":
        clearTimeout(this.#pause);
        if (this.#options.keepMicrophone === Infinity) return;
        this.#pause = setTimeout(() => this.#happen({ type: "paused" }), this.#options.keepMicrophone);
        return;
      case "closeMicrophone":
        clearTimeout(this.#pause);
        this.#opening++;
        this.#microphone?.stop();
        this.#microphone = undefined;
        return;
    }
  }

  async #connect(): Promise<void> {
    clearTimeout(this.#retry);
    const link: Link = new Link(this.#options.slots, {
      connected: () => link === this.#link && this.#happen({ type: "connected" }),
      lost: () => link === this.#link && this.#happen({ type: "lost" }),
      message: (message) => link === this.#link && this.#happen({ type: "message", message }),
      voice: (slot, track) => link === this.#link && this.#hear(slot, track),
    });
    this.#link = link;
    try {
      await link.open(this.#options.exchange, this.#options);
    } catch (error) {
      if (link === this.#link) this.#happen({ type: error instanceof Refused ? "refused" : "lost" });
    }
  }

  async #open(): Promise<void> {
    const mine = ++this.#opening;
    try {
      const track = await openMicrophone();
      if (mine === this.#opening) this.#take(track);
      else track.stop();
    } catch (error) {
      if (mine === this.#opening) this.#happen({ type: "notOpened", problem: problemOf(error) });
    }
  }

  #take(track: MediaStreamTrack): void {
    if (this.#microphone !== track) this.#microphone?.stop();
    this.#microphone = track;
    track.onended = () => track === this.#microphone && this.#happen({ type: "ended" });
    this.#happen({ type: "opened" });
    if (this.#state.isTalking) this.#link?.send(track);
  }

  #hear(slot: number, track: MediaStreamTrack): void {
    const speaker = (this.#speakers[slot] ??= new Audio());
    speaker.srcObject = new MediaStream([track]);
    this.#adjust(speaker);
    this.#play(speaker);
  }

  #adjust(speaker: HTMLAudioElement): void {
    speaker.volume = this.#volume;
    speaker.muted = this.#volume === 0;
  }

  #play(speaker: HTMLAudioElement): void {
    speaker.play().then(
      () => this.#state.isBlocked && this.#happen({ type: "blocked", isBlocked: false }),
      (error) => error?.name === "NotAllowedError" && this.#happen({ type: "blocked", isBlocked: true }),
    );
  }

  #isWatching = false;
  #network = networkType();
  #watch(isRunning: boolean): void {
    if (isRunning === this.#isWatching) return;
    this.#isWatching = isRunning;
    const change = isRunning ? "addEventListener" : "removeEventListener";
    globalThis[change]?.("online", this.#networkChanged);
    globalThis.document?.[change]("visibilitychange", this.#returned);
    connectionOf(navigator)?.[change]("change", this.#maybeNetworkChanged);
    this.#network = networkType();
  }

  readonly #networkChanged = () => {
    this.#happen({ type: "lost" });
    this.#happen({ type: "nudged" });
  };

  /** The event also comes when only the speed changed. */
  readonly #maybeNetworkChanged = () => {
    const before = this.#network;
    this.#network = networkType();
    if (this.#network && before && this.#network !== before && this.#network !== "none") this.#networkChanged();
  };

  readonly #returned = () => {
    if (document.visibilityState !== "visible") return;
    if (this.#state.status === "on" && !this.#link?.isConnected) this.#happen({ type: "lost" });
    this.#happen({ type: "nudged" });
    this.resume();
  };
}
