use std::collections::HashMap;
use std::net::SocketAddr;
use std::time::{Duration, Instant};

use squadline_core::{Change, Rooms};
use str0m::change::SdpOffer;
use str0m::channel::ChannelId;
use str0m::format::Codec;
use str0m::ice::StunMessage;
use str0m::media::{Direction, MediaKind, Pt};
use str0m::net::{Protocol, Receive, TcpType};
use str0m::rtp::{ExtensionValues, RtpPacket, RtpWrite};
use str0m::{Candidate, Event as RtcEvent, Input, Output, Rtc};

use crate::call::{Call, Meter};
use crate::control::{CHANNEL, DATA_CHANNEL, FromMember, MAX_MESSAGE, ToMember, VERSION};
use crate::line::Line;
use crate::repeat;
use crate::{Config, Data, Event, JoinError, Reason, Stats};

const VOICE_LEVEL: i8 = -50;
const LONGEST_SILENT_PACKET: usize = 3;
const TICK: Duration = Duration::from_millis(100);
/// As often as phones report what they received.
const MEASURE: Duration = Duration::from_secs(5);
const MAX_ADDRESSES: usize = 8;
const MAX_NAME: usize = 128;
/// A phone that is this far behind misses data, since newer data follows.
const MAX_WAITING_DATA: usize = 2048;

/// Every session of one server, without sockets and without a clock.
pub(crate) struct Engine {
    config: Config,
    udp: SocketAddr,
    tcp: Option<SocketAddr>,
    start: Instant,
    rooms: Rooms,
    sessions: HashMap<u64, Session>,
    ids: HashMap<String, HashMap<String, u64>>,
    by_ufrag: HashMap<String, u64>,
    by_address: HashMap<(Protocol, SocketAddr), u64>,
    next_id: u64,
    wake_at: Instant,
    tick_at: Instant,
    waiting: Vec<u64>,
    stats: Stats,
    pub packets: Vec<Packet>,
    pub events: Vec<Event>,
    pub data: Vec<Data>,
}

pub(crate) struct Packet {
    pub protocol: Protocol,
    pub to: SocketAddr,
    pub bytes: Vec<u8>,
}

struct Session {
    room: String,
    member: String,
    rtc: Rtc,
    opus: Pt,
    /// Missing when the phone cannot read repeats.
    red: Option<Pt>,
    lines: Vec<Line>,
    channel: Option<ChannelId>,
    data_channel: Option<ChannelId>,
    is_connected: bool,
    heard_at: Instant,
    wake_at: Instant,
    ufrag: String,
    addresses: Vec<(Protocol, SocketAddr)>,
    allowance: Allowance,
    meter: Meter,
}

struct Allowance {
    left: f64,
    at: Instant,
}

impl Allowance {
    fn take(&mut self, each_second: f64, now: Instant) -> bool {
        self.left = (self.left + (now - self.at).as_secs_f64() * each_second).min(each_second);
        self.at = now;
        let is_allowed = self.left >= 1.0;
        self.left -= f64::from(u8::from(is_allowed));
        is_allowed
    }
}

impl Session {
    fn tell(&mut self, message: &ToMember) -> bool {
        let Some(mut channel) = self.channel.and_then(|id| self.rtc.channel(id)) else {
            return true;
        };
        let text = serde_json::to_vec(message).unwrap_or_default();
        channel
            .write(false, &text)
            .is_ok_and(|is_written| is_written)
    }
}

impl Engine {
    pub fn new(config: Config, udp: SocketAddr, tcp: Option<SocketAddr>, now: Instant) -> Self {
        Self {
            rooms: Rooms::new(config.limits.clone()),
            config,
            udp,
            tcp,
            start: now,
            sessions: HashMap::new(),
            ids: HashMap::new(),
            by_ufrag: HashMap::new(),
            by_address: HashMap::new(),
            next_id: 0,
            wake_at: now,
            tick_at: now,
            waiting: Vec::new(),
            stats: Stats::default(),
            packets: Vec::new(),
            events: Vec::new(),
            data: Vec::new(),
        }
    }

    pub fn stats(&self) -> Stats {
        Stats {
            rooms: self.rooms.len(),
            members: self.sessions.len(),
            ..self.stats
        }
    }

    pub fn calls(&self, now: Instant) -> HashMap<(String, String), Call> {
        let calls = self.sessions.values().map(|session| {
            let who = (session.room.clone(), session.member.clone());
            (who, session.meter.now(now))
        });
        calls.collect()
    }

