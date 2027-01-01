use std::time::Duration;

use squadline_core::{Change, Event, Kind, Limits, Refused, Rooms};

const fn ms(millis: u64) -> Duration {
    Duration::from_millis(millis)
}

fn rooms(slots: usize) -> Rooms {
    Rooms::new(Limits {
        rooms: 2,
        members: 4,
        slots,
        silence: ms(600),
    })
}

fn joined(slots: usize, members: &[&str]) -> Rooms {
    let mut rooms = rooms(slots);
    for member in members {
        rooms.join("r", member, 9).unwrap();
    }
    rooms
}

fn hears(rooms: &Rooms, speaker: &str) -> Vec<(String, usize)> {
    rooms
        .listeners("r", speaker)
        .map(|(listener, slot)| (listener.to_owned(), slot))
        .collect()
}

fn slot(listener: &str, slot: usize, speaker: Option<&str>) -> Event {
    let change = Change::Slot {
        listener: listener.into(),
        kind: Kind::Audio,
        slot,
        speaker: speaker.map(Into::into),
    };
    Event {
        room: "r".into(),
        change,
    }
}

fn speaking(member: &str, is_speaking: bool) -> Event {
    Event {
        room: "r".into(),
        change: Change::Speaking {
            member: member.into(),
            is_speaking,
        },
    }
}

#[test]
fn a_speaker_reaches_everyone_else_in_the_room() {
    let mut rooms = joined(2, &["a", "b", "c"]);
    rooms.join("other", "d", 9).unwrap();
    let events = rooms.heard("r", "a", ms(0));
    assert_eq!(
        events,
        [
            speaking("a", true),
            slot("b", 0, Some("a")),
            slot("c", 0, Some("a"))
        ]
    );
    assert_eq!(hears(&rooms, "a"), [("b".into(), 0), ("c".into(), 0)]);
    assert_eq!(rooms.heard("r", "a", ms(20)), []);
}

#[test]
fn a_short_pause_keeps_the_slot_and_a_long_one_frees_it() {
    let mut rooms = joined(1, &["a", "b"]);
    rooms.heard("r", "a", ms(0));
    assert_eq!(rooms.tick(ms(599)), []);
    assert_eq!(
        rooms.tick(ms(600)),
        [speaking("a", false), slot("b", 0, None)]
    );
}

#[test]
fn the_first_to_wait_gets_the_first_free_slot() {
    let mut rooms = joined(1, &["a", "b", "c", "d"]);
    rooms.heard("r", "d", ms(0));
    rooms.heard("r", "c", ms(100));
    rooms.heard("r", "b", ms(200));
    assert!(!hears(&rooms, "c").contains(&("a".into(), 0)));
    rooms.heard("r", "b", ms(500));
    rooms.heard("r", "c", ms(500));
    let events = rooms.tick(ms(600));
    assert!(events.contains(&slot("a", 0, Some("c"))), "{events:?}");
}

#[test]
fn a_mute_counts_for_one_listener_and_frees_the_slot_for_another_voice() {
    let mut rooms = joined(1, &["a", "b", "c", "d"]);
    rooms.heard("r", "a", ms(0));
    rooms.heard("r", "b", ms(0));
    assert_eq!(
        rooms.mute("r", "c", "a", true),
        [slot("c", 0, None), slot("c", 0, Some("b"))]
    );
    assert_eq!(hears(&rooms, "a"), [("b".into(), 0), ("d".into(), 0)]);
}

#[test]
fn an_unmuted_speaker_is_heard_at_once() {
    let mut rooms = joined(2, &["a", "b"]);
    rooms.mute("r", "b", "a", true);
    rooms.heard("r", "a", ms(0));
    assert_eq!(hears(&rooms, "a"), []);
    assert_eq!(rooms.mute("r", "b", "a", false), [slot("b", 0, Some("a"))]);
}

#[test]
fn a_late_member_hears_who_is_already_speaking() {
    let mut rooms = joined(2, &["a"]);
    rooms.heard("r", "a", ms(0));
    let events = rooms.join("r", "b", 9).unwrap();
    assert!(events.contains(&slot("b", 0, Some("a"))), "{events:?}");
}

#[test]
fn joining_again_starts_fresh_but_keeps_the_mutes() {
    let mut rooms = joined(2, &["a", "b"]);
    rooms.mute("r", "b", "a", true);
    rooms.heard("r", "a", ms(0));
    rooms.heard("r", "b", ms(0));
    assert_eq!(
        rooms.join("r", "a", 9).unwrap(),
        [speaking("a", false), slot("a", 0, Some("b"))]
    );
    rooms.join("r", "b", 9).unwrap();
    rooms.heard("r", "a", ms(100));
    assert_eq!(hears(&rooms, "a"), []);
    assert_eq!(rooms.members("r").count(), 2);
}

#[test]
fn a_mute_ends_when_the_muted_member_leaves() {
    let mut rooms = joined(2, &["a", "b"]);
    rooms.mute("r", "b", "a", true);
    rooms.leave("r", "a");
    rooms.join("r", "a", 9).unwrap();
    rooms.heard("r", "a", ms(0));
    assert_eq!(hears(&rooms, "a"), [("b".into(), 0)]);
}

#[test]
fn full_rooms_refuse_new_members_but_let_a_member_return() {
    let mut rooms = joined(1, &["a", "b", "c", "d"]);
    assert_eq!(rooms.join("r", "e", 9), Err(Refused::RoomFull));
    assert!(rooms.join("r", "a", 9).is_ok());
    rooms.join("s", "a", 9).unwrap();
    assert_eq!(rooms.join("t", "a", 9), Err(Refused::TooManyRooms));
    rooms.leave("s", "a");
    assert!(rooms.join("t", "a", 9).is_ok());
}

#[test]
fn strangers_change_nothing() {
    let mut rooms = joined(1, &["a", "b"]);
    assert_eq!(rooms.heard("r", "x", ms(0)), []);
    assert_eq!(rooms.heard("x", "a", ms(0)), []);
    assert_eq!(rooms.leave("r", "x"), []);
    assert_eq!(rooms.mute("r", "a", "x", true), []);
    assert_eq!(rooms.mute("r", "a", "a", true), []);
    rooms.join("r", "x", 9).unwrap();
    rooms.heard("r", "x", ms(0));
    assert_eq!(hears(&rooms, "x"), [("a".into(), 0), ("b".into(), 0)]);
}

#[test]
fn a_member_never_gets_more_slots_than_it_asked_for() {
    let mut rooms = joined(2, &["a", "b"]);
    rooms.join("r", "c", 1).unwrap();
    rooms.join("r", "d", 0).unwrap();
    rooms.heard("r", "a", ms(0));
    rooms.heard("r", "b", ms(0));
    assert_eq!(hears(&rooms, "a"), [("b".into(), 0), ("c".into(), 0)]);
    assert_eq!(hears(&rooms, "b"), [("a".into(), 0)]);
    assert_eq!(rooms.slots("r", "c").collect::<Vec<_>>(), [(0, "a")]);
    assert_eq!(rooms.speakers("r").collect::<Vec<_>>(), ["a", "b"]);
}
