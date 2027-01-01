use std::collections::HashMap;
use std::time::{Duration, Instant};

use axum::extract::ws::Message;
use serde::Serialize;
use squadline::{Data, Voice};
use tokio::sync::mpsc;

use crate::protocol::{
    Join, Profile, RejectReason, RelayedState, RoomMessage, RosterEntry, ServerMessage,
    encode_snapshot, is_newer_state,
};
use crate::talks::Seat;
use crate::voice::{VoicePass, ride_lane_of, room_of_ride_lane};

pub const MAX_PLAYERS: usize = 10;
const MAX_ROOMS: usize = 200;
pub const OUTBOX_MESSAGES: usize = 32;
/// A phone gets its snapshots on every way that it used this recently.
const WAY_IS_IN_USE: Duration = Duration::from_secs(1);

struct Player {
    connection: u64,
    phone: String,
    profile: Profile,
    outbox: mpsc::Sender<Message>,
    state: Option<RelayedState>,
    voice: Option<VoicePass>,
    socket_used_at: Option<Instant>,
    lane_used_at: Option<Instant>,
}

/// How a ride state came in.
#[derive(Clone, Copy)]
enum Way {
    Socket,
    Lane,
}

impl Player {
    fn take_state(&mut self, state: RelayedState, way: Way) -> bool {
        let used_at = match way {
            Way::Socket => &mut self.socket_used_at,
            Way::Lane => &mut self.lane_used_at,
        };
        *used_at = Some(Instant::now());
        let is_news = self
            .state
            .is_none_or(|latest| is_newer_state(&state, &latest));
        if is_news {
            self.state = Some(state);
        }
        is_news
    }
}

fn is_in_use(used_at: Option<Instant>) -> bool {
    used_at.is_some_and(|used_at| used_at.elapsed() < WAY_IS_IN_USE)
}

/// A player id can change hands, so one connection is told from the next by its number.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place {
    pub id: u8,
    connection: u64,
}