    /// When to call [`Engine::wake`]. Nothing to wait for while nobody is here.
    pub fn wake_at(&self) -> Option<Instant> {
        (!self.sessions.is_empty()).then(|| self.wake_at.min(self.tick_at))
    }

    pub fn join(
        &mut self,
        room: &str,
        member: &str,
        offer: &str,
        now: Instant,
    ) -> Result<String, JoinError> {
        if [room, member]
            .iter()
            .any(|name| name.is_empty() || name.len() > MAX_NAME)
        {
            return Err(JoinError::BadName);
        }
        let (session, answer) = self.accept(room, member, offer, now)?;
        let events = self.rooms.join(room, member, session.lines.len())?;
        if let Some(old) = self.ids.get(room).and_then(|members| members.get(member)) {
            self.forget(*old, Reason::Replaced, now);
        }
        self.next_id += 1;
        let id = self.next_id;
        self.by_ufrag.insert(session.ufrag.clone(), id);
        self.ids
            .entry(room.to_owned())
            .or_default()
            .insert(member.to_owned(), id);
        self.sessions.insert(id, session);
        self.apply(events, now);
        self.wake_at = now;
        self.settle(now);
        Ok(answer)
    }

    fn accept(
        &self,
        room: &str,
        member: &str,
        offer: &str,
        now: Instant,
    ) -> Result<(Session, String), JoinError> {
        let mut rtc = Rtc::builder()
            .set_ice_lite(true)
            .set_rtp_mode(true)
            .clear_codecs()
            .enable_opus(true, true)
            .set_stats_interval(Some(MEASURE))
            .build(now);
        let udp = Candidate::host(self.udp, "udp").map_err(|_| JoinError::BadAddress)?;
        rtc.add_local_candidate(udp);
        if let Some(address) = self.tcp {
            let tcp = Candidate::builder()
                .tcp()
                .tcptype(TcpType::Passive)
                .host(address)
                .build();
            rtc.add_local_candidate(tcp.map_err(|_| JoinError::BadAddress)?);
        }
        let bad = |error: &dyn std::fmt::Display| JoinError::BadOffer(error.to_string());
        let offer = SdpOffer::from_sdp_string(offer).map_err(|error| bad(&error))?;
        let answer = rtc
            .sdp_api()
            .accept_offer(offer)
            .map_err(|error| bad(&error))?;
        let opus = rtc
            .codec_config()
            .params()
            .iter()
            .find(|codec| codec.spec().codec == Codec::Opus);
        let opus = opus.ok_or_else(|| bad(&"no Opus"))?;
        let (opus, red) = (opus.pt(), opus.red());
        let ufrag = rtc.direct_api().local_ice_credentials().ufrag;
        let answer = answer.to_sdp_string();
        let answer = match red {
            Some(red) => repeat::only_for_listeners(&answer, red),
            None => answer,
        };
        let media = answer
            .lines()
            .filter_map(|line| rtc.media(line.strip_prefix("a=mid:")?.into()));
        let slots = media.filter(|media| {
            media.kind() == MediaKind::Audio && media.direction() == Direction::SendOnly
        });
        let lines = slots
            .take(self.config.limits.slots)
            .map(|media| Line::new(media.mid(), now))
            .collect();
        let session = Session {
            room: room.to_owned(),
            member: member.to_owned(),
            rtc,
            opus,
            red,
            lines,
            channel: None,
            data_channel: None,
            is_connected: false,
            heard_at: now,
            wake_at: now,
            ufrag,
            addresses: Vec::new(),
            allowance: Allowance {
                left: f64::from(self.config.max_packets),
                at: now,
            },
            meter: Meter::default(),
        };
        Ok((session, answer))
    }

    pub fn leave(&mut self, room: &str, member: &str, now: Instant) {
        if let Some(id) = self.id_of(room, member) {
            self.remove(id, Reason::Left, now);
            self.settle(now);
        }
    }

    pub fn send_data(&mut self, room: &str, member: &str, bytes: &[u8], now: Instant) {
        let Some(id) = self.id_of(room, member) else {
            return;
        };
        let Some(session) = self.sessions.get_mut(&id) else {
            return;
        };
        let channel = session.data_channel.and_then(|id| session.rtc.channel(id));
        let Some(mut channel) = channel else {
            return;
        };
        if channel.buffered_amount() > MAX_WAITING_DATA {
            return;
        }
        let _ = channel.write(true, bytes);
        if session.rtc.handle_input(Input::Timeout(now)).is_ok() {
            self.waiting.push(id);
        }
        self.settle(now);
    }

