use std::time::{Duration, Instant};

use str0m::Event;
use str0m::net::Protocol;

/// How a member is connected, and how well.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
#[non_exhaustive]
pub struct Call {
    /// Missing until it is measured, some seconds after the start.
    pub transport: Option<Transport>,
    /// Missing while the member is not connected yet.
    pub connected_for: Option<Duration>,
    /// How long the member spoke, all together.
    pub spoken_for: Duration,
    /// Whether the member speaks now.
    pub is_speaking: bool,
    /// To the member and back. Measured only while the member hears somebody.
    pub delay: Option<Duration>,
    /// Percent of the member's packets that never came here.
    pub lost_from: Option<u8>,
    /// Percent of the packets for the member that never came there.
    pub lost_to: Option<u8>,
}

/// What carries the packets of a member.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Transport {
    /// The usual way.
    Udp,
    /// The way for networks that block UDP. One lost packet holds up the ones after it.
    Tcp,
}

/// A number that is measured again and again.
#[derive(Default)]
struct Measured {
    last: Option<f64>,
    sum: f64,
    count: u32,
}

impl Measured {
    fn add(&mut self, value: f64) {
        self.last = Some(value);
        self.sum += value;
        self.count += 1;
    }

    fn mean(&self) -> Option<f64> {
        (self.count > 0).then(|| self.sum / f64::from(self.count))
    }
}

#[derive(Default)]
pub(crate) struct Meter {
    transport: Option<Transport>,
    connected_at: Option<Instant>,
    speaking_since: Option<Instant>,
    spoken_for: Duration,
    packets: u64,
    delay: Measured,
    lost_from: Measured,
    lost_to: Measured,
}

impl Meter {
    pub fn connected(&mut self, now: Instant) {
        self.connected_at = Some(now);
    }

    pub fn speaks(&mut self, is_speaking: bool, now: Instant) {
        if let Some(since) = self.speaking_since.take() {
            self.spoken_for += now - since;
        }
        self.speaking_since = is_speaking.then_some(now);
    }

    pub fn read(&mut self, event: &Event) {
        match event {
            Event::PeerStats(stats) => {
                if let Some(pair) = &stats.selected_candidate_pair {
                    let is_udp = pair.protocol == Protocol::Udp;
                    self.transport = Some(if is_udp {
                        Transport::Udp
                    } else {
                        Transport::Tcp
                    });
                }
            }
            // The numbers stay as they were while nobody speaks, and the loss is then missing.
            Event::MediaEgressStats(stats) => {
                if let Some(loss) = stats.loss {
                    self.lost_to.add(f64::from(loss));
                    if let Some(delay) = stats.rtt {
                        self.delay.add(delay.as_secs_f64());
                    }
                }
            }
            Event::MediaIngressStats(stats) => {
                if let Some(loss) = stats.loss.filter(|_| stats.packets > self.packets) {
                    self.lost_from.add(f64::from(loss));
                }
                self.packets = stats.packets;
            }
            _ => {}
        }
    }

    pub fn now(&self, now: Instant) -> Call {
        self.call(now, |measured| measured.last)
    }

    pub fn whole_call(&self, now: Instant) -> Call {
        self.call(now, Measured::mean)
    }

    fn call(&self, now: Instant, pick: impl Fn(&Measured) -> Option<f64>) -> Call {
        let percent = |measured| pick(measured).map(|loss| (loss * 100.0).round() as u8);
        let speaking_for = self.speaking_since.map_or(Duration::ZERO, |at| now - at);
        Call {
            transport: self.transport,
            connected_for: self.connected_at.map(|at| now - at),
            spoken_for: self.spoken_for + speaking_for,
            is_speaking: self.speaking_since.is_some(),
            delay: pick(&self.delay).map(Duration::from_secs_f64),
            lost_from: percent(&self.lost_from),
            lost_to: percent(&self.lost_to),
        }
    }
}