#[derive(Default)]
struct Room {
    /// Chosen by the first rider and kept until the room is empty.
    route: String,
    players: [Option<Player>; MAX_PLAYERS],
    has_new_state: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct RoomOverview {
    pub code: String,
    pub route: String,
    pub riders: Vec<RiderOverview>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct RiderOverview {
    pub name: String,
    pub bike: String,
}

#[derive(Default)]
pub struct Rooms {
    rooms: HashMap<String, Room>,
    voice: Option<Voice>,
    /// Counted for ever, so that nobody gets the voice of the rider who had the player id before.
    riders_so_far: u64,
}

impl Rooms {
    pub fn with_voice(voice: Voice) -> Self {
        Self {
            voice: Some(voice),
            ..Self::default()
        }
    }

    pub const fn voice(&self) -> Option<&Voice> {
        self.voice.as_ref()
    }

    /// The seat that a pass belongs to and the name of its rider, as long as the rider is there.
    pub fn voice_member(&self, token: &str) -> Option<(Seat, String)> {
        self.rooms.iter().find_map(|(code, room)| {
            room.players.iter().flatten().find_map(|player| {
                let pass = player.voice.as_ref().filter(|pass| pass.token == token)?;
                let seat = (code.clone(), pass.member.clone());
                Some((seat, player.profile.name.clone()))
            })
        })
    }

    /// False for a rider who failed before in this room, or who is gone.
    pub fn is_first_voice_failure(&mut self, (code, member): &Seat) -> bool {
        let players = self.rooms.get_mut(code).map(|room| &mut room.players);
        let mut passes = players
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|player| player.voice.as_mut());
        passes
            .find(|pass| pass.member == *member)
            .is_some_and(|pass| !std::mem::replace(&mut pass.has_failed, true))
    }

    pub fn join(
        &mut self,
        code: &str,
        Join {
            route,
            phone,
            profile,
        }: Join,
        outbox: mpsc::Sender<Message>,
    ) -> Result<Place, RejectReason> {
        if !self.rooms.contains_key(code) && self.rooms.len() >= MAX_ROOMS {
            return Err(RejectReason::Full);
        }
        let room = self.rooms.entry(code.to_owned()).or_insert_with(|| Room {
            route,
            ..Room::default()
        });
        if let Some(lost) = room.take_lost_connection(&phone) {
            hang_up(self.voice.as_ref(), code, lost.voice);
            // The others start afresh with this rider, since a reloaded page counts its states from zero.
            room.broadcast_roster();
        }
        let id = room
            .players
            .iter()
            .position(Option::is_none)
            .ok_or(RejectReason::Full)?;
        self.riders_so_far += 1;
        let voice =
            (self.voice.as_ref()).and_then(|_| VoicePass::new(id as u8, self.riders_so_far));
        let welcome = ServerMessage::Welcome {
            id: id as u8,
            route: &room.route,
            voice: voice.as_ref().map(|pass| pass.token.as_str()),
        }
        .to_json();
        let _ = outbox.try_send(Message::text(welcome));
        let connection = self.riders_so_far;
        room.players[id] = Some(Player {
            connection,
            phone,
            profile,
            outbox,
            state: None,
            voice,
            socket_used_at: None,
            lane_used_at: None,
        });
        room.has_new_state = true;
        room.broadcast_roster();
        Ok(Place {
            id: id as u8,
            connection,
        })
    }

    pub fn leave(&mut self, code: &str, place: Place) {
        let Some(room) = self.rooms.get_mut(code) else {
            return;
        };
        if !room.holds(place) {
            return;
        }
        let rider = room.players[usize::from(place.id)].take();
        hang_up(
            self.voice.as_ref(),
            code,
            rider.and_then(|rider| rider.voice),
        );
        if room.players.iter().all(Option::is_none) {
            self.rooms.remove(code);
        } else {
            room.broadcast_roster();
        }
    }

    pub fn update_state(&mut self, code: &str, place: Place, state: RelayedState) {
        if let Some(room) = self.rooms.get_mut(code)
            && room.holds(place)
            && let Some(player) = &mut room.players[usize::from(place.id)]
        {
            room.has_new_state |= player.take_state(state, Way::Socket);
        }
    }

    /// The same as [`Self::update_state`], for a state that came over the ride lane.
    pub fn update_state_from_lane(&mut self, lane: &str, member: &str, state: RelayedState) {
        let Some(room) = room_of_ride_lane(lane).and_then(|code| self.rooms.get_mut(code)) else {
            return;
        };
        let player = room.players.iter_mut().flatten().find(|player| {
            let pass = player.voice.as_ref();
            pass.is_some_and(|pass| pass.member == member)
        });
        if let Some(player) = player {
            room.has_new_state |= player.take_state(state, Way::Lane);
        }
    }

    pub fn relay_message(&self, code: &str, place: Place, message: &RoomMessage) {
        let Some(room) = self.rooms.get(code).filter(|room| room.holds(place)) else {
            return;
        };
        let from = place.id;
        let RoomMessage { name, data } = message;
        let relayed = Message::text(ServerMessage::Message { from, name, data }.to_json());
        for (id, player) in room.players.iter().enumerate() {
            if let Some(player) = player
                && id != usize::from(from)
            {
                let _ = player.outbox.try_send(relayed.clone());
            }
        }
    }

    pub fn broadcast_snapshots(&mut self, server_milliseconds: u32) {
        for (code, room) in &mut self.rooms {
            if !room.has_new_state {
                continue;
            }
            room.has_new_state = false;
            let states: Vec<_> = room
                .players
                .iter()
                .enumerate()
                .filter_map(|(id, player)| Some((id as u8, player.as_ref()?.state?)))
                .collect();
            if states.is_empty() {
                continue;
            }
            let bytes = encode_snapshot(server_milliseconds, &states);
            let snapshot = Message::binary(bytes.clone());
            for player in room.players.iter().flatten() {
                let has_lane = is_in_use(player.lane_used_at);
                if has_lane && let (Some(voice), Some(pass)) = (&self.voice, &player.voice) {
                    voice.send(Data {
                        room: ride_lane_of(code),
                        member: pass.member.clone(),
                        bytes: bytes.clone(),
                    });
                }
                if !has_lane || is_in_use(player.socket_used_at) {
                    // A phone that cannot keep up skips snapshots, since the next one replaces it.
                    let _ = player.outbox.try_send(snapshot.clone());
                }
            }
        }
    }

    pub fn counts(&self) -> (usize, usize) {
        let players = self
            .rooms
            .values()
            .map(|room| room.players.iter().flatten().count())
            .sum();
        (self.rooms.len(), players)
    }

    /// The fullest room comes first.
    pub fn overview(&self) -> Vec<RoomOverview> {
        let mut rooms: Vec<_> = self
            .rooms
            .iter()
            .map(|(code, room)| RoomOverview {
                code: code.clone(),
                route: room.route.clone(),
                riders: room
                    .players
                    .iter()
                    .flatten()
                    .map(|Player { profile, .. }| RiderOverview {
                        name: profile.name.clone(),
                        bike: profile.bike.clone(),
                    })
                    .collect(),
            })
            .collect();
        rooms.sort_by(|a, b| {
            let by_riders = b.riders.len().cmp(&a.riders.len());
            by_riders.then_with(|| a.code.cmp(&b.code))
        });
        rooms
    }
}

fn hang_up(voice: Option<&Voice>, code: &str, pass: Option<VoicePass>) {
    if let (Some(voice), Some(pass)) = (voice, pass) {
        voice.leave(code, &pass.member);
        voice.leave(&ride_lane_of(code), &pass.member);
    }
}

impl Room {
    fn holds(&self, Place { id, connection }: Place) -> bool {
        self.players[usize::from(id)]
            .as_ref()
            .is_some_and(|player| player.connection == connection)
    }