    pub fn close(&mut self, now: Instant) {
        for id in self.sessions.keys().copied().collect::<Vec<_>>() {
            self.remove(id, Reason::Closed, now);
        }
        self.waiting.clear();
    }

    pub fn is_member(&self, protocol: Protocol, address: SocketAddr) -> bool {
        self.by_address.contains_key(&(protocol, address))
    }

    pub fn receive(&mut self, protocol: Protocol, source: SocketAddr, bytes: &[u8], now: Instant) {
        self.stats.packets_in += 1;
        self.stats.bytes_in += bytes.len() as u64;
        let destination = if protocol == Protocol::Udp {
            self.udp
        } else {
            self.tcp.unwrap_or(self.udp)
        };
        let Some(id) = self.owner_of(protocol, source, bytes) else {
            self.stats.unknown += 1;
            return;
        };
        let (Some(session), Ok(contents)) = (self.sessions.get_mut(&id), bytes.try_into()) else {
            return;
        };
        let input = Input::Receive(
            now,
            Receive {
                proto: protocol,
                source,
                destination,
                contents,
            },
        );
        if !session.rtc.accepts(&input) && self.by_address.get(&(protocol, source)) != Some(&id) {
            self.stats.unknown += 1;
            return;
        }
        if !session
            .allowance
            .take(f64::from(self.config.max_packets), now)
        {
            self.stats.dropped += 1;
            return;
        }
        session.heard_at = now;
        let is_alive = session.rtc.handle_input(input).is_ok();
        self.remember(id, (protocol, source));
        if is_alive {
            self.waiting.push(id);
        } else {
            self.remove(id, Reason::Lost, now);
        }
        self.settle(now);
    }

    /// Only STUN names its session, so everything else has to come from an address that STUN has shown before.
    fn owner_of(&self, protocol: Protocol, source: SocketAddr, bytes: &[u8]) -> Option<u64> {
        if bytes.first().is_some_and(|first| *first < 4) {
            let message = StunMessage::parse(bytes).ok()?;
            return self.by_ufrag.get(message.split_username()?.0).copied();
        }
        self.by_address.get(&(protocol, source)).copied()
    }

    fn remember(&mut self, id: u64, address: (Protocol, SocketAddr)) {
        if self.by_address.get(&address) == Some(&id) {
            return;
        }
        if let Some(before) = self
            .by_address
            .insert(address, id)
            .and_then(|before| self.sessions.get_mut(&before))
        {
            before.addresses.retain(|known| *known != address);
        }
        if let Some(session) = self.sessions.get_mut(&id) {
            session.addresses.push(address);
            if session.addresses.len() > MAX_ADDRESSES {
                self.by_address.remove(&session.addresses.remove(0));
            }
        }
    }

    pub fn wake(&mut self, now: Instant) {
        if now >= self.wake_at {
            let is_due = |(id, session): (&u64, &mut Session)| {
                (session.wake_at <= now)
                    .then(|| (*id, session.rtc.handle_input(Input::Timeout(now)).is_ok()))
            };
            for (id, is_alive) in self
                .sessions
                .iter_mut()
                .filter_map(is_due)
                .collect::<Vec<_>>()
            {
                if is_alive {
                    self.waiting.push(id);
                } else {
                    self.remove(id, Reason::Lost, now);
                }
            }
            self.settle(now);
            self.wake_at = self
                .sessions
                .values()
                .map(|session| session.wake_at)
                .min()
                .unwrap_or(now + TICK);
        }
        if now >= self.tick_at {
            self.tick_at = now + TICK;
            let events = self.rooms.tick(now - self.start);
            self.apply(events, now);
            let idle = self.config.idle;
            let is_gone = |session: &Session| now - session.heard_at >= idle;
            for id in self
                .sessions
                .iter()
                .filter(|(_, session)| is_gone(session))
                .map(|(id, _)| *id)
                .collect::<Vec<_>>()
            {
                self.remove(id, Reason::Lost, now);
            }
            self.settle(now);
        }
    }

