/** A frame that takes longer than this is seen as a stop, on any screen. */
export const LONG_FRAME_MS = 50;
/** A frame this much over the typical one missed at least one refresh of the screen. */
const LATE_SHARE = 1.5;
const WORST_KEPT = 10;

export interface Frame {
  /** Milliseconds since the frame before it. */
  ms: number;
  /** Metres along the road. */
  s: number;
  /** What was made for the first time since the frame before it. */
  programs: number;
  textures: number;
  geometries: number;
  hasNewQuality: boolean;
}

export interface FrameSummary {
  frames: number;
  seconds: number;
  typical: number;
  p95: number;
  p99: number;
  late: number;
  long: number;
  programs: number;
  textures: number;
  geometries: number;
  qualityChanges: number;
  worst: Frame[];
}

const percentile = (sorted: readonly number[], share: number) =>
  sorted[Math.max(Math.ceil(sorted.length * share) - 1, 0)] ?? 0;

export function summarise(frames: readonly Frame[]): FrameSummary {
  const sorted = frames.map(({ ms }) => ms).sort((a, b) => a - b);
  const typical = percentile(sorted, 0.5);
  const total = (value: (frame: Frame) => number) => frames.reduce((sum, frame) => sum + value(frame), 0);
  return {
    frames: frames.length,
    seconds: total(({ ms }) => ms) / 1000,
    typical,
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    late: sorted.filter((ms) => ms > typical * LATE_SHARE).length,
    long: sorted.filter((ms) => ms > LONG_FRAME_MS).length,
    programs: total((frame) => frame.programs),
    textures: total((frame) => frame.textures),
    geometries: total((frame) => frame.geometries),
    qualityChanges: total((frame) => Number(frame.hasNewQuality)),
    worst: [...frames].sort((a, b) => b.ms - a.ms).slice(0, WORST_KEPT),
  };
}
