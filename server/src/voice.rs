use std::net::SocketAddr;

use axum::{
    Extension,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use squadline::{Config, JoinError, Limits, Port, Voice};

use crate::{
    SharedRooms, caller::CallerDetails, monitor::Monitor, rooms::MAX_PLAYERS, talks::Talker,
};

/// An offer has about 6 kB.
pub const MAX_OFFER_BYTES: usize = 32 * 1024;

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
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "))
        .unwrap_or_default();
    let (voice, member) = {
        let rooms = rooms.lock();
        (rooms.voice().cloned(), rooms.voice_member(token))
    };
    let Some(voice) = voice else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some((seat, rider)) = member else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let is_new = monitor.expect_talker(seat.clone(), Talker { rider, caller });
    let answer = voice.join(&seat.0, &seat.1, &offer).await;
    if answer.is_err() && is_new {
        monitor.forget_talker(&seat);
    }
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
