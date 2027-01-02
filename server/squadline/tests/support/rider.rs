use std::net::SocketAddr;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use str0m::change::{SdpAnswer, SdpPendingOffer};
use str0m::channel::{ChannelConfig, ChannelId, Reliability};
use str0m::format::Codec;
use str0m::media::{Direction, MediaKind, Mid};
use str0m::net::{Protocol, Receive, TcpType};
use str0m::rtp::{ExtensionValues, RtpWrite};
use str0m::{Candidate, Event, Input, Output, Rtc};

/// A made-up phone, without sockets and without a clock.
pub struct Rider {
    rtc: Rtc,
    protocol: Protocol,
    address: SocketAddr,
    server: SocketAddr,
    microphone: Mid,
    slots: Vec<Mid>,
    channel: Option<ChannelId>,
    data_channel: Option<ChannelId>,
    pending: Option<SdpPendingOffer>,
    seq: u64,
    time: u32,
    pub is_connected: bool,
    pub messages: Vec<Value>,
    pub heard: Vec<Heard>,
    pub data: Vec<Vec<u8>>,
    /// The times of what came twice, which is enough to fill a gap.
    pub repeated: Vec<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Heard {
    pub slot: usize,
    pub voice: u8,
    pub seq: u64,
    pub time: u32,
}

const GIVEN_UP: Duration = Duration::from_secs(3600);
pub const LOUD: i8 = -20;
pub const QUIET: i8 = -90;
pub const PACKET_MS: u32 = 40;

impl Rider {
    pub fn new(
        protocol: Protocol,
        address: SocketAddr,
        slots: usize,
        now: Instant,
    ) -> (Self, String) {
        let mut rtc = Rtc::builder()
            .set_rtp_mode(true)
            .clear_codecs()
            .enable_opus(true, true)
            .build(now);
        let candidate = match protocol {
            Protocol::Tcp => Candidate::builder()
                .tcp()
                .tcptype(TcpType::Active)
                .host(address)
                .build(),
            _ => Candidate::host(address, "udp"),
        };
        rtc.add_local_candidate(candidate.unwrap());
        let mut change = rtc.sdp_api();
        // str0m keeps the formats of the first line for all of them, and only listening lines have repeats.
        let slots = (0..slots)
            .map(|_| change.add_media(MediaKind::Audio, Direction::RecvOnly, None, None, None))
            .collect();
        let microphone = change.add_media(MediaKind::Audio, Direction::SendOnly, None, None, None);
        change.add_channel("squadline".into());
        change.add_channel_with_config(ChannelConfig {
            label: "squadline-data".into(),
            ordered: false,
            reliability: Reliability::MaxRetransmits { retransmits: 0 },
            ..ChannelConfig::default()
        });
        let (offer, pending) = change.apply().unwrap();
        let rider = Self {
            rtc,
            protocol,
            address,
            server: address,
            microphone,
            slots,
            channel: None,
            data_channel: None,
            pending: Some(pending),
            seq: 1000,
            time: 0,
            is_connected: false,
            messages: vec![],
            heard: vec![],
            data: vec![],
            repeated: vec![],
        };
        (rider, offer.to_sdp_string())
    }

    pub fn accept(&mut self, answer: &str, server: SocketAddr) {
        self.server = server;
        self.rtc
            .sdp_api()
            .accept_answer(
                self.pending.take().unwrap(),
                SdpAnswer::from_sdp_string(answer).unwrap(),
            )
            .unwrap();
    }

    pub fn receive(&mut self, bytes: &[u8], now: Instant) {
        let Ok(contents) = bytes.try_into() else {
            return;
        };
        let packet = Receive {
            proto: self.protocol,
            source: self.server,
            destination: self.address,
            contents,
        };
        let _ = self.rtc.handle_input(Input::Receive(now, packet));
    }

