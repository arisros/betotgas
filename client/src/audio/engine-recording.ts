import type { EngineSound } from "../content/catalog";
import { oncePerContext } from "./once-per-context";
import commuterSingleUrl from "./recordings/commuter-single.mp3?url";
import inlineFourUrl from "./recordings/inline-four.mp3?url";
import scooterTwoStrokeUrl from "./recordings/scooter-two-stroke.mp3?url";
import singleCylinderUrl from "./recordings/single-cylinder.mp3?url";
import sportSingleUrl from "./recordings/sport-single.mp3?url";
import sportTwoStrokeUrl from "./recordings/sport-two-stroke.mp3?url";
import trailSingleUrl from "./recordings/trail-single.mp3?url";
import vTwinUrl from "./recordings/v-twin.mp3?url";

/** Where one loop sits in the file. Times are whole hundredths, so they fall on whole samples at 44100 and 48000. */
interface LoopSpan {
  rpm: number;
  start: number;
  seconds: number;
}

export interface EngineLoop {
  rpm: number;
  buffer: AudioBuffer;
}

/** One loop for each engine speed layer, from idle to the limiter. */
export interface EngineLoops {
  pulling: EngineLoop[];
  coasting: EngineLoop[];
}

interface Recording {
  url: string;
  pulling: LoopSpan[];
  coasting: LoopSpan[];
}

/** Each loop runs on for 0.1 s at both ends, which hides the silence that MP3 decoders add. */
export const SINGLE_CYLINDER: Recording = {
  url: singleCylinderUrl,
  pulling: [
    { rpm: 1694, start: 0.1, seconds: 1.7 },
    { rpm: 3000, start: 2, seconds: 1.2 },
    { rpm: 4500, start: 3.4, seconds: 1.2 },
    { rpm: 6500, start: 4.8, seconds: 1.2 },
    { rpm: 8800, start: 6.2, seconds: 1.2 },
  ],
  coasting: [
    { rpm: 1694, start: 7.6, seconds: 1.7 },
    { rpm: 3000, start: 9.5, seconds: 1.2 },
    { rpm: 4500, start: 10.9, seconds: 1.2 },
    { rpm: 6500, start: 12.3, seconds: 1.2 },
    { rpm: 8800, start: 13.7, seconds: 1.2 },
  ],
};

export const SCOOTER_TWO_STROKE: Recording = {
  url: scooterTwoStrokeUrl,
  pulling: [
    { rpm: 1200, start: 0.1, seconds: 1.7 },
    { rpm: 2200, start: 2, seconds: 1.2 },
    { rpm: 3500, start: 3.4, seconds: 1.2 },
    { rpm: 5150, start: 4.8, seconds: 1.2 },
    { rpm: 7000, start: 6.2, seconds: 1.2 },
  ],
  coasting: [
    { rpm: 1200, start: 7.6, seconds: 1.7 },
    { rpm: 2200, start: 9.5, seconds: 1.2 },
    { rpm: 3500, start: 10.9, seconds: 1.2 },
    { rpm: 5150, start: 12.3, seconds: 1.2 },
    { rpm: 7000, start: 13.7, seconds: 1.2 },
  ],
};

export const SPORT_TWO_STROKE: Recording = {
  url: sportTwoStrokeUrl,
  pulling: [
    { rpm: 1600, start: 0.1, seconds: 1.8 },
    { rpm: 2850, start: 2.1, seconds: 1.2 },
    { rpm: 4800, start: 3.5, seconds: 1.2 },
    { rpm: 7200, start: 4.9, seconds: 1.2 },
    { rpm: 10000, start: 6.3, seconds: 1.2 },
  ],
  coasting: [
    { rpm: 1600, start: 7.7, seconds: 3.6 },
    { rpm: 2850, start: 11.5, seconds: 1.2 },
    { rpm: 4800, start: 12.9, seconds: 1.2 },
    { rpm: 7200, start: 14.3, seconds: 1.2 },
    { rpm: 10000, start: 15.7, seconds: 1.2 },
  ],
};

