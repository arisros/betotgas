use std::collections::BTreeMap;

use proptest::prelude::*;
use serde_json::json;

use super::*;
use crate::{Limits, Transport};

#[path = "../tests/support/rider.rs"]
#[allow(dead_code)]
mod rider;
use rider::{LOUD, PACKET_MS, QUIET, Rider};

const STEP: Duration = Duration::from_millis(5);

/// A server and its phones in one thread, with made-up time and a made-up network.
struct World {
    engine: Engine,
    now: Instant,
    steps: u64,
    riders: BTreeMap<&'static str, Phone>,
    on_the_way: Vec<(Instant, SocketAddr, SocketAddr, Vec<u8>)>,
    loss: f32,
    jitter_ms: u64,
    luck: fastrand::Rng,
    next_port: u16,
}

struct Phone {
    rider: Rider,
    address: SocketAddr,
    poll_at: Instant,
    speaks: Option<(u8, i8)>,
    is_cut_off: bool,
}

fn server() -> SocketAddr {
    "203.0.113.7:3478".parse().unwrap()
}

impl World {
    fn new(config: Config) -> Self {
        str0m::crypto::from_feature_flags().install_process_default();
        let now = Instant::now();
        Self {
            engine: Engine::new(config, server(), None, now),
            now,
            steps: 0,
            riders: BTreeMap::new(),
            on_the_way: vec![],
            loss: 0.0,
            jitter_ms: 0,
            luck: fastrand::Rng::with_seed(7),
            next_port: 40_000,
        }
    }

    fn try_join(&mut self, room: &str, name: &'static str, slots: usize) -> Result<(), JoinError> {
        self.next_port += 1;
        let address = SocketAddr::from(([198, 51, 100, 1], self.next_port));
        let (mut rider, offer) = Rider::new(Protocol::Udp, address, slots, self.now);
        let answer = self.engine.join(room, name, &offer, self.now)?;
        rider.accept(&answer, server());
        self.riders.insert(
            name,
            Phone {
                rider,
                address,
                poll_at: self.now,
                speaks: None,
                is_cut_off: false,
            },
        );
        Ok(())
    }

