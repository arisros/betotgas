//! The rules of a voice room: who is in it, who speaks, and which listener hears whom in which slot.
//!
//! There are no sockets and no clock here. The caller passes the time since any fixed moment.

#![warn(missing_docs)]

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt;
use std::time::Duration;

/// How much one server allows.
#[derive(Clone, Debug)]
pub struct Limits {
    /// Rooms at the same time.
    pub rooms: usize,
    /// Members in one room.
    pub members: usize,
    /// Voices that one member can hear at the same time.
    pub slots: usize,
    /// How long a speaker may be silent before the slot is given away.
    pub silence: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            rooms: 1000,
            members: 20,
            slots: 4,
            silence: Duration::from_millis(600),
        }
    }
}

/// What a slot carries. Ignore the kinds you do not know.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Kind {
    /// A voice.
    Audio,
}

/// Something that changed in a room.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Change {
    /// A member started or stopped speaking.
    Speaking {
        /// Who.
        member: String,
        /// Started or stopped.
        is_speaking: bool,
    },
    /// A listener's slot was given to a speaker, or became free.
    Slot {
        /// Whose slot it is.
        listener: String,
        /// What it carries.
        kind: Kind,
        /// Counted from 0.
        slot: usize,
        /// Who is heard in it now.
        speaker: Option<String>,
    },
}

/// A [`Change`] and the room it happened in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Event {
    /// The room.
    pub room: String,
    /// What changed.
    pub change: Change,
}

/// Why somebody cannot join.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Refused {
    /// The room has as many members as [`Limits::members`].
    RoomFull,
    /// The server has as many rooms as [`Limits::rooms`].
    TooManyRooms,
}

impl fmt::Display for Refused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::RoomFull => "the room is full",
            Self::TooManyRooms => "the server has no space for another room",
        })
    }
}

impl std::error::Error for Refused {}

/// Every room of one server.
#[derive(Debug)]
pub struct Rooms {
    limits: Limits,
    rooms: HashMap<String, Room>,
}

impl Rooms {
    /// Starts without rooms.
    #[must_use]
    pub fn new(limits: Limits) -> Self {
        Self {
            limits,
            rooms: HashMap::new(),
        }
    }

    /// How many rooms have members.
    #[must_use]
    pub fn len(&self) -> usize {
        self.rooms.len()
    }

    /// Whether nobody is here.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.rooms.is_empty()
    }

    /// Who is in a room, in the order of their names.
    pub fn members(&self, room: &str) -> impl Iterator<Item = &str> {
        self.rooms
            .get(room)
            .into_iter()
            .flat_map(|room| room.members.keys().map(String::as_str))
    }

    /// Adds a member who has this many slots, up to [`Limits::slots`].
    ///
    /// Joining again starts a new connection with empty slots and keeps the mutes.
    ///
    /// # Errors
    /// When the room or the server is full.
    pub fn join(&mut self, room: &str, member: &str, slots: usize) -> Result<Vec<Event>, Refused> {
        if let Some(known) = self.rooms.get(room) {
            if !known.members.contains_key(member) && known.members.len() >= self.limits.members {
                return Err(Refused::RoomFull);
            }
        } else if self.rooms.len() >= self.limits.rooms {
            return Err(Refused::TooManyRooms);
        }
        let slots = slots.min(self.limits.slots);
        let joined = self.rooms.entry(room.to_owned()).or_default();
        let mut changes = Vec::new();
        joined.silence(member, &mut changes);
        joined.members.entry(member.to_owned()).or_default().slots = vec![None; slots];
        joined.fill(&mut changes);
        Ok(events(room, changes))
    }

    /// Removes a member. The last one takes the room along.
    pub fn leave(&mut self, room: &str, member: &str) -> Vec<Event> {
        self.change(room, |left, changes| {
            left.silence(member, changes);
            if left.members.remove(member).is_some() {
                left.members.values_mut().for_each(|other| {
                    other.muted.remove(member);
                });
            }
        })
    }

    /// Tells that a member's voice arrived. Call it for every packet that holds a voice.
    pub fn heard(&mut self, room: &str, member: &str, now: Duration) -> Vec<Event> {
        self.change(room, |heard, changes| {
            let Some(speaker) = heard.members.get_mut(member) else {
                return;
            };
            if let Some(speech) = &mut speaker.speech {
                speech.heard = speech.heard.max(now);
                return;
            }
            speaker.speech = Some(Speech {
                turn: heard.turns,
                heard: now,
            });
            heard.turns += 1;
            changes.push(Change::Speaking {
                member: member.to_owned(),
                is_speaking: true,
            });
        })
    }

    /// Mutes or unmutes a speaker for one listener only.
    pub fn mute(
        &mut self,
        room: &str,
        listener: &str,
        speaker: &str,
        is_muted: bool,
    ) -> Vec<Event> {
        self.change(room, |muting, changes| {
            if listener == speaker || !muting.members.contains_key(speaker) {
                return;
            }
            let Some(member) = muting.members.get_mut(listener) else {
                return;
            };
            if is_muted {
                member.muted.insert(speaker.to_owned());
                member.free(listener, speaker, changes);
            } else {
                member.muted.remove(speaker);
            }
        })
    }

    /// Frees the slots of speakers who went silent. Call it a few times a second.
    pub fn tick(&mut self, now: Duration) -> Vec<Event> {
        let silence = self.limits.silence;
        let mut all = Vec::new();
        for (name, room) in &mut self.rooms {
            let is_over = |member: &Member| {
                member
                    .speech
                    .as_ref()
                    .is_some_and(|speech| now.saturating_sub(speech.heard) >= silence)
            };
            let silent: Vec<_> = room
                .members
                .iter()
                .filter(|(_, member)| is_over(member))
                .map(|(id, _)| id.clone())
                .collect();
            if silent.is_empty() {
                continue;
            }
            let mut changes = Vec::new();
            silent
                .iter()
                .for_each(|member| room.silence(member, &mut changes));
            room.fill(&mut changes);
            all.extend(events(name, changes));
        }
        all
    }

    /// Who hears this speaker now, and in which slot.
    pub fn listeners(&self, room: &str, speaker: &str) -> impl Iterator<Item = (&str, usize)> {
        let members = self
            .rooms
            .get(room)
            .into_iter()
            .flat_map(|room| &room.members);
        members.filter_map(move |(listener, member)| {
            Some((listener.as_str(), member.slot_of(speaker)?))
        })
    }

    /// Whom a member hears now, and in which slot.
    pub fn slots(&self, room: &str, listener: &str) -> impl Iterator<Item = (usize, &str)> {
        let member = self
            .rooms
            .get(room)
            .and_then(|room| room.members.get(listener));
        let slots = member
            .into_iter()
            .flat_map(|member| member.slots.iter().enumerate());
        slots.filter_map(|(slot, speaker)| Some((slot, speaker.as_deref()?)))
    }

    /// Who speaks in a room now.
    pub fn speakers(&self, room: &str) -> impl Iterator<Item = &str> {
        let members = self
            .rooms
            .get(room)
            .into_iter()
            .flat_map(|room| &room.members);
        members
            .filter(|(_, member)| member.speech.is_some())
            .map(|(name, _)| name.as_str())
    }

    fn change(&mut self, name: &str, act: impl FnOnce(&mut Room, &mut Vec<Change>)) -> Vec<Event> {
        let Some(room) = self.rooms.get_mut(name) else {
            return Vec::new();
        };
        let mut changes = Vec::new();
        act(room, &mut changes);
        room.fill(&mut changes);
        if room.members.is_empty() {
            self.rooms.remove(name);
        }
        events(name, changes)
    }
}

