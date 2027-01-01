use std::collections::HashMap;

use axum::extract::ws::Message;
use serde::Serialize;
use squadline::Voice;
use tokio::sync::mpsc;

use crate::protocol::{
    Join, Profile, RejectReason, RelayedState, RoomMessage, RosterEntry, ServerMessage,
    encode_snapshot,
};
use crate::talks::Seat;
use crate::voice::VoicePass;

pub const MAX_PLAYERS: usize = 10;
const MAX_ROOMS: usize = 200;
pub const OUTBOX_MESSAGES: usize = 32;

struct Player {
    profile: Profile,
    outbox: mpsc::Sender<Message>,
    state: Option<RelayedState>,
    voice: Option<VoicePass>,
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
        Join { route, profile }: Join,
        outbox: mpsc::Sender<Message>,
    ) -> Result<u8, RejectReason> {
        if !self.rooms.contains_key(code) && self.rooms.len() >= MAX_ROOMS {
            return Err(RejectReason::Full);
        }
        let room = self.rooms.entry(code.to_owned()).or_insert_with(|| Room {
            route,
            ..Room::default()
        });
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
        room.players[id] = Some(Player {
            profile,
            outbox,
            state: None,
            voice,
        });
        room.has_new_state = true;
        room.broadcast_roster();
        Ok(id as u8)
    }

    pub fn leave(&mut self, code: &str, id: u8) {
        let Some(room) = self.rooms.get_mut(code) else {
            return;
        };
        let rider = room.players[id as usize].take();
        if let (Some(voice), Some(pass)) = (&self.voice, rider.and_then(|rider| rider.voice)) {
            voice.leave(code, &pass.member);
        }
        if room.players.iter().all(Option::is_none) {
            self.rooms.remove(code);
        } else {
            room.broadcast_roster();
        }
    }

    pub fn update_state(&mut self, code: &str, id: u8, state: RelayedState) {
        if let Some(room) = self.rooms.get_mut(code)
            && let Some(player) = &mut room.players[id as usize]
        {
            player.state = Some(state);
            room.has_new_state = true;
        }
    }

    pub fn change_profile(&mut self, code: &str, id: u8, profile: Profile) {
        if let Some(room) = self.rooms.get_mut(code)
            && let Some(player) = &mut room.players[id as usize]
            && player.profile != profile
        {
            player.profile = profile;
            room.broadcast_roster();
        }
    }

    /// Only the rider in the first seat decides, as they do about the start.
    pub fn change_route(&mut self, code: &str, id: u8, route: String) {
        let Some(room) = self.rooms.get_mut(code) else {
            return;
        };
        let leader = room.players.iter().position(Option::is_some);
        if leader != Some(id as usize) || room.route == route {
            return;
        }
        room.route = route;
        for player in room.players.iter_mut().flatten() {
            player.state = None;
        }
        room.broadcast_roster();
    }

    pub fn relay_message(&self, code: &str, from: u8, message: &RoomMessage) {
        let Some(room) = self.rooms.get(code) else {
            return;
        };
        let RoomMessage { name, data } = message;
        let relayed = Message::text(ServerMessage::Message { from, name, data }.to_json());
        for (id, player) in room.players.iter().enumerate() {
            if let Some(player) = player
                && id != from as usize
            {
                let _ = player.outbox.try_send(relayed.clone());
            }
        }
    }

    pub fn broadcast_snapshots(&mut self, server_milliseconds: u32) {
        for room in self.rooms.values_mut().filter(|room| room.has_new_state) {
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
            let snapshot = Message::binary(encode_snapshot(server_milliseconds, &states));
            for player in room.players.iter().flatten() {
                // A phone that cannot keep up skips snapshots, since the next one replaces it.
                let _ = player.outbox.try_send(snapshot.clone());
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

impl Room {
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
        let roster = ServerMessage::Roster {
            route: &self.route,
            players: &players,
        };
        let roster = Message::text(roster.to_json());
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
    fn only_the_first_seat_changes_the_route_and_old_places_are_forgotten() {
        let mut rooms = Rooms::default();
        let (outbox, mut inbox) = mpsc::channel(OUTBOX_MESSAGES);
        for name in ["A", "B"] {
            rooms.join("ABC234", rider(name), outbox.clone()).unwrap();
        }
        rooms.update_state("ABC234", 1, [7; 19]);
        while inbox.try_recv().is_ok() {}

        rooms.change_route("ABC234", 1, "puncak".into());
        assert!(inbox.try_recv().is_err());

        rooms.change_route("ABC234", 0, "puncak".into());
        let roster = inbox.try_recv().unwrap().into_text().unwrap();
        assert!(roster.contains(r#""type":"roster","route":"puncak""#));
        while inbox.try_recv().is_ok() {}
        rooms.broadcast_snapshots(5);
        assert!(inbox.try_recv().is_err());

        rooms.leave("ABC234", 0);
        rooms.change_route("ABC234", 1, "lawu".into());
        assert_eq!(rooms.overview()[0].route, "lawu");
    }

    #[test]
    fn a_room_takes_ten_players_and_reuses_a_free_place() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        for expected_id in 0..10 {
            assert_eq!(
                rooms.join("ABC234", rider("A"), outbox.clone()),
                Ok(expected_id)
            );
        }
        assert_eq!(
            rooms.join("ABC234", rider("B"), outbox.clone()),
            Err(RejectReason::Full)
        );
        rooms.leave("ABC234", 4);
        assert_eq!(rooms.join("ABC234", rider("C"), outbox), Ok(4));
    }

    #[tokio::test]
    async fn a_voice_that_keeps_failing_is_news_once_for_each_visit_to_the_room() {
        let voice = crate::open_voice("127.0.0.1:0".parse().ok(), None).await;
        let mut rooms = Rooms::with_voice(voice.unwrap());
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        for _ in 0..2 {
            let id = rooms.join("ABC234", rider("A"), outbox.clone()).unwrap();
            let pass = rooms.rooms["ABC234"].players[usize::from(id)]
                .as_ref()
                .and_then(|player| player.voice.as_ref());
            let seat = ("ABC234".to_owned(), pass.unwrap().member.clone());
            assert!(rooms.is_first_voice_failure(&seat));
            assert!(!rooms.is_first_voice_failure(&seat));
            rooms.leave("ABC234", id);
            assert!(!rooms.is_first_voice_failure(&seat));
        }
    }

    #[test]
    fn an_empty_room_disappears() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let id = rooms.join("ABC234", rider("A"), outbox).unwrap();
        assert_eq!(rooms.counts(), (1, 1));
        rooms.leave("ABC234", id);
        assert_eq!(rooms.counts(), (0, 0));
    }

    #[test]
    fn snapshots_are_sent_only_after_a_change() {
        let mut rooms = Rooms::default();
        let (outbox, mut inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let id = rooms.join("ABC234", rider("A"), outbox).unwrap();
        while inbox.try_recv().is_ok() {}
        rooms.update_state("ABC234", id, [7; 19]);
        rooms.broadcast_snapshots(5);
        rooms.broadcast_snapshots(6);
        assert_eq!(
            inbox.try_recv().unwrap(),
            Message::binary(encode_snapshot(5, &[(id, [7; 19])]))
        );
        assert!(inbox.try_recv().is_err());
    }
}
