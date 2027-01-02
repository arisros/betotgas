use std::net::SocketAddr;

use axum::{
    Extension,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use squadline::{Config, JoinError, Limits, Port, Voice};
use tokio::sync::broadcast::error::RecvError;

use crate::{
    SharedRooms,
    caller::CallerDetails,
    monitor::Monitor,
    protocol::parse_ride_state,
    rooms::MAX_PLAYERS,
    talks::{Seat, Talker},
};

/// An offer has about 6 kB.
pub const MAX_OFFER_BYTES: usize = 32 * 1024;
const RIDE_LANE: &str = "/ride";

/// Ride states have a room of their own on the voice server, so they work without the intercom.
pub fn ride_lane_of(code: &str) -> String {
    format!("{code}{RIDE_LANE}")
}

pub fn room_of_ride_lane(lane: &str) -> Option<&str> {
    lane.strip_suffix(RIDE_LANE)
}

/// What one connection to a room needs to join its voice.
pub struct VoicePass {
    /// Known only to the rider's phone.
    pub token: String,
    /// The name that the others see, which starts with the player id.
    pub member: String,
    /// A phone that cannot connect tries again for as long as it is in the room.
    pub has_failed: bool,
}

impl VoicePass {
    pub fn new(id: u8, number: u64) -> Option<Self> {
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes).ok()?;
        Some(Self {
            token: bytes.iter().map(|byte| format!("{byte:02x}")).collect(),
            member: format!("{id}-{number}"),
            has_failed: false,
        })
    }
}

/// Without an address, or when the port cannot be opened, the game runs without voice.
pub async fn open_voice(listen: Option<SocketAddr>, public: Option<SocketAddr>) -> Option<Voice> {
    let port = Port {
        listen: listen?,
        public,
    };
    let limits = Limits {
        members: MAX_PLAYERS,
        ..Limits::default()
    };
    let config = Config {
        udp: port,
        tcp: Some(port),
        limits,
        ..Config::default()
    };
    match Voice::bind(config).await {
        Ok(voice) => {
            println!("voice on {}", voice.address());
            Some(voice)
        }
        Err(error) => {
            eprintln!("riding on without voice: {error}");
            None
        }
    }
}

/// Takes the offer of a phone and gives back the answer.
pub async fn join(
    State(rooms): State<SharedRooms>,
    Extension(monitor): Extension<Monitor>,
    caller: CallerDetails,
    headers: HeaderMap,
    offer: String,
) -> Response {
    let token = token_in(&headers);
    let (voice, seat, rider) = match find_member(&rooms, token) {
        Ok(found) => found,
        Err(status) => return status.into_response(),
    };
    let is_new = monitor.expect_talker(seat.clone(), Talker { rider, caller });
    let answer = voice.join(&seat.0, &seat.1, &offer).await;
    if answer.is_err() && is_new {
        monitor.forget_talker(&seat);
    }
    reply(&rooms, token, &voice, &seat, answer)
}

/// The same for the ride lane, which carries the ride states instead of a voice.
pub async fn join_ride_lane(
    State(rooms): State<SharedRooms>,
    headers: HeaderMap,
    offer: String,
) -> Response {
    let token = token_in(&headers);
    let (voice, (code, member), _) = match find_member(&rooms, token) {
        Ok(found) => found,
        Err(status) => return status.into_response(),
    };
    let seat = (ride_lane_of(&code), member);
    let answer = voice.join(&seat.0, &seat.1, &offer).await;
    reply(&rooms, token, &voice, &seat, answer)
}

/// Takes ride states from the ride lanes until the voice server stops.
pub async fn carry_rides(voice: Voice, rooms: SharedRooms) {
    let mut states = voice.data();
    loop {
        match states.recv().await {
            Ok(data) => {
                if let Some(state) = parse_ride_state(&data.bytes) {
                    let mut rooms = rooms.lock();
                    rooms.update_state_from_lane(&data.room, &data.member, state);
                }
            }
            Err(RecvError::Lagged(_)) => {}
            Err(RecvError::Closed) => return,
        }
    }
}

fn token_in(headers: &HeaderMap) -> &str {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "))
        .unwrap_or_default()
}

fn find_member(rooms: &SharedRooms, token: &str) -> Result<(Voice, Seat, String), StatusCode> {
    let rooms = rooms.lock();
    let voice = rooms.voice().cloned().ok_or(StatusCode::NOT_FOUND)?;
    let (seat, rider) = rooms.voice_member(token).ok_or(StatusCode::UNAUTHORIZED)?;
    Ok((voice, seat, rider))
}

fn reply(
    rooms: &SharedRooms,
    token: &str,
    voice: &Voice,
    seat: &Seat,
    answer: Result<String, JoinError>,
) -> Response {
    // The rider may have left while the answer was made.
    if rooms.lock().voice_member(token).is_none() {
        voice.leave(&seat.0, &seat.1);
        return StatusCode::UNAUTHORIZED.into_response();
    }
    match answer {
        Ok(answer) => answer.into_response(),
        Err(JoinError::BadOffer(_)) => StatusCode::BAD_REQUEST.into_response(),
        Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}