    /// Sends one packet whose first byte says who it is.
    pub fn speak(&mut self, voice: u8, level: i8, now: Instant) {
        self.time = self.time.wrapping_add(PACKET_MS * 48);
        if !self.is_connected {
            return;
        }
        self.seq += 1;
        let opus = self
            .rtc
            .codec_config()
            .params()
            .iter()
            .find(|codec| codec.spec().codec == Codec::Opus)
            .unwrap()
            .pt();
        let extensions = ExtensionValues {
            audio_level: Some(level),
            voice_activity: Some(level > -50),
            ..ExtensionValues::default()
        };
        let write = RtpWrite::new(opus, self.seq.into(), self.time, now, vec![voice; 120])
            .ext_vals(extensions);
        if let Some(stream) = self
            .rtc
            .direct_api()
            .stream_tx_by_mid(self.microphone, None)
        {
            stream.write_rtp(write);
        }
    }

    pub fn mute(&mut self, member: &str, is_muted: bool) {
        self.send(&json!({ "type": "mute", "member": member, "isMuted": is_muted }).to_string());
    }

    pub fn send(&mut self, text: &str) {
        let channel = self.channel.expect("no channel yet");
        self.rtc
            .channel(channel)
            .unwrap()
            .write(false, text.as_bytes())
            .unwrap();
    }

    pub fn has_data_channel(&self) -> bool {
        self.data_channel.is_some()
    }

    pub fn send_data(&mut self, bytes: &[u8]) {
        let channel = self.data_channel.expect("no data channel yet");
        let mut channel = self.rtc.channel(channel).unwrap();
        channel.write(true, bytes).unwrap();
    }

    /// Gives what to send now, and when to call again.
    pub fn poll(&mut self, now: Instant) -> (Vec<Vec<u8>>, Instant) {
        let _ = self.rtc.handle_input(Input::Timeout(now));
        let mut packets = vec![];
        loop {
            let Ok(output) = self.rtc.poll_output() else {
                return (packets, now + GIVEN_UP);
            };
            match output {
                Output::Timeout(at) => return (packets, at),
                Output::Transmit(packet) => packets.push(packet.contents.into()),
                Output::Event(event) => self.handle(event),
            }
        }
    }

    fn handle(&mut self, event: Event) {
        match event {
            Event::Connected => self.is_connected = true,
            Event::ChannelOpen(channel, label) if label == "squadline-data" => {
                self.data_channel = Some(channel);
            }
            Event::ChannelOpen(channel, _) => self.channel = Some(channel),
            Event::ChannelData(data) if Some(data.id) == self.data_channel => {
                self.data.push(data.data);
            }
            Event::ChannelData(data) => self
                .messages
                .push(serde_json::from_slice(&data.data).unwrap()),
            Event::RtpPacket(packet) => {
                let mid = self
                    .rtc
                    .direct_api()
                    .stream_rx(&packet.header.ssrc)
                    .unwrap()
                    .mid();
                let slot = self.slots.iter().position(|slot| *slot == mid).unwrap();
                let payload = &packet.payload;
                let is_repeating = self
                    .rtc
                    .codec_config()
                    .params()
                    .iter()
                    .any(|codec| codec.red() == Some(packet.header.payload_type));
                let voice = if is_repeating {
                    let sizes = u32::from_be_bytes([0, payload[1], payload[2], payload[3]]);
                    self.repeated
                        .push(packet.header.timestamp.wrapping_sub(sizes >> 10));
                    payload[5 + (sizes & 0x3ff) as usize]
                } else {
                    payload[0]
                };
                self.heard.push(Heard {
                    slot,
                    voice,
                    seq: *packet.seq_no,
                    time: packet.header.timestamp,
                });
            }
            _ => {}
        }
    }

    pub fn has(&self, message: &Value) -> bool {
        self.messages.contains(message)
    }

    pub fn voices(&self) -> Vec<u8> {
        let mut voices: Vec<_> = self.heard.iter().map(|heard| heard.voice).collect();
        voices.sort_unstable();
        voices.dedup();
        voices
    }
}
