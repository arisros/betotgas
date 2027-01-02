use std::collections::HashMap;

use serde::Serialize;
use squadline::{Call, Event, Reason, Stats, Transport, Voice};
use tokio::sync::broadcast::error::RecvError;

use crate::{SharedRooms, caller::CallerDetails, monitor::Monitor};

/// The room, and the member as the voice server calls them.
pub type Seat = (String, String);

/// Who is behind a voice.
#[derive(Clone, Serialize)]
pub struct Talker {
    pub rider: String,
    #[serde(flatten)]
    pub caller: CallerDetails,
}

#[derive(Serialize)]
pub struct CallNumbers {
    transport: Option<&'static str>,
    /// Missing while the phone is still connecting.
    seconds: Option<u64>,
    spoken_seconds: u64,
    is_speaking: bool,
    delay_ms: Option<u64>,
    lost_from: Option<u8>,
    lost_to: Option<u8>,
}

impl From<&Call> for CallNumbers {
    fn from(call: &Call) -> Self {
        Self {
            transport: call.transport.map(|transport| match transport {
                Transport::Udp => "UDP",
                _ => "TCP",
            }),
            seconds: call.connected_for.map(|length| length.as_secs()),
            spoken_seconds: call.spoken_for.as_secs(),
            is_speaking: call.is_speaking,
            delay_ms: call.delay.map(|delay| delay.as_millis() as u64),
            lost_from: call.lost_from,
            lost_to: call.lost_to,
        }
    }
}

#[derive(Serialize)]
struct Talk<'a> {
    room: &'a str,
    #[serde(flatten)]
    talker: &'a Talker,
    #[serde(flatten)]
    numbers: CallNumbers,
}

#[derive(Serialize)]
pub struct VoiceOverview<'a> {
    talks: Vec<Talk<'a>>,
    bytes_in: u64,
    bytes_out: u64,
    dropped: u64,
}

/// What the voice server knows at one moment.
pub struct Measured {
    calls: HashMap<Seat, Call>,
    stats: Stats,
}

impl Measured {
    pub async fn read(voice: &Voice) -> Self {
        Self {
            calls: voice.calls().await,
            stats: voice.stats(),
        }
    }

    pub fn overview<'a>(&'a self, talkers: &'a HashMap<Seat, Talker>) -> VoiceOverview<'a> {
        let mut seats: Vec<_> = self.calls.iter().collect();
        seats.sort_by_key(|(seat, _)| *seat);
        let talks = seats.into_iter().filter_map(|(seat, call)| {
            Some(Talk {
                room: &seat.0,
                talker: talkers.get(seat)?,
                numbers: call.into(),
            })
        });
        VoiceOverview {
            talks: talks.collect(),
            bytes_in: self.stats.bytes_in,
            bytes_out: self.stats.bytes_out,
            dropped: self.stats.dropped,
        }
    }
}

/// Tells the monitor how every call went, until the voice server stops.
pub async fn watch_voice(voice: Voice, monitor: Monitor, rooms: SharedRooms) {
    let mut events = voice.events();
    loop {
        match events.recv().await {
            // The seat belongs to the newer connection by now.
            Ok(Event::Left {
                room,
                member,
                reason: Reason::Replaced,
                call,
            }) => monitor.report_talk(&(room, member), &call),
            Ok(Event::Failed {
                reason: Reason::Replaced,
                ..
            }) => {}
            Ok(Event::Left {
                room, member, call, ..
            }) => {
                let seat = (room, member);
                monitor.report_talk(&seat, &call);
                monitor.forget_talker(&seat);
            }
            Ok(Event::Failed {
                room,
                member,
                reason,
            }) => {
                let seat = (room, member);
                if reason == Reason::Lost && rooms.lock().is_first_voice_failure(&seat) {
                    monitor.report_failed_talk(&seat);
                }
                monitor.forget_talker(&seat);
            }
            Ok(_) => {}
            Err(RecvError::Lagged(_)) => {
                let calls = voice.calls().await;
                monitor.keep_talkers(|seat| calls.contains_key(seat));
            }
            Err(RecvError::Closed) => return,
        }
    }
}
