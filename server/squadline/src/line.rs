use std::time::Instant;

use str0m::media::Mid;

use crate::repeat::Earlier;

const CLOCK_RATE: f64 = 48_000.0;

/// One receiving slot of a phone. It turns packets of changing speakers into one unbroken stream.
pub(crate) struct Line {
    pub mid: Mid,
    source: Option<u32>,
    first_seq: u64,
    seq_offset: u64,
    time_offset: u32,
    last_seq: u64,
    last_time: u32,
    sent_at: Instant,
    newest: Option<(u32, Vec<u8>)>,
}

#[derive(Debug, PartialEq)]
pub(crate) struct Place {
    pub seq: u64,
    pub time: u32,
    pub is_first: bool,
}

impl Line {
    pub fn new(mid: Mid, now: Instant) -> Self {
        Self {
            mid,
            source: None,
            first_seq: 0,
            seq_offset: 0,
            time_offset: 0,
            last_seq: 1000,
            last_time: 0,
            sent_at: now,
            newest: None,
        }
    }

    pub fn expect_new_speaker(&mut self) {
        self.source = None;
    }

    /// Nothing comes back for a packet that is older than the speaker's first one here.
    pub fn place(&mut self, source: u32, seq: u64, time: u32, now: Instant) -> Option<Place> {
        let is_first = self.source != Some(source);
        if is_first {
            let elapsed = (now - self.sent_at).as_secs_f64() * CLOCK_RATE;
            self.source = Some(source);
            self.newest = None;
            self.first_seq = seq;
            self.seq_offset = (self.last_seq + 1).wrapping_sub(seq);
            self.time_offset = self
                .last_time
                .wrapping_add(elapsed as u64 as u32)
                .wrapping_sub(time);
        }
        if seq < self.first_seq {
            return None;
        }
        let place = Place {
            seq: seq.wrapping_add(self.seq_offset),
            time: time.wrapping_add(self.time_offset),
            is_first,
        };
        if place.seq > self.last_seq {
            (self.last_seq, self.last_time, self.sent_at) = (place.seq, place.time, now);
        }
        Some(place)
    }

    /// Call it after `place`. A late packet goes out alone, since a newer one repeated what it could.
    pub fn earlier(&mut self, place: &Place, payload: &[u8]) -> Option<Earlier> {
        if place.seq != self.last_seq {
            return None;
        }
        let (time, payload) = self.newest.replace((place.time, payload.to_vec()))?;
        Some(Earlier {
            time_back: place.time.wrapping_sub(time),
            payload,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    #[test]
    fn a_new_speaker_continues_where_the_last_one_stopped() {
        let start = Instant::now();
        let mut line = Line::new(Mid::from("0"), start);
        let at = |ms| start + Duration::from_millis(ms);
        assert_eq!(
            line.place(1, 50_000, 7_000, at(0)),
            Some(Place {
                seq: 1001,
                time: 0,
                is_first: true
            })
        );
        assert_eq!(
            line.place(1, 50_001, 8_920, at(40)),
            Some(Place {
                seq: 1002,
                time: 1920,
                is_first: false
            })
        );
        line.expect_new_speaker();
        assert_eq!(
            line.place(2, 9, u32::MAX, at(1040)),
            Some(Place {
                seq: 1003,
                time: 49_920,
                is_first: true
            })
        );
        assert_eq!(
            line.place(2, 10, 1919, at(1080)),
            Some(Place {
                seq: 1004,
                time: 51_840,
                is_first: false
            })
        );
    }

    #[test]
    fn late_packets_keep_their_place_but_never_reach_into_the_speaker_before() {
        let now = Instant::now();
        let mut line = Line::new(Mid::from("0"), now);
        line.place(1, 100, 0, now);
        line.place(1, 102, 3840, now);
        assert_eq!(line.place(1, 101, 1920, now).unwrap().seq, 1002);
        line.expect_new_speaker();
        assert_eq!(line.place(2, 500, 0, now).unwrap().seq, 1004);
        assert_eq!(line.place(2, 499, 0, now), None);
    }
}
