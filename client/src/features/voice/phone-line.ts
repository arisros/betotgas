import type { Line } from "./calls";

/** Tells a phone its own public address. The voices themselves go straight from phone to phone. */
const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
const LONGEST_SEARCH_MS = 2500;
/** Browsers name the voice codec this way. Leaving the others out keeps the messages small. */
const VOICE_CODEC = "audio/opus";

/** Waits for the addresses, so that one offer and one answer are enough. */
function searchAddresses(connection: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (connection.iceGatheringState === "complete") return resolve();
    const timer = setTimeout(resolve, LONGEST_SEARCH_MS);
    connection.addEventListener("icegatheringstatechange", () => {
      if (connection.iceGatheringState !== "complete") return;
      clearTimeout(timer);
      resolve();
    });
  });
}

function preferVoiceCodec(transceiver: RTCRtpTransceiver): void {
  const codecs = RTCRtpReceiver.getCapabilities?.("audio")?.codecs.filter(({ mimeType }) => mimeType.toLowerCase() === VOICE_CODEC);
  if (codecs?.length) transceiver.setCodecPreferences?.(codecs);
}

/** `play` starts a voice, and may have to wait for a tap. */
export function openPhoneLine(onState: (state: "connected" | "failed") => void, play: (speaker: HTMLAudioElement) => void): Line {
  const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const speaker = new Audio();
  let microphone: MediaStreamTrack | null = null;
  let sender: RTCRtpSender | null = null;

  connection.addEventListener("track", ({ track }) => {
    speaker.srcObject = new MediaStream([track]);
    play(speaker);
  });
  connection.addEventListener("connectionstatechange", () => {
    const { connectionState } = connection;
    if (connectionState === "connected" || connectionState === "failed") onState(connectionState);
  });

  const useTransceiver = async (transceiver: RTCRtpTransceiver) => {
    preferVoiceCodec(transceiver);
    transceiver.direction = "sendrecv";
    sender = transceiver.sender;
    await sender.replaceTrack(microphone);
  };
  const describe = async (description: RTCSessionDescriptionInit) => {
    await connection.setLocalDescription(description);
    await searchAddresses(connection);
    return connection.localDescription!.sdp;
  };

  return {
    async offer() {
      await useTransceiver(connection.addTransceiver("audio", { direction: "sendrecv" }));
      return describe(await connection.createOffer());
    },
    async answer(sdp) {
      await connection.setRemoteDescription({ type: "offer", sdp });
      await useTransceiver(connection.getTransceivers()[0]!);
      return describe(await connection.createAnswer());
    },
    accept: (sdp) => connection.setRemoteDescription({ type: "answer", sdp }),
    setMicrophone(track) {
      microphone = track;
      // A closed connection refuses, and then nobody is listening anyway.
      sender?.replaceTrack(track).catch(() => {});
    },
    setAudible(isAudible) {
      speaker.muted = !isAudible;
    },
    close() {
      connection.close();
      speaker.pause();
      speaker.srcObject = null;
    },
  };
}