    /// Lets every session that was touched say what it wants to send, until all are quiet.
    fn settle(&mut self, now: Instant) {
        while let Some(id) = self.waiting.pop() {
            while let Some(session) = self.sessions.get_mut(&id) {
                let output = if session.rtc.is_alive() {
                    session.rtc.poll_output().ok()
                } else {
                    None
                };
                match output {
                    Some(Output::Timeout(at)) => {
                        session.wake_at = at;
                        self.wake_at = self.wake_at.min(at);
                        break;
                    }
                    Some(Output::Transmit(packet)) => {
                        self.send(Packet {
                            protocol: packet.proto,
                            to: packet.destination,
                            bytes: packet.contents.into(),
                        });
                    }
                    Some(Output::Event(event)) => self.handle(id, event, now),
                    None => self.remove(id, Reason::Lost, now),
                }
            }
        }
    }

    fn send(&mut self, packet: Packet) {
        self.stats.packets_out += 1;
        self.stats.bytes_out += packet.bytes.len() as u64;
        self.packets.push(packet);
    }

    fn handle(&mut self, id: u64, event: RtcEvent, now: Instant) {
        let Some(session) = self.sessions.get_mut(&id) else {
            return;
        };
        match event {
            RtcEvent::Connected if !session.is_connected => {
                session.is_connected = true;
                session.meter.connected(now);
                self.events.push(Event::Joined {
                    room: session.room.clone(),
                    member: session.member.clone(),
                });
            }
            RtcEvent::ChannelOpen(channel, label)
                if label == CHANNEL && session.channel.is_none() =>
            {
                session.channel = Some(channel);
                self.welcome(id, now);
            }
            RtcEvent::ChannelOpen(channel, label)
                if label == DATA_CHANNEL && session.data_channel.is_none() =>
            {
                session.data_channel = Some(channel);
            }
            RtcEvent::ChannelData(data)
                if Some(data.id) == session.data_channel && data.data.len() <= MAX_MESSAGE =>
            {
                self.data.push(Data {
                    room: session.room.clone(),
                    member: session.member.clone(),
                    bytes: data.data,
                });
            }
            RtcEvent::ChannelData(data)
                if Some(data.id) == session.channel && data.data.len() <= MAX_MESSAGE =>
            {
                if let Ok(FromMember::Mute { member, is_muted }) =
                    serde_json::from_slice(&data.data)
                {
                    let events = self
                        .rooms
                        .mute(&session.room, &session.member, &member, is_muted);
                    self.apply(events, now);
                }
            }
            RtcEvent::RtpPacket(packet) => self.forward(id, &packet, now),
            other => session.meter.read(&other),
        }
    }

    fn welcome(&mut self, id: u64, now: Instant) {
        let Some(session) = self.sessions.get_mut(&id) else {
            return;
        };
        let mut is_told = session.tell(&ToMember::Hello {
            version: VERSION,
            slots: session.lines.len(),
        });
        let (room, member) = (session.room.clone(), session.member.clone());
        for (slot, speaker) in self.rooms.slots(&room, &member) {
            is_told &= session.tell(&ToMember::Slot {
                kind: "audio",
                slot,
                member: Some(speaker),
            });
        }
        for speaker in self.rooms.speakers(&room) {
            is_told &= session.tell(&ToMember::Speaking {
                member: speaker,
                is_speaking: true,
            });
        }
        if !is_told {
            self.remove(id, Reason::Lost, now);
        }
    }

    fn forward(&mut self, id: u64, packet: &RtpPacket, now: Instant) {
        let Some(session) = self.sessions.get(&id) else {
            return;
        };
        let (room, speaker) = (session.room.clone(), session.member.clone());
        let extensions = &packet.header.ext_vals;
        let is_voice = match (extensions.audio_level, extensions.voice_activity) {
            (None, None) => packet.payload.len() > LONGEST_SILENT_PACKET,
            (level, activity) => {
                activity == Some(true) || level.is_some_and(|level| level > VOICE_LEVEL)
            }
        };
        if is_voice {
            let events = self.rooms.heard(&room, &speaker, now - self.start);
            self.apply(events, now);
        }
        let Some(ids) = self.ids.get(&room) else {
            return;
        };
        for (listener, slot) in self.rooms.listeners(&room, &speaker) {
            let Some((id, session)) = ids
                .get(listener)
                .and_then(|id| Some((id, self.sessions.get_mut(id)?)))
            else {
                continue;
            };
            if !session.is_connected {
                continue;
            }
            let Some(line) = session.lines.get_mut(slot) else {
                continue;
            };
            let Some(place) = line.place(
                *packet.header.ssrc,
                *packet.seq_no,
                packet.header.timestamp,
                now,
            ) else {
                continue;
            };
            let level = ExtensionValues {
                audio_level: extensions.audio_level,
                voice_activity: extensions.voice_activity,
                ..ExtensionValues::default()
            };
            let repeated = session.red.and_then(|red| {
                let earlier = line.earlier(&place, &packet.payload)?;
                Some((
                    red,
                    repeat::with_earlier(session.opus, &earlier, &packet.payload)?,
                ))
            });
            let (format, payload) =
                repeated.unwrap_or_else(|| (session.opus, packet.payload.to_vec()));
            if let Some(stream) = session.rtc.direct_api().stream_tx_by_mid(line.mid, None) {
                let write = RtpWrite::new(format, place.seq.into(), place.time, now, payload);
                stream.write_rtp(
                    write
                        .marker(packet.header.marker || place.is_first)
                        .ext_vals(level),
                );
            }
            if session.rtc.handle_input(Input::Timeout(now)).is_ok() {
                self.waiting.push(*id);
            }
        }
    }