    /// A phone that connects again is here twice until the server notices that its old connection is dead.
    fn take_lost_connection(&mut self, phone: &str) -> Option<Player> {
        let is_same = |player: &mut Player| !phone.is_empty() && player.phone == phone;
        self.players
            .iter_mut()
            .find_map(|player| player.take_if(is_same))
    }

    fn broadcast_roster(&self) {
        let players: Vec<_> = self
            .players
            .iter()
            .enumerate()
            .filter_map(|(id, player)| {
                Some(RosterEntry {
                    id: id as u8,
                    profile: player.as_ref()?.profile.clone(),
                })
            })
            .collect();
        let roster = Message::text(ServerMessage::Roster { players: &players }.to_json());
        for player in self.players.iter().flatten() {
            let _ = player.outbox.try_send(roster.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rider(name: &str) -> Join {
        rider_on("bukit-kopi", name)
    }

    fn rider_on(route: &str, name: &str) -> Join {
        Join {
            route: route.into(),
            phone: String::new(),
            profile: Profile {
                name: name.into(),
                color: "#d8342b".into(),
                bike: "matic".into(),
                outfit: "touring".into(),
                plate: String::new(),
                body: String::new(),
                helmet: String::new(),
                build: String::new(),
                helmet_style: String::new(),
                helmet_color: String::new(),
                visor_color: String::new(),
            },
        }
    }

    #[test]
    fn a_room_keeps_the_route_of_its_first_rider() {
        let mut rooms = Rooms::default();
        let (outbox, mut inbox) = mpsc::channel(OUTBOX_MESSAGES);
        rooms
            .join("ABC234", rider_on("pantai", "A"), outbox.clone())
            .unwrap();
        while inbox.try_recv().is_ok() {}
        rooms
            .join("ABC234", rider_on("gunung", "B"), outbox)
            .unwrap();
        let welcome = inbox.try_recv().unwrap().into_text().unwrap();
        assert!(welcome.contains(r#""route":"pantai""#));
    }

    #[test]
    fn a_room_takes_ten_players_and_reuses_a_free_place() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        for expected_id in 0..10 {
            assert_eq!(
                rooms
                    .join("ABC234", rider("A"), outbox.clone())
                    .map(|place| place.id),
                Ok(expected_id)
            );
        }
        assert_eq!(
            rooms.join("ABC234", rider("B"), outbox.clone()),
            Err(RejectReason::Full)
        );
        let freed = Place {
            id: 4,
            connection: 5,
        };
        rooms.leave("ABC234", freed);
        let place = rooms.join("ABC234", rider("C"), outbox.clone()).unwrap();
        assert_eq!(place.id, 4);
        rooms.leave("ABC234", freed);
        assert_eq!(
            rooms.join("ABC234", rider("D"), outbox),
            Err(RejectReason::Full)
        );
    }

    #[test]
    fn a_state_that_was_overtaken_is_ignored() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let place = rooms.join("ABC234", rider("A"), outbox).unwrap();
        let latest = |rooms: &Rooms| rooms.rooms["ABC234"].players[0].as_ref().unwrap().state;
        let state = |sequence: u16| {
            let mut state = [0; 19];
            state[1..3].copy_from_slice(&sequence.to_le_bytes());
            state
        };
        for (sequence, expected) in [(65_534, 65_534), (65_533, 65_534), (1, 1), (65_535, 1)] {
            rooms.update_state("ABC234", place, state(sequence));
            assert_eq!(latest(&rooms), Some(state(expected)));
        }
    }

    #[test]
    fn a_phone_that_connects_again_takes_the_place_of_its_lost_connection() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let on_phone = |name: &str, phone: &str| Join {
            phone: phone.into(),
            ..rider(name)
        };
        let names = |rooms: &Rooms| {
            let riders = &rooms.overview()[0].riders;
            riders
                .iter()
                .map(|rider| rider.name.clone())
                .collect::<Vec<_>>()
        };
        let lost = rooms
            .join("ABC234", on_phone("Aldi", "a1"), outbox.clone())
            .unwrap();
        rooms
            .join("ABC234", on_phone("Budi", "b2"), outbox.clone())
            .unwrap();
        let again = rooms
            .join("ABC234", on_phone("Aldi", "a1"), outbox.clone())
            .unwrap();
        assert_eq!(names(&rooms), ["Aldi", "Budi"]);
        rooms.leave("ABC234", lost);
        assert_eq!(names(&rooms), ["Aldi", "Budi"]);
        rooms.leave("ABC234", again);
        assert_eq!(names(&rooms), ["Budi"]);
        for _ in 0..2 {
            rooms
                .join("ABC234", rider("Older client"), outbox.clone())
                .unwrap();
        }
        assert_eq!(rooms.counts(), (1, 3));
    }

    #[tokio::test]
    async fn a_voice_that_keeps_failing_is_news_once_for_each_visit_to_the_room() {
        let voice = crate::open_voice("127.0.0.1:0".parse().ok(), None).await;
        let mut rooms = Rooms::with_voice(voice.unwrap());
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        for _ in 0..2 {
            let place = rooms.join("ABC234", rider("A"), outbox.clone()).unwrap();
            let pass = rooms.rooms["ABC234"].players[usize::from(place.id)]
                .as_ref()
                .and_then(|player| player.voice.as_ref());
            let seat = ("ABC234".to_owned(), pass.unwrap().member.clone());
            assert!(rooms.is_first_voice_failure(&seat));
            assert!(!rooms.is_first_voice_failure(&seat));
            rooms.leave("ABC234", place);
            assert!(!rooms.is_first_voice_failure(&seat));
        }
    }

    #[test]
    fn an_empty_room_disappears() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let place = rooms.join("ABC234", rider("A"), outbox).unwrap();
        assert_eq!(rooms.counts(), (1, 1));
        rooms.leave("ABC234", place);
        assert_eq!(rooms.counts(), (0, 0));
    }

    #[test]
    fn snapshots_are_sent_only_after_a_change() {
        let mut rooms = Rooms::default();
        let (outbox, mut inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let place = rooms.join("ABC234", rider("A"), outbox).unwrap();
        while inbox.try_recv().is_ok() {}
        rooms.update_state("ABC234", place, [7; 19]);
        rooms.broadcast_snapshots(5);
        rooms.broadcast_snapshots(6);
        assert_eq!(
            inbox.try_recv().unwrap(),
            Message::binary(encode_snapshot(5, &[(place.id, [7; 19])]))
        );
        assert!(inbox.try_recv().is_err());
    }
}
