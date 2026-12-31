use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use proptest::prelude::*;
use squadline_core::{Change, Event, Limits, Rooms};

const NAMES: [&str; 6] = ["a", "b", "c", "d", "e", "f"];
const ROOMS: [&str; 2] = ["r", "s"];
const SLOTS: usize = 2;
const SILENCE: u64 = 600;

#[derive(Clone, Debug)]
enum Step {
    Join(usize, usize, usize),
    Leave(usize, usize),
    Speak(usize, usize),
    Mute(usize, usize, usize, bool),
    Wait(u64),
}

fn step() -> impl Strategy<Value = Step> {
    let (room, name) = (0..ROOMS.len(), 0..NAMES.len());
    prop_oneof![
        3 => (room.clone(), name.clone(), 0..=SLOTS + 1).prop_map(|(r, m, slots)| Step::Join(r, m, slots)),
        1 => (room.clone(), name.clone()).prop_map(|(r, m)| Step::Leave(r, m)),
        6 => (room.clone(), name.clone()).prop_map(|(r, m)| Step::Speak(r, m)),
        1 => (room, name.clone(), name, any::<bool>()).prop_map(|(r, l, s, on)| Step::Mute(r, l, s, on)),
        3 => (0..400u64).prop_map(Step::Wait),
    ]
}

/// What an app knows when it only follows the calls and the events.
#[derive(Default)]
struct Mirror {
    members: BTreeMap<(usize, usize), usize>,
    mutes: BTreeSet<(usize, usize, usize)>,
    heard: BTreeMap<(usize, usize), u64>,
    speaking: BTreeSet<(String, String)>,
    slots: BTreeMap<(String, String, usize), String>,
}

impl Mirror {
    fn follow(&mut self, events: Vec<Event>) {
        for Event { room, change } in events {
            match change {
                Change::Speaking {
                    member,
                    is_speaking: true,
                } => assert!(self.speaking.insert((room, member))),
                Change::Speaking {
                    member,
                    is_speaking: false,
                } => assert!(self.speaking.remove(&(room, member))),
                Change::Slot {
                    listener,
                    slot,
                    speaker: Some(speaker),
                    ..
                } => {
                    assert!(slot < SLOTS);
                    assert_eq!(
                        self.slots.insert((room, listener, slot), speaker),
                        None,
                        "slot was taken"
                    );
                }
                Change::Slot {
                    listener,
                    slot,
                    speaker: None,
                    ..
                } => {
                    assert!(
                        self.slots.remove(&(room, listener, slot)).is_some(),
                        "slot was free"
                    );
                }
                _ => {}
            }
        }
    }

    fn drop_connection(&mut self, room: usize, member: usize) {
        self.heard.remove(&(room, member));
        self.slots.retain(|(r, listener, _), _| {
            (r.as_str(), listener.as_str()) != (ROOMS[room], NAMES[member])
        });
    }

    fn check(&self, rooms: &Rooms, now: u64) {
        let speaking: BTreeSet<_> = self
            .heard
            .iter()
            .filter(|(_, heard)| now - **heard < SILENCE)
            .map(|((room, member), _)| (ROOMS[*room].to_owned(), NAMES[*member].to_owned()))
            .collect();
        assert_eq!(speaking, self.speaking);

        let mut told = BTreeSet::new();
        for ((room, listener, slot), speaker) in &self.slots {
            assert!(told.insert((room.clone(), speaker.clone(), listener.clone(), *slot)));
        }
        let mut forwarded = BTreeSet::new();
        for (index, room) in ROOMS.iter().enumerate() {
            let members: Vec<_> = (0..NAMES.len())
                .filter(|m| self.members.contains_key(&(index, *m)))
                .collect();
            assert_eq!(
                rooms.members(room).collect::<Vec<_>>(),
                members.iter().map(|m| NAMES[*m]).collect::<Vec<_>>()
            );
            for speaker in NAMES {
                for (listener, slot) in rooms.listeners(room, speaker) {
                    forwarded.insert((
                        (*room).to_owned(),
                        speaker.to_owned(),
                        listener.to_owned(),
                        slot,
                    ));
                }
            }
            for &listener in &members {
                let wanted = members.iter().filter(|&&speaker| {
                    speaker != listener
                        && self
                            .speaking
                            .contains(&((*room).to_owned(), NAMES[speaker].to_owned()))
                        && !self.mutes.contains(&(index, listener, speaker))
                });
                let wanted: BTreeSet<_> = wanted.map(|speaker| NAMES[*speaker]).collect();
                let given: Vec<_> = forwarded
                    .iter()
                    .filter(|f| f.0 == *room && f.2 == NAMES[listener])
                    .map(|f| f.1.as_str())
                    .collect();
                assert_eq!(
                    given.len(),
                    wanted.len().min(self.members[&(index, listener)]),
                    "every free slot is used"
                );
                assert_eq!(
                    given.iter().collect::<BTreeSet<_>>().len(),
                    given.len(),
                    "one slot for each voice"
                );
                assert!(given.iter().all(|speaker| wanted.contains(speaker)));
            }
        }
        assert_eq!(told, forwarded, "events tell the same as the rooms");
        assert_eq!(
            rooms.len(),
            self.members
                .keys()
                .map(|(room, _)| room)
                .collect::<BTreeSet<_>>()
                .len()
        );
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(2000))]

    #[test]
    fn any_order_of_events_keeps_the_rules(steps in prop::collection::vec(step(), 1..80)) {
        let mut rooms = Rooms::new(Limits { rooms: 2, members: 6, slots: SLOTS, silence: Duration::from_millis(SILENCE) });
        let mut mirror = Mirror::default();
        let mut now = 0;
        for step in steps {
            let events = match step {
                Step::Join(room, member, slots) => {
                    mirror.members.insert((room, member), slots.min(SLOTS));
                    mirror.drop_connection(room, member);
                    rooms.join(ROOMS[room], NAMES[member], slots).unwrap()
                }
                Step::Leave(room, member) => {
                    mirror.members.remove(&(room, member));
                    mirror.drop_connection(room, member);
                    mirror.mutes.retain(|(r, l, s)| *r != room || (*l != member && *s != member));
                    rooms.leave(ROOMS[room], NAMES[member])
                }
                Step::Speak(room, member) => {
                    if mirror.members.contains_key(&(room, member)) {
                        mirror.heard.insert((room, member), now);
                    }
                    rooms.heard(ROOMS[room], NAMES[member], Duration::from_millis(now))
                }
                Step::Mute(room, listener, speaker, is_muted) => {
                    let both = [listener, speaker].iter().all(|m| mirror.members.contains_key(&(room, *m)));
                    if !is_muted {
                        mirror.mutes.remove(&(room, listener, speaker));
                    } else if both && listener != speaker {
                        mirror.mutes.insert((room, listener, speaker));
                    }
                    rooms.mute(ROOMS[room], NAMES[listener], NAMES[speaker], is_muted)
                }
                Step::Wait(millis) => {
                    now += millis;
                    rooms.tick(Duration::from_millis(now))
                }
            };
            mirror.follow(events);
            mirror.check(&rooms, now);
        }
    }
}