    fn apply(&mut self, events: Vec<squadline_core::Event>, now: Instant) {
        for squadline_core::Event { room, change } in events {
            let Some(ids) = self.ids.get(&room) else {
                continue;
            };
            let mut tell = |id: u64, message: &ToMember| {
                if let Some(session) = self.sessions.get_mut(&id) {
                    if !session.tell(message) {
                        session.rtc.disconnect();
                    }
                    self.waiting.push(id);
                }
            };
            match change {
                Change::Speaking {
                    member,
                    is_speaking,
                } => {
                    for id in ids.values() {
                        tell(
                            *id,
                            &ToMember::Speaking {
                                member: &member,
                                is_speaking,
                            },
                        );
                    }
                    if let Some(session) = ids.get(&member).and_then(|id| self.sessions.get_mut(id))
                    {
                        session.meter.speaks(is_speaking, now);
                    }
                    self.events.push(Event::Speaking {
                        room,
                        member,
                        is_speaking,
                    });
                }
                Change::Slot {
                    listener,
                    slot,
                    speaker,
                    ..
                } => {
                    let Some(id) = ids.get(&listener) else {
                        continue;
                    };
                    tell(
                        *id,
                        &ToMember::Slot {
                            kind: "audio",
                            slot,
                            member: speaker.as_deref(),
                        },
                    );
                    if let Some(line) = self
                        .sessions
                        .get_mut(id)
                        .and_then(|session| session.lines.get_mut(slot))
                    {
                        line.expect_new_speaker();
                    }
                }
                _ => {}
            }
        }
    }

    fn id_of(&self, room: &str, member: &str) -> Option<u64> {
        self.ids.get(room)?.get(member).copied()
    }

    fn remove(&mut self, id: u64, reason: Reason, now: Instant) {
        if let Some((room, member)) = self.forget(id, reason, now) {
            let events = self.rooms.leave(&room, &member);
            self.apply(events, now);
        }
    }

    /// Ends a session but leaves the member in the rules, for whoever takes over.
    fn forget(&mut self, id: u64, reason: Reason, now: Instant) -> Option<(String, String)> {
        let mut session = self.sessions.remove(&id)?;
        self.by_ufrag.remove(&session.ufrag);
        for address in &session.addresses {
            self.by_address.remove(address);
        }
        if let Some(members) = self.ids.get_mut(&session.room) {
            members.remove(&session.member);
            if members.is_empty() {
                self.ids.remove(&session.room);
            }
        }
        if let Some(reason) = reason.told() {
            session.tell(&ToMember::Bye { reason });
            let _ = session.rtc.handle_input(Input::Timeout(now));
            while let Ok(output @ (Output::Transmit(_) | Output::Event(_))) =
                session.rtc.poll_output()
            {
                if let Output::Transmit(packet) = output {
                    self.send(Packet {
                        protocol: packet.proto,
                        to: packet.destination,
                        bytes: packet.contents.into(),
                    });
                }
            }
        }
        let (room, member) = (session.room, session.member);
        let who = (room.clone(), member.clone());
        self.events.push(if session.is_connected {
            Event::Left {
                room,
                member,
                reason,
                call: session.meter.whole_call(now),
            }
        } else {
            Event::Failed {
                room,
                member,
                reason,
            }
        });
        Some(who)
    }
}

#[cfg(test)]
#[path = "engine_tests.rs"]
mod tests;
