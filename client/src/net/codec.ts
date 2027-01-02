const RIDE_STATE_TYPE = 1;
const SNAPSHOT_TYPE = 2;
const RIDE_STATE_BYTES = 20;
const SNAPSHOT_HEADER_BYTES = 6;
export const PROTOCOL_VERSION = 4;
export const MAX_PLAYERS = 10;

export const RideFlag = { brake: 1, horn: 2, crashed: 4, paused: 8, standing: 16, fork: 32 } as const;

const WHEELIE_STEPS_PER_RADIAN = 200;

export interface NetworkRideState {
  flags: number;
  sequence: number;
  s: number;
  d: number;
  heading: number;
  speed: number;
  lean: number;
  /** Radians the front wheel is up. */
  wheelie: number;
  /** -1 full left to 1 full right. */
  steer: number;
  /** 0 is none. The rider area owns the other numbers. */
  gesture: number;
  /** Engine speed from 0 to 1. */
  engine: number;
}

export interface PlayerState extends NetworkRideState {
  id: number;
}

const clampInteger = (value: number, low: number, high: number) =>
  Math.min(Math.max(Math.round(value), low), high);

export function encodeRideState(state: NetworkRideState): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(RIDE_STATE_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, RIDE_STATE_TYPE);
  view.setUint8(1, state.flags);
  view.setUint16(2, state.sequence & 0xffff, true);
  view.setUint32(4, clampInteger(state.s * 100, 0, 0xffffffff), true);
  view.setInt16(8, clampInteger(state.d * 100, -32768, 32767), true);
  view.setInt16(10, clampInteger(state.heading * 1000, -32768, 32767), true);
  view.setUint16(12, clampInteger(state.speed * 100, 0, 65535), true);
  view.setInt16(14, clampInteger(state.lean * 1000, -32768, 32767), true);
  view.setUint8(16, clampInteger(state.wheelie * WHEELIE_STEPS_PER_RADIAN, 0, 255));
  view.setInt8(17, clampInteger(state.steer * 127, -127, 127));
  view.setUint8(18, state.gesture);
  view.setUint8(19, clampInteger(state.engine * 255, 0, 255));
  return bytes;
}

export function decodeSnapshot(buffer: ArrayBuffer): PlayerState[] | null {
  if (buffer.byteLength < SNAPSHOT_HEADER_BYTES) return null;
  const view = new DataView(buffer);
  const count = view.getUint8(1);
  const isSnapshot = view.getUint8(0) === SNAPSHOT_TYPE;
  if (!isSnapshot || count > MAX_PLAYERS) return null;
  if (buffer.byteLength !== SNAPSHOT_HEADER_BYTES + count * RIDE_STATE_BYTES) return null;

  return Array.from({ length: count }, (_, index) => {
    const offset = SNAPSHOT_HEADER_BYTES + index * RIDE_STATE_BYTES;
    return {
      id: view.getUint8(offset),
      flags: view.getUint8(offset + 1),
      sequence: view.getUint16(offset + 2, true),
      s: view.getUint32(offset + 4, true) / 100,
      d: view.getInt16(offset + 8, true) / 100,
      heading: view.getInt16(offset + 10, true) / 1000,
      speed: view.getUint16(offset + 12, true) / 100,
      lean: view.getInt16(offset + 14, true) / 1000,
      wheelie: view.getUint8(offset + 16) / WHEELIE_STEPS_PER_RADIAN,
      steer: view.getInt8(offset + 17) / 127,
      gesture: view.getUint8(offset + 18),
      engine: view.getUint8(offset + 19) / 255,
    };
  });
}