#[derive(Debug, Default)]
struct Room {
    members: BTreeMap<String, Member>,
    turns: u64,
}

#[derive(Debug, Default)]
struct Member {
    slots: Vec<Option<String>>,
    muted: BTreeSet<String>,
    speech: Option<Speech>,
}

#[derive(Debug)]
struct Speech {
    turn: u64,
    heard: Duration,
}

impl Room {
    fn silence(&mut self, speaker: &str, changes: &mut Vec<Change>) {
        if self
            .members
            .get_mut(speaker)
            .and_then(|member| member.speech.take())
            .is_none()
        {
            return;
        }
        changes.push(Change::Speaking {
            member: speaker.to_owned(),
            is_speaking: false,
        });
        for (listener, member) in &mut self.members {
            member.free(listener, speaker, changes);
        }
    }

    /// Gives the free slots to whoever has waited longest.
    fn fill(&mut self, changes: &mut Vec<Change>) {
        let mut speakers: Vec<_> = self
            .members
            .iter()
            .filter_map(|(id, member)| Some((member.speech.as_ref()?.turn, id.clone())))
            .collect();
        speakers.sort_unstable();
        for (listener, member) in &mut self.members {
            for (_, speaker) in &speakers {
                if speaker == listener
                    || member.muted.contains(speaker)
                    || member.slot_of(speaker).is_some()
                {
                    continue;
                }
                let Some(slot) = member.slots.iter().position(Option::is_none) else {
                    break;
                };
                member.slots[slot] = Some(speaker.clone());
                changes.push(Change::Slot {
                    listener: listener.clone(),
                    kind: Kind::Audio,
                    slot,
                    speaker: Some(speaker.clone()),
                });
            }
        }
    }
}

impl Member {
    fn slot_of(&self, speaker: &str) -> Option<usize> {
        self.slots
            .iter()
            .position(|slot| slot.as_deref() == Some(speaker))
    }

    fn free(&mut self, listener: &str, speaker: &str, changes: &mut Vec<Change>) {
        if let Some(slot) = self.slot_of(speaker) {
            self.slots[slot] = None;
            changes.push(Change::Slot {
                listener: listener.to_owned(),
                kind: Kind::Audio,
                slot,
                speaker: None,
            });
        }
    }
}

fn events(room: &str, changes: Vec<Change>) -> Vec<Event> {
    changes
        .into_iter()
        .map(|change| Event {
            room: room.to_owned(),
            change,
        })
        .collect()
}
