use std::time::Duration;

use axum::{
    Extension,
    extract::ws::{Message, WebSocket, WebSocketUpgrade},
    response::Response,
};
use futures_util::SinkExt;
use serde::Deserialize;
use tokio::time::{Instant, interval_at, timeout, timeout_at};

use crate::{
    caller::CallerDetails,
    history::PageKey,
    monitor::{Monitor, Ride, Visit, unix_seconds},
    protocol::{is_id, is_room_code, is_short_text},
    store::hash,
};

const VISIT_VERSION: u32 = 1;
const KEY_LETTERS: usize = 32;
const MAX_FRAME_BYTES: usize = 1024;
const MAX_MESSAGES_PER_MINUTE: u32 = 60;
const MAX_RIDE_SECONDS: u32 = 86_400;
const MAX_RIDES_PER_PAGE: u32 = 500;
const WELCOME: &str = r#"{"type":"welcome"}"#;
/// A slow phone that is still loading the game cannot say hello until it is done.
const HELLO_TIMEOUT: Duration = Duration::from_secs(30);
const PING_INTERVAL: Duration = Duration::from_secs(5);
const SILENCE_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum VisitMessage {
    Hello {
        version: u32,
        visitor: String,
        page: String,
        resumed: bool,
    },
    Ride {
        number: u32,
        route: String,
        bike: String,
        name: String,
        body: String,
        room: Option<String>,
        /// How long the ride has been going, because the clock of a phone can be wrong.
        seconds: u32,
        #[serde(default)]
        crashes: u32,
        #[serde(default)]
        finished: bool,
        resumed: bool,
    },
    Crash,
    Finish,
    Menu,
    Error {
        message: String,
    },
}

struct Hello {
    visitor: String,
    page: PageKey,
    is_resumed: bool,
}

pub async fn open(
    Extension(monitor): Extension<Monitor>,
    caller: CallerDetails,
    upgrade: WebSocketUpgrade,
) -> Response {
    upgrade
        .max_message_size(MAX_FRAME_BYTES)
        .max_frame_size(MAX_FRAME_BYTES)
        .on_upgrade(move |socket| follow(socket, monitor, caller))
}

async fn follow(mut socket: WebSocket, monitor: Monitor, caller: CallerDetails) {
    let hello = match timeout(HELLO_TIMEOUT, socket.recv()).await {
        Ok(Some(Ok(Message::Text(text)))) => parse_hello(&text),
        _ => None,
    };
    let visit = hello.and_then(|hello| {
        monitor.visit(
            hello.page,
            hash(hello.visitor.as_bytes()),
            caller,
            hello.is_resumed,
        )
    });
    if let Some(visit) = visit
        && socket.send(Message::text(WELCOME)).await.is_ok()
    {
        receive(&mut socket, &visit).await;
    }
    let _ = socket.close().await;
}

/// A phone that loses its signal closes nothing, so the server asks for a sign of life.
async fn receive(socket: &mut WebSocket, visit: &Visit) {
    let started = Instant::now();
    let mut pings = interval_at(started, PING_INTERVAL);
    let mut silent_until = started + SILENCE_TIMEOUT;
    let mut minute_ends = Instant::now() + Duration::from_secs(60);
    let mut messages = 0;
    loop {
        let frame = tokio::select! {
            frame = timeout_at(silent_until, socket.recv()) => frame,
            _ = pings.tick() => {
                let sent_at = started.elapsed().as_millis() as u32;
                let ping = Message::Ping(sent_at.to_be_bytes().to_vec().into());
                if socket.send(ping).await.is_err() {
                    return;
                }
                continue;
            }
        };
        let Ok(Some(Ok(message))) = frame else {
            return;
        };
        let now = Instant::now();
        silent_until = now + SILENCE_TIMEOUT;
        if now >= minute_ends {
            minute_ends = now + Duration::from_secs(60);
            messages = 0;
        }
        messages += 1;
        if messages > MAX_MESSAGES_PER_MINUTE {
            return;
        }
        match message {
            Message::Pong(sent_at) => {
                if let Ok(sent_at) = <[u8; 4]>::try_from(&sent_at[..]) {
                    let now = started.elapsed().as_millis() as u32;
                    visit.measure_latency(now.saturating_sub(u32::from_be_bytes(sent_at)));
                }
            }
            Message::Ping(_) => {}
            Message::Text(text) => {
                if apply(&text, visit).is_none() {
                    return;
                }
            }
            Message::Binary(_) | Message::Close(_) => return,
        }
    }
}

fn parse_hello(text: &str) -> Option<Hello> {
    match serde_json::from_str(text).ok()? {
        VisitMessage::Hello {
            version: VISIT_VERSION,
            visitor,
            page,
            resumed,
        } => {
            parse_key(&visitor)?;
            Some(Hello {
                page: parse_key(&page)?,
                visitor,
                is_resumed: resumed,
            })
        }
        _ => None,
    }
}

fn parse_key(text: &str) -> Option<PageKey> {
    let is_key = text.len() == KEY_LETTERS
        && text
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
    is_key.then(|| u128::from_str_radix(text, 16).ok().map(u128::to_be_bytes))?
}

fn apply(text: &str, visit: &Visit) -> Option<()> {
    match serde_json::from_str(text).ok()? {
        VisitMessage::Hello { .. } => return None,
        VisitMessage::Ride {
            number,
            route,
            bike,
            name,
            body,
            room,
            seconds,
            crashes,
            finished,
            resumed,
        } => {
            let is_valid = is_id(&route)
                && is_id(&bike)
                && is_short_text(&name)
                && (body.is_empty() || is_id(&body))
                && room.as_deref().is_none_or(is_room_code)
                && seconds <= MAX_RIDE_SECONDS;
            if !is_valid {
                return None;
            }
            if number > MAX_RIDES_PER_PAGE {
                return Some(());
            }
            visit.start_ride(
                Ride {
                    number,
                    route,
                    bike,
                    room,
                    started_at: unix_seconds() - i64::from(seconds),
                    crashes,
                    has_finished: finished,
                },
                name,
                body,
                resumed,
            );
        }
        VisitMessage::Error { message } => visit.report_error(&message),
        VisitMessage::Crash => visit.crash(),
        VisitMessage::Finish => visit.finish(),
        VisitMessage::Menu => visit.return_to_menu(),
    }
    Some(())
}
