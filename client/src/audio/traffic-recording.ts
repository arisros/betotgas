import { cutLoop } from "./engine-recording";
import { oncePerContext } from "./once-per-context";
import trafficUrl from "./recordings/traffic.mp3?url";

/** Runs on for 0.1 s at both ends, like the engine loops. */
export const TRAFFIC_LOOPS = {
  truck: { start: 0.1, seconds: 3 },
  bus: { start: 3.3, seconds: 3 },
  pickup: { start: 6.5, seconds: 3 },
  angkot: { start: 9.7, seconds: 3 },
};
export type TrafficLoop = keyof typeof TRAFFIC_LOOPS;

export const loadTrafficRecording = oncePerContext(async (context): Promise<Record<TrafficLoop, AudioBuffer>> => {
  const response = await fetch(trafficUrl);
  if (!response.ok) throw new Error(`Traffic recording answered ${response.status}`);
  const recording = await context.decodeAudioData(await response.arrayBuffer());
  const cut = (name: TrafficLoop) => {
    const samples = cutLoop(recording.getChannelData(0), recording.sampleRate, TRAFFIC_LOOPS[name]);
    const buffer = context.createBuffer(1, samples.length, recording.sampleRate);
    buffer.copyToChannel(samples, 0);
    return buffer;
  };
  return { truck: cut("truck"), bus: cut("bus"), pickup: cut("pickup"), angkot: cut("angkot") };
});