    fn with(members: &[&'static str]) -> Self {
        let mut world = Self::new(Config::default());
        for name in members {
            world.try_join("r", name, 4).unwrap();
        }
        world.run(2000);
        assert!(world.riders.values().all(|phone| phone.rider.is_connected));
        world.engine.events.clear();
        world
    }

    fn rider(&mut self, name: &str) -> &mut Rider {
        let phone = self.riders.get_mut(name).unwrap();
        phone.poll_at = self.now;
        &mut phone.rider
    }

    fn speaks(&mut self, name: &str, voice: impl Into<Option<u8>>) {
        self.riders.get_mut(name).unwrap().speaks = voice.into().map(|voice| (voice, LOUD));
    }

    fn post(&mut self, from: SocketAddr, to: SocketAddr, bytes: Vec<u8>) {
        if self.luck.f32() >= self.loss {
            let delay = Duration::from_millis(self.luck.u64(0..=self.jitter_ms));
            self.on_the_way.push((self.now + delay, from, to, bytes));
        }
    }

    fn run(&mut self, millis: u64) {
        let end = self.now + Duration::from_millis(millis);
        while self.now < end {
            self.now += STEP;
            self.steps += 1;
            self.step();
        }
    }

    fn step(&mut self) {
        let now = self.now;
        let (arrived, waiting) = std::mem::take(&mut self.on_the_way)
            .into_iter()
            .partition(|packet| packet.0 <= now);
        self.on_the_way = waiting;
        let arrived: Vec<_> = arrived;
        for (_, from, to, bytes) in arrived {
            let phone = self
                .riders
                .values_mut()
                .find(|phone| phone.address == to || phone.address == from);
            if phone.as_ref().is_some_and(|phone| phone.is_cut_off) {
                continue;
            }
            if to == server() {
                self.engine.receive(Protocol::Udp, from, &bytes, now);
            } else if let Some(phone) = phone {
                phone.rider.receive(&bytes, now);
                phone.poll_at = now;
            }
        }
        if self.engine.wake_at().is_some_and(|at| at <= now) {
            self.engine.wake(now);
        }
        let mut sent = vec![];
        for phone in self.riders.values_mut() {
            if let Some((voice, level)) = phone
                .speaks
                .filter(|_| self.steps.is_multiple_of(u64::from(PACKET_MS) / 5))
            {
                phone.rider.speak(voice, level, now);
                phone.poll_at = now;
            }
            if phone.poll_at <= now {
                let (packets, at) = phone.rider.poll(now);
                phone.poll_at = at;
                sent.extend(
                    packets
                        .into_iter()
                        .map(|bytes| (phone.address, server(), bytes)),
                );
            }
        }
        sent.extend(
            self.engine
                .packets
                .drain(..)
                .map(|packet| (server(), packet.to, packet.bytes)),
        );
        for (from, to, bytes) in sent {
            self.post(from, to, bytes);
        }
    }

    fn left(&mut self, member: &str) -> Vec<Reason> {
        let reasons = self.engine.events.iter().filter_map(|event| match event {
            Event::Left {
                member: who,
                reason,
                ..
            } if who == member => Some(*reason),
            _ => None,
        });
        reasons.collect()
    }
}

#[test]
fn everyone_hears_the_speaker_except_the_speaker_and_other_rooms() {
    let mut world = World::with(&["a", "b", "c"]);
    world.try_join("other", "d", 4).unwrap();
    world.run(1000);
    world.speaks("a", 1);
    world.run(2000);
    world.speaks("a", None);
    world.run(100);
    assert_eq!(world.rider("a").voices(), [0; 0]);
    assert_eq!(world.rider("b").voices(), [1]);
    assert_eq!(world.rider("c").voices(), [1]);
    assert_eq!(world.rider("d").voices(), [0; 0]);
    assert_eq!(world.rider("b").heard.len(), 50);
    assert!(
        world
            .rider("b")
            .has(&json!({ "type": "slot", "kind": "audio", "slot": 0, "member": "a" }))
    );
    assert!(
        world
            .rider("a")
            .has(&json!({ "type": "speaking", "member": "a", "isSpeaking": true }))
    );
    let event = Event::Speaking {
        room: "r".into(),
        member: "a".into(),
        is_speaking: true,
    };
    assert_eq!(
        world.engine.events.iter().filter(|e| **e == event).count(),
        1
    );
}

#[test]
fn a_slot_is_one_unbroken_stream_when_the_speaker_changes() {
    let mut world = World::with(&["a", "b", "c"]);
    for (name, voice) in [("a", 1), ("b", 2), ("a", 3)] {
        world.speaks(name, voice);
        world.run(1000);
        world.speaks(name, None);
        world.run(1000);
    }
    let heard = &world.rider("c").heard;
    assert_eq!(
        heard.iter().map(|h| h.voice).collect::<Vec<_>>(),
        [vec![1; 25], vec![2; 25], vec![3; 25]].concat()
    );
    assert!(heard.iter().all(|h| h.slot == 0));
    assert!(
        heard.windows(2).all(|pair| pair[1].seq == pair[0].seq + 1),
        "no holes that sound like lost packets"
    );
    let steps: Vec<_> = heard
        .windows(2)
        .map(|pair| pair[1].time.wrapping_sub(pair[0].time))
        .collect();
    assert_eq!(
        steps.iter().filter(|step| **step == PACKET_MS * 48).count(),
        72
    );
    assert_eq!(
        steps
            .iter()
            .filter(|step| (40_000..60_000).contains(*step))
            .count(),
        2,
        "a second of silence stays a second"
    );
}

#[test]
fn silence_is_not_a_voice_and_frees_the_slot() {
    let mut world = World::with(&["a", "b"]);
    world.riders.get_mut("a").unwrap().speaks = Some((1, QUIET));
    world.run(1000);
    assert_eq!(world.rider("b").heard, []);
    world.speaks("a", 1);
    world.run(1000);
    world.riders.get_mut("a").unwrap().speaks = Some((9, QUIET));
    world.run(2000);
    let tail = world
        .rider("b")
        .heard
        .iter()
        .filter(|h| h.voice == 9)
        .count();
    assert!(
        (14..=18).contains(&tail),
        "the end of a word gets through, then nothing: {tail}"
    );
    assert!(
        world
            .rider("b")
            .has(&json!({ "type": "slot", "kind": "audio", "slot": 0, "member": null }))
    );
}

#[test]
fn a_pause_of_the_same_speaker_does_not_look_like_lost_packets() {
    let mut world = World::with(&["a", "b"]);
    for level in [LOUD, QUIET, LOUD] {
        world.riders.get_mut("a").unwrap().speaks = Some((1, level));
        world.run(2000);
    }
    let heard = &world.rider("b").heard;
    assert!(heard.len() > 100);
    assert!(heard.windows(2).all(|pair| pair[1].seq == pair[0].seq + 1));
}

#[test]
fn a_mute_works_over_the_data_channel_for_one_listener() {
    let mut world = World::with(&["a", "b", "c"]);
    world.rider("b").mute("a", true);
    world.run(100);
    world.speaks("a", 1);
    world.run(500);
    assert_eq!(
        (world.rider("b").voices(), world.rider("c").voices()),
        (vec![], vec![1])
    );
    world.rider("b").mute("a", false);
    world.run(500);
    assert_eq!(world.rider("b").voices(), [1]);
}

#[test]
fn nonsense_on_the_data_channel_changes_nothing() {
    let mut world = World::with(&["a", "b"]);
    for text in [
        "",
        "{",
        "[]",
        "null",
        r#"{"type":"mute"}"#,
        r#"{"type":"hello","version":9}"#,
        &"x".repeat(5000),
    ] {
        world.rider("b").send(text);
    }
    world.speaks("a", 1);
    world.run(1000);
    assert_eq!(world.rider("b").voices(), [1]);
}

#[test]
fn a_late_member_is_told_who_speaks() {
    let mut world = World::with(&["a", "b"]);
    world.speaks("a", 1);
    world.run(1000);
    world.try_join("r", "c", 4).unwrap();
    world.run(2000);
    let hello = json!({ "type": "hello", "version": 1, "slots": 4 });
    assert_eq!(world.rider("c").messages[0], hello);
    assert!(
        world
            .rider("c")
            .has(&json!({ "type": "slot", "kind": "audio", "slot": 0, "member": "a" }))
    );
    assert!(
        world
            .rider("c")
            .has(&json!({ "type": "speaking", "member": "a", "isSpeaking": true }))
    );
    assert_eq!(world.rider("c").voices(), [1]);
}

#[test]
fn more_speakers_than_slots_wait_for_their_turn() {
    let mut world = World::new(Config::default());
    for (name, slots) in [("a", 4), ("b", 4), ("c", 1)] {
        world.try_join("r", name, slots).unwrap();
    }
    world.run(2000);
    world.speaks("a", 1);
    world.run(500);
    world.speaks("b", 2);
    world.run(500);
    assert_eq!(world.rider("c").voices(), [1]);
    world.speaks("a", None);
    world.run(1000);
    assert_eq!(world.rider("c").voices(), [1, 2]);
}

#[test]
fn joining_again_replaces_the_old_connection() {
    let mut world = World::with(&["a", "b"]);
    world.speaks("a", 1);
    world.run(500);
    let old = world.riders.remove("a").unwrap();
    world.riders.insert("old", old);
    world.try_join("r", "a", 4).unwrap();
    world.run(2000);
    assert!(
        world
            .rider("old")
            .has(&json!({ "type": "bye", "reason": "replaced" }))
    );
    assert_eq!(world.left("a"), [Reason::Replaced]);
    assert!(world.engine.events.contains(&Event::Joined {
        room: "r".into(),
        member: "a".into()
    }));
    world.rider("b").heard.clear();
    world.speaks("a", 2);
    world.run(500);
    assert_eq!(
        world.rider("b").voices(),
        [2],
        "the old connection is not heard any more"
    );
    assert_eq!(world.engine.stats().members, 2);
}

#[test]
fn leaving_says_goodbye_and_leaves_nothing_behind() {
    let mut world = World::with(&["a", "b"]);
    world.speaks("a", 1);
    world.run(500);
    world.engine.leave("r", "a", world.now);
    world.run(100);
    assert!(
        world
            .rider("a")
            .has(&json!({ "type": "bye", "reason": "left" }))
    );
    assert!(
        world
            .rider("b")
            .has(&json!({ "type": "slot", "kind": "audio", "slot": 0, "member": null }))
    );
    world.engine.leave("r", "b", world.now);
    let engine = &world.engine;
    assert_eq!(
        (
            engine.sessions.len(),
            engine.ids.len(),
            engine.by_ufrag.len(),
            engine.by_address.len()
        ),
        (0, 0, 0, 0)
    );
    assert!(engine.rooms.is_empty() && engine.wake_at().is_none());
}

#[test]
fn a_short_hole_in_the_network_heals_and_a_long_one_ends_the_connection() {
    let mut world = World::with(&["a", "b"]);
    world.speaks("a", 1);
    world.riders.get_mut("b").unwrap().is_cut_off = true;
    world.run(8000);
    world.riders.get_mut("b").unwrap().is_cut_off = false;
    world.rider("b").heard.clear();
    world.run(3000);
    assert_eq!(world.rider("b").voices(), [1]);
    assert_eq!(world.left("b"), []);
    world.riders.get_mut("b").unwrap().is_cut_off = true;
    world.run(16_000);
    assert_eq!(world.left("b"), [Reason::Lost]);
}

#[test]
fn a_phone_that_never_connects_is_forgotten() {
    let mut world = World::with(&["a"]);
    world.try_join("r", "b", 4).unwrap();
    world.riders.get_mut("b").unwrap().is_cut_off = true;
    world.run(16_000);
    assert_eq!(world.engine.stats().members, 1);
    assert_eq!(world.left("b"), [], "it never joined, so it did not leave");
}

#[test]
fn a_phone_keeps_its_connection_when_its_address_changes() {
    let mut world = World::with(&["a", "b"]);
    let known = world.engine.by_address.len();
    world.speaks("a", 1);
    world.riders.get_mut("b").unwrap().address = "198.51.100.99:50000".parse().unwrap();
    world.run(8000);
    world.rider("b").heard.clear();
    world.run(1000);
    assert_eq!(world.rider("b").voices(), [1]);
    assert_eq!(world.engine.by_address.len(), known + 1);
}

#[test]
fn an_address_goes_to_the_phone_that_uses_it_now() {
    let mut world = World::with(&["a", "b"]);
    let before = world.riders.get_mut("b").unwrap();
    before.is_cut_off = true;
    let address = before.address;
    world.riders.remove("b");
    world.try_join("r", "c", 4).unwrap();
    world.riders.get_mut("c").unwrap().address = address;
    world.speaks("a", 1);
    world.run(3000);
    assert_eq!(world.rider("c").voices(), [1]);
}

#[test]
fn a_flood_is_cut_off_without_hurting_the_others() {
    let mut world = World::with(&["a", "b", "c"]);
    for _ in 0..200 {
        for _ in 0..10 {
            let now = world.now;
            world.rider("a").speak(1, LOUD, now);
        }
        world.run(5);
    }
    let dropped = world.engine.stats().dropped;
    assert!(dropped > 1000, "{dropped}");
    assert!(world.rider("b").heard.len() < 500);
    world.rider("c").heard.clear();
    world.speaks("b", 2);
    world.run(1000);
    assert!(
        world
            .rider("c")
            .heard
            .iter()
            .filter(|h| h.voice == 2)
            .count()
            >= 24
    );
}

#[test]
fn limits_and_bad_offers_are_refused_with_a_reason() {
    let mut world = World::new(Config {
        limits: Limits {
            rooms: 1,
            members: 1,
            ..Limits::default()
        },
        ..Config::default()
    });
    world.try_join("r", "a", 4).unwrap();
    assert_eq!(world.try_join("r", "b", 4), Err(JoinError::RoomFull));
    assert_eq!(world.try_join("s", "b", 4), Err(JoinError::TooManyRooms));
    assert_eq!(
        world.engine.join("r", "", "", world.now),
        Err(JoinError::BadName)
    );
    assert_eq!(
        world.engine.join("r", &"x".repeat(129), "", world.now),
        Err(JoinError::BadName)
    );
    assert!(matches!(
        world.engine.join("r", "a", "v=0", world.now),
        Err(JoinError::BadOffer(_))
    ));
    world.run(2000);
    assert!(
        world.rider("a").is_connected,
        "a bad offer does not push out the member who is there"
    );
}

#[test]
fn speech_gets_through_a_bad_network() {
    let mut world = World::with(&["a", "b", "c"]);
    (world.loss, world.jitter_ms) = (0.1, 60);
    world.speaks("a", 1);
    world.run(20_000);
    let heard = world.rider("b").heard.len();
    assert!(
        (370..=440).contains(&heard),
        "10% lost each way leaves about 81% of 500: {heard}"
    );
    world.speaks("a", None);
    world.run(3000);
    world.speaks("c", 3);
    world.run(3000);
    assert!(
        world
            .rider("b")
            .heard
            .iter()
            .rev()
            .take(30)
            .all(|h| h.voice == 3)
    );
    assert!(
        world
            .rider("b")
            .has(&json!({ "type": "speaking", "member": "c", "isSpeaking": true }))
    );
}

#[test]
fn a_lost_packet_is_heard_from_the_next_one() {
    let mut world = World::with(&["a", "b"]);
    world.speaks("a", 1);
    world.run(1000);
    world.rider("b").heard.clear();
    world.rider("b").repeated.clear();
    (world.loss, world.jitter_ms) = (0.1, 30);
    world.run(20_000);
    let listener = world.rider("b");
    let arrived: std::collections::BTreeSet<_> =
        listener.heard.iter().map(|heard| heard.time).collect();
    let mut known = arrived.clone();
    known.extend(&listener.repeated);
    assert!((380..=430).contains(&arrived.len()), "{}", arrived.len());
    assert!(known.len() > arrived.len() + 25, "{} known", known.len());
    assert!(listener.heard.iter().all(|heard| heard.voice == 1));
}

#[test]
fn a_call_is_measured_while_it_lasts_and_as_a_whole() {
    let mut world = World::with(&["a", "b"]);
    (world.loss, world.jitter_ms) = (0.1, 60);
    world.speaks("a", 1);
    world.run(40_000);
    let calls = world.engine.calls(world.now);
    let call = |name: &str| &calls[&("r".to_owned(), name.to_owned())];
    let (a, b) = (call("a"), call("b"));
    assert_eq!(a.transport, Some(Transport::Udp));
    assert!(a.is_speaking && !b.is_speaking);
    assert!((39..=40).contains(&a.spoken_for.as_secs()), "{a:?}");
    assert_eq!(b.spoken_for, Duration::ZERO);
    assert!((1..=25).contains(&a.lost_from.unwrap()), "{a:?}");
    assert!((1..=25).contains(&b.lost_to.unwrap()), "{b:?}");
    assert!((10..=130).contains(&b.delay.unwrap().as_millis()), "{b:?}");
    assert_eq!((a.lost_to, b.lost_from), (None, None));

    world.loss = 0.0;
    world.run(20_000);
    let now = &world.engine.calls(world.now)[&("r".to_owned(), "b".to_owned())];
    assert_eq!(now.lost_to, Some(0));
    world.engine.leave("r", "b", world.now);
    let whole = world.engine.events.iter().find_map(|event| match event {
        Event::Left { member, call, .. } if member == "b" => Some(call),
        _ => None,
    });
    assert!((1..=20).contains(&whole.unwrap().lost_to.unwrap()));
}

#[test]
fn the_app_hears_about_a_member_who_never_connects() {
    let mut world = World::new(Config::default());
    world.loss = 1.0;
    world.try_join("r", "a", 4).unwrap();
    world.run(20_000);
    let failed = Event::Failed {
        room: "r".into(),
        member: "a".into(),
        reason: Reason::Lost,
    };
    assert_eq!(world.engine.events, [failed]);
}

#[test]
fn riders_connect_through_a_bad_network() {
    let mut world = World::new(Config::default());
    (world.loss, world.jitter_ms) = (0.05, 60);
    for name in ["a", "b", "c", "d", "e", "f"] {
        world.try_join("r", name, 4).unwrap();
    }
    world.run(60_000);
    assert!(
        world
            .riders
            .values()
            .all(|phone| phone.rider.is_connected && !phone.rider.messages.is_empty())
    );
}

#[test]
#[ignore = "about a minute in release mode"]
fn ten_riders_for_an_hour() {
    let names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    let mut world = World::with(&names);
    let minutes: usize = std::env::var("MINUTES").map_or(60, |text| text.parse().unwrap());
    let mut expected = 0;
    for minute in 0..minutes {
        for turn in 0..6 {
            let name = names[(minute * 6 + turn) % names.len()];
            world.speaks(name, 1);
            world.run(8000);
            world.speaks(name, None);
            world.run(2000);
            expected += 200 * 9;
        }
        world.engine.events.clear();
        for phone in world.riders.values_mut() {
            assert!(phone.rider.messages.drain(..).count() < 50);
        }
        let heard: usize = world
            .riders
            .values_mut()
            .map(|phone| phone.rider.heard.drain(..).count())
            .sum();
        expected -= heard;
        assert_eq!(expected, 0, "minute {minute}");
        println!("minute {minute} memory {} kB", resident_kb());
    }
}

fn resident_kb() -> u64 {
    let output = std::process::Command::new("ps")
        .args(["-o", "rss=", "-p", &std::process::id().to_string()])
        .output();
    String::from_utf8(output.unwrap().stdout)
        .unwrap()
        .trim()
        .parse()
        .unwrap()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn hostile_packets_never_stop_the_server(
        packets in prop::collection::vec((any::<bool>(), 0..256_usize, prop::collection::vec(any::<u8>(), 0..200)), 1..150),
        first in prop::sample::select(vec![0_u8, 1, 20, 22, 23, 63, 128, 144, 200, 201, 255]),
    ) {
        let mut world = World::with(&["a", "b"]);
        let known = world.riders["a"].address;
        for (is_known, port, mut bytes) in packets {
            if let Some(byte) = bytes.first_mut() {
                *byte = first;
            }
            let from = if is_known { known } else { SocketAddr::from(([192, 0, 2, 1], port as u16 + 1)) };
            world.engine.receive(Protocol::Udp, from, &bytes, world.now);
        }
        prop_assert_eq!(world.engine.by_address.len(), 2);
        world.run(1500);
        world.speaks("b", 2);
        world.run(500);
        prop_assert_eq!(world.engine.stats().members, 2);
        prop_assert_eq!(world.rider("a").voices(), [2]);
    }

    #[test]
    fn hostile_offers_are_only_refused(cut in 0..3000_usize, at in 0..3000_usize, noise in ".{0,40}") {
        let mut world = World::new(Config::default());
        let (_, offer) = Rider::new(Protocol::Udp, "198.51.100.1:5000".parse().unwrap(), 4, world.now);
        let at = at.min(offer.len());
        let end = (at + cut).min(offer.len());
        let changed = format!("{}{noise}{}", &offer[..at], &offer[end..]);
        let _ = world.engine.join("r", "a", &changed, world.now);
        world.run(50);
    }
}

#[test]
fn data_goes_both_ways_and_lost_data_does_not_hold_up_the_rest() {
    let mut world = World::with(&["a", "b"]);
    world.loss = 0.2;
    for number in 0..100 {
        world.rider("a").send_data(&[1, number]);
        let now = world.now;
        world.engine.send_data("r", "b", &[2, number], now);
        world.run(100);
    }
    let from_a = std::mem::take(&mut world.engine.data);
    assert!(from_a.iter().all(|data| data.member == "a"));
    let to_b = std::mem::take(&mut world.rider("b").data);
    for arrived in [from_a.len(), to_b.len()] {
        assert!((60..100).contains(&arrived), "{arrived} of 100");
    }
    assert!(world.rider("a").data.is_empty());
}
