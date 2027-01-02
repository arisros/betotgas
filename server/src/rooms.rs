use std::collections::HashMap;
use std::time::{Duration, Instant};

use axum::extract::ws::Message;
use serde::Serialize;
use squadline::{Data, Voice};
use tokio::sync::mpsc;

use crate::protocol::{
    Join, Leader, Profile, RejectReason, RelayedState, RoomMessage, RosterEntry, ServerMessage,
    encode_snapshot, is_newer_state,
};
use crate::talks::Seat;
use crate::voice::{VoicePass, ride_lane_of, room_of_ride_lane};

pub const MAX_PLAYERS: usize = 10;
const MAX_ROOMS: usize = 200;
pub const OUTBOX_MESSAGES: usize = 32;
/// Long enough for a slow phone to load another route.
const LEAD_KEPT_FOR: Duration = Duration::from_secs(120);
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Departure {
    /// The rider chose to go.
    Left,
    /// The connection ended, and the rider can come back.
    Lost,
}

/// The first rider of a room, until they leave it or stay away for too long.
#[derive(Default)]
struct Lead {
    connection: u64,
    phone: String,
    gone_since: Option<Instant>,
}

#[derive(Default)]
struct Room {
    /// Chosen by whoever leads.
    route: String,
    lead: Lead,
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
            self.rooms.retain(|_, room| !room.is_empty());
            if self.rooms.len() >= MAX_ROOMS {
                return Err(RejectReason::Full);
            }
        }
        let connection = self.riders_so_far + 1;
        let room = self.rooms.entry(code.to_owned()).or_insert_with(|| Room {
            route: route.clone(),
            lead: Lead {
                connection,
                ..Lead::default()
            },
            ..Room::default()
        });
        if let Some(lost) = room.take_lost_connection(&phone) {
            if lost.connection == room.lead.connection {
                room.lead.gone_since = Some(Instant::now());
            }
            hang_up(self.voice.as_ref(), code, lost.voice);
            // The others start afresh with this rider, since a reloaded page counts its states from zero.
            room.broadcast_roster();
        }
        let id = room
            .players
            .iter()
            .position(Option::is_none)
            .ok_or(RejectReason::Full)?;
        if room.lead.gone_since.is_some() && !phone.is_empty() && room.lead.phone == phone {
            // Alone they can have chosen another route in the menu before they came back.
            if room.is_empty() {
                room.route = route;
            }
            room.lead.connection = connection;
            room.lead.gone_since = None;
        }
        self.riders_so_far = connection;
        let voice =
            (self.voice.as_ref()).and_then(|_| VoicePass::new(id as u8, self.riders_so_far));
        let welcome = ServerMessage::Welcome {
            id: id as u8,
            route: &room.route,
            voice: voice.as_ref().map(|pass| pass.token.as_str()),
        }
        .to_json();
        let _ = outbox.try_send(Message::text(welcome));
        if room.lead.connection == connection {
            room.lead.phone.clone_from(&phone);
        }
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

    pub fn leave(&mut self, code: &str, place: Place, departure: Departure) {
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
        if room.lead.connection == place.connection {
            // Without the id of a phone nobody can be told to be the leader who comes back.
            if departure == Departure::Lost && !room.lead.phone.is_empty() {
                room.lead.gone_since = Some(Instant::now());
            } else {
                room.pass_lead_on();
            }
        }
        if room.is_empty() && room.lead.gone_since.is_none() {
            self.rooms.remove(code);
        } else {
            room.broadcast_roster();
        }
    }

    /// Whoever stands in for a leader that stayed away too long now leads. An empty room ends instead.
    pub fn settle_leads(&mut self, now: Instant) {
        self.rooms.retain(|_, room| {
            let is_given_up = (room.lead.gone_since)
                .is_some_and(|since| now.saturating_duration_since(since) >= LEAD_KEPT_FOR);
            if !is_given_up {
                return true;
            }
            room.pass_lead_on();
            room.broadcast_roster();
            !room.is_empty()
        });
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

    pub fn change_profile(&mut self, code: &str, place: Place, profile: Profile) {
        if let Some(room) = self.rooms.get_mut(code)
            && room.holds(place)
            && let Some(player) = &mut room.players[usize::from(place.id)]
            && player.profile != profile
        {
            player.profile = profile;
            room.broadcast_roster();
        }
    }

    /// Only whoever leads now decides, as they do about the start.
    pub fn change_route(&mut self, code: &str, place: Place, route: String) {
        let Some(room) = self.rooms.get_mut(code).filter(|room| room.holds(place)) else {
            return;
        };
        let is_leading = (room.leader()).is_some_and(|leader| leader.id == place.id);
        if !is_leading || room.route == route {
            return;
        }
        room.route = route;
        for player in room.players.iter_mut().flatten() {
            player.state = None;
        }
        room.broadcast_roster();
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
        let riders_in = |room: &Room| room.players.iter().flatten().count();
        let occupied = self.rooms.values().filter(|room| !room.is_empty());
        (occupied.count(), self.rooms.values().map(riders_in).sum())
    }

    /// The fullest room comes first.
    pub fn overview(&self) -> Vec<RoomOverview> {
        let mut rooms: Vec<_> = self
            .rooms
            .iter()
            .filter(|(_, room)| !room.is_empty())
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

    fn is_empty(&self) -> bool {
        self.players.iter().all(Option::is_none)
    }

    /// Whoever is here the longest stands in while the leader is away.
    fn leader(&self) -> Option<Leader> {
        let leads = |connection| connection == self.lead.connection;
        let seats = self.players.iter().enumerate();
        let (id, connection) = seats
            .filter_map(|(id, player)| Some((id, player.as_ref()?.connection)))
            .min_by_key(|&(_, connection)| (!leads(connection), connection))?;
        Some(Leader {
            id: id as u8,
            is_stand_in: !leads(connection),
        })
    }

    fn pass_lead_on(&mut self) {
        let riders = self.players.iter().flatten();
        let next = riders.min_by_key(|player| player.connection);
        self.lead = next.map_or_else(Lead::default, |player| Lead {
            connection: player.connection,
            phone: player.phone.clone(),
            gone_since: None,
        });
    }

    /// A phone that connects again is here twice until the server notices that its old connection is dead.
    fn take_lost_connection(&mut self, phone: &str) -> Option<Player> {
        let is_same = |player: &mut Player| !phone.is_empty() && player.phone == phone;
        self.players
            .iter_mut()
            .find_map(|player| player.take_if(is_same))
    }

    fn broadcast_roster(&self) {
        let Some(leader) = self.leader() else {
            return;
        };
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
            leader,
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
                skin_color: String::new(),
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
    fn only_the_leader_changes_the_route_and_old_places_are_forgotten() {
        let mut rooms = Rooms::default();
        let (outbox, mut inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let [first, second] =
            ["A", "B"].map(|name| rooms.join("ABC234", rider(name), outbox.clone()).unwrap());
        rooms.update_state("ABC234", second, [7; 19]);
        while inbox.try_recv().is_ok() {}

        rooms.change_route("ABC234", second, "puncak".into());
        assert!(inbox.try_recv().is_err());

        rooms.change_route("ABC234", first, "puncak".into());
        let roster = inbox.try_recv().unwrap().into_text().unwrap();
        assert!(roster.contains(r#""type":"roster","route":"puncak""#));
        while inbox.try_recv().is_ok() {}
        rooms.broadcast_snapshots(5);
        assert!(inbox.try_recv().is_err());

        rooms.leave("ABC234", first, Departure::Left);
        rooms.change_route("ABC234", second, "lawu".into());
        assert_eq!(rooms.overview()[0].route, "lawu");
    }

    fn on_phone(name: &str, phone: &str) -> Join {
        Join {
            phone: phone.into(),
            ..rider(name)
        }
    }

    fn leader_of(rooms: &Rooms) -> (u8, bool) {
        let leader = rooms.rooms["ABC234"].leader().unwrap();
        (leader.id, leader.is_stand_in)
    }

    #[test]
    fn a_leader_who_comes_back_leads_again() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let join = |rooms: &mut Rooms, name, phone| {
            rooms.join("ABC234", on_phone(name, phone), outbox.clone())
        };
        let aris = join(&mut rooms, "Aris", "a1").unwrap();
        let budi = join(&mut rooms, "Budi", "b2").unwrap();
        assert_eq!(leader_of(&rooms), (0, false));

        rooms.leave("ABC234", aris, Departure::Lost);
        assert_eq!(leader_of(&rooms), (1, true));
        join(&mut rooms, "Sekar", "c3").unwrap();
        assert_eq!(leader_of(&rooms), (1, true));
        rooms.leave("ABC234", budi, Departure::Left);
        assert_eq!(leader_of(&rooms), (0, true));
        join(&mut rooms, "Aris", "a1").unwrap();
        assert_eq!(leader_of(&rooms), (1, false));

        join(&mut rooms, "Aris", "a1").unwrap();
        assert_eq!(leader_of(&rooms), (1, false));
    }

    #[test]
    fn a_leader_who_leaves_or_stays_away_is_replaced_for_good() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let [aris, budi, _] = [("Aris", "a1"), ("Budi", "b2"), ("Sekar", "c3")]
            .map(|(name, id)| (rooms.join("ABC234", on_phone(name, id), outbox.clone())).unwrap());
        rooms.leave("ABC234", aris, Departure::Left);
        assert_eq!(leader_of(&rooms), (1, false));

        rooms.leave("ABC234", budi, Departure::Lost);
        rooms.settle_leads(Instant::now());
        assert_eq!(leader_of(&rooms), (2, true));
        rooms.settle_leads(Instant::now() + LEAD_KEPT_FOR);
        assert_eq!(leader_of(&rooms), (2, false));
        (rooms.join("ABC234", on_phone("Budi", "b2"), outbox)).unwrap();
        assert_eq!(leader_of(&rooms), (2, false));
    }

    #[test]
    fn a_room_waits_while_every_phone_loads_the_new_route() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let riders = [("Aris", "a1"), ("Budi", "b2")];
        let places = riders.map(|(name, phone)| {
            (rooms.join("ABC234", on_phone(name, phone), outbox.clone())).unwrap()
        });
        rooms.change_route("ABC234", places[0], "puncak".into());
        for place in places {
            rooms.leave("ABC234", place, Departure::Lost);
        }
        assert_eq!(rooms.counts(), (0, 0));
        assert!(rooms.overview().is_empty());

        (rooms.join("ABC234", on_phone("Budi", "b2"), outbox.clone())).unwrap();
        assert_eq!(rooms.overview()[0].route, "puncak");
        assert_eq!(leader_of(&rooms), (0, true));
        (rooms.join("ABC234", on_phone("Aris", "a1"), outbox)).unwrap();
        assert_eq!(leader_of(&rooms), (1, false));
    }

    #[test]
    fn a_room_that_nobody_comes_back_to_ends() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let place = (rooms.join("ABC234", on_phone("Aris", "a1"), outbox)).unwrap();
        rooms.leave("ABC234", place, Departure::Lost);
        assert!(rooms.rooms.contains_key("ABC234"));
        rooms.settle_leads(Instant::now() + LEAD_KEPT_FOR);
        assert!(rooms.rooms.is_empty());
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
        rooms.leave("ABC234", freed, Departure::Lost);
        let place = rooms.join("ABC234", rider("C"), outbox.clone()).unwrap();
        assert_eq!(place.id, 4);
        rooms.leave("ABC234", freed, Departure::Lost);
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
        rooms.leave("ABC234", lost, Departure::Lost);
        assert_eq!(names(&rooms), ["Aldi", "Budi"]);
        rooms.leave("ABC234", again, Departure::Lost);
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
            rooms.leave("ABC234", place, Departure::Lost);
            assert!(!rooms.is_first_voice_failure(&seat));
        }
    }

    #[test]
    fn an_empty_room_disappears() {
        let mut rooms = Rooms::default();
        let (outbox, _inbox) = mpsc::channel(OUTBOX_MESSAGES);
        let place = rooms.join("ABC234", rider("A"), outbox).unwrap();
        assert_eq!(rooms.counts(), (1, 1));
        rooms.leave("ABC234", place, Departure::Left);
        assert!(rooms.rooms.is_empty());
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
