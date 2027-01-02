export interface SoundSettings {
  /** Bits in a second for one voice. */
  bitrate: number;
  /** Milliseconds of sound in one packet. Longer ones cost less data and add delay. */
  packet: number;
}

/** Writes the wanted Opus settings into the answer, since browsers have no other way to set them. */
export function tuned(sdp: string, { bitrate, packet }: SoundSettings): string {
  const payload = /a=rtpmap:(\d+) opus/i.exec(sdp)?.[1];
  if (!payload) return sdp;
  const wishes = `minptime=${Math.min(packet, 20)};useinbandfec=1;usedtx=1;stereo=0;maxaveragebitrate=${bitrate}`;
  const lines = sdp.split("\r\n").filter((line) => !line.startsWith(`a=fmtp:${payload} `) && !line.startsWith("a=ptime:"));
  const extra = [`a=fmtp:${payload} ${wishes}`, `a=ptime:${packet}`];
  return lines.flatMap((line) => (line.startsWith(`a=rtpmap:${payload} `) ? [line, ...extra] : [line])).join("\r\n");
}