/** These four files have their loops in the same places, each with five engine speeds of its own. */
const fiveSpeedsOf = (url: string, rpms: readonly [number, number, number, number, number]): Recording => {
  const spansFrom = (starts: readonly number[]) => rpms.map((rpm, layer) => ({ rpm, start: starts[layer]!, seconds: layer === 0 ? 2.4 : 1.2 }));
  return { url, pulling: spansFrom([0.1, 2.7, 4.1, 5.5, 6.9]), coasting: spansFrom([8.3, 10.9, 12.3, 13.7, 15.1]) };
};

export const SPORT_SINGLE = fiveSpeedsOf(sportSingleUrl, [1600, 3600, 6200, 9400, 13000]);
export const COMMUTER_SINGLE = fiveSpeedsOf(commuterSingleUrl, [1350, 2600, 4200, 6100, 8400]);
export const TRAIL_SINGLE = fiveSpeedsOf(trailSingleUrl, [1400, 2900, 4600, 6900, 9500]);
export const INLINE_FOUR = fiveSpeedsOf(inlineFourUrl, [1600, 4000, 7000, 10700, 15000]);

export const V_TWIN: Recording = {
  url: vTwinUrl,
  pulling: [
    { rpm: 850, start: 0.1, seconds: 2.4 },
    { rpm: 1700, start: 2.7, seconds: 2.4 },
    { rpm: 2750, start: 5.3, seconds: 2.4 },
    { rpm: 4080, start: 7.9, seconds: 1.5 },
    { rpm: 5600, start: 9.6, seconds: 1.5 },
  ],
  coasting: [
    { rpm: 850, start: 11.3, seconds: 4.8 },
    { rpm: 1700, start: 16.3, seconds: 2.4 },
    { rpm: 2750, start: 18.9, seconds: 2.4 },
    { rpm: 4080, start: 21.5, seconds: 1.5 },
    { rpm: 5600, start: 23.2, seconds: 1.5 },
  ],
};

export function cutLoop(samples: Float32Array<ArrayBuffer>, sampleRate: number, { start, seconds }: Omit<LoopSpan, "rpm">): Float32Array<ArrayBuffer> {
  const first = Math.round(start * sampleRate);
  return samples.slice(first, first + Math.round(seconds * sampleRate));
}

/** Nothing when there is no recording of this kind of engine. */
export async function loadRecording(context: BaseAudioContext, sound: EngineSound): Promise<EngineLoops | null> {
  if (sound.recording) return namedLoaders[sound.recording](context);
  return sound.cylinders === 1 && sound.strokes !== 2 ? loadSingleCylinder(context) : null;
}

const loaderOf = ({ url, pulling, coasting }: Recording) => oncePerContext(async (context): Promise<EngineLoops> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Engine recording answered ${response.status}`);
  const recording = await context.decodeAudioData(await response.arrayBuffer());
  const samples = recording.getChannelData(0);
  const cut = (span: LoopSpan): EngineLoop => {
    const loop = cutLoop(samples, recording.sampleRate, span);
    const buffer = context.createBuffer(1, loop.length, recording.sampleRate);
    buffer.copyToChannel(loop, 0);
    return { rpm: span.rpm, buffer };
  };
  return { pulling: pulling.map(cut), coasting: coasting.map(cut) };
});

const loadSingleCylinder = loaderOf(SINGLE_CYLINDER);
const namedLoaders: Record<NonNullable<EngineSound["recording"]>, ReturnType<typeof loaderOf>> = {
  "commuter-single": loaderOf(COMMUTER_SINGLE),
  "inline-four": loaderOf(INLINE_FOUR),
  "scooter-two-stroke": loaderOf(SCOOTER_TWO_STROKE),
  "sport-single": loaderOf(SPORT_SINGLE),
  "sport-two-stroke": loaderOf(SPORT_TWO_STROKE),
  "trail-single": loaderOf(TRAIL_SINGLE),
  "v-twin": loaderOf(V_TWIN),
};
