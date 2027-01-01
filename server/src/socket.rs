use std::time::{Duration, Instant};

use axum::{
    Extension,
    extract::{
        Path, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::StatusCode,
    response::{IntoResponse, Response},
};
use futures_util::{SinkExt, StreamExt, stream::SplitStream};
use tokio::{sync::mpsc, time::timeout};

use crate::{
    SharedRooms,
    caller::CallerDetails,
    monitor::Monitor,
    protocol::{
        RejectReason, RoomRequest, ServerMessage, is_room_code, parse_join, parse_ride_state,
        parse_room_request,
    },
    rooms::OUTBOX_MESSAGES,
};

const MAX_FRAME_BYTES: usize = 1024;
const MAX_FRAMES_PER_SECOND: u32 = 30;
const JOIN_TIMEOUT: Duration = Duration::from_secs(5);
const SILENCE_TIMEOUT: Duration = Duration::from_secs(30);

pub async fn open(
    Path(code): Path<String>,
    State(rooms): State<SharedRooms>,
    Extension(monitor): Extension<Monitor>,
    caller: CallerDetails,
    upgrade: WebSocketUpgrade,
) -> Response {
    if !is_room_code(&code) {
        return StatusCode::NOT_FOUND.into_response();
    }
    upgrade
        .max_message_size(MAX_FRAME_BYTES)
        .max_frame_size(MAX_FRAME_BYTES)
        .on_upgrade(move |socket| serve_player(socket, code, rooms, monitor, caller))
}

async fn serve_player(
    mut socket: WebSocket,
    code: String,
    rooms: SharedRooms,
    monitor: Monitor,
    caller: CallerDetails,
) {
    let (outbox, mut pending) = mpsc::channel(OUTBOX_MESSAGES);
    let joined = match timeout(JOIN_TIMEOUT, socket.recv()).await {
        Ok(Some(Ok(Message::Text(text)))) => {
            parse_join(&text).and_then(|join| rooms.lock().join(&code, join, outbox))
        }
        // A phone that was too busy to answer in time tries again by itself, but only without a rejection.
        Err(_) => return,
        _ => Err(RejectReason::Invalid),
    };
    let id = match joined {
        Ok(id) => id,
        Err(reason) => {
            monitor.report_rejected(reason.name(), &caller);
            let rejection = ServerMessage::Rejected { reason }.to_json();
            let _ = socket.send(Message::text(rejection)).await;
            let _ = socket.close().await;
            return;
        }
    };

    let (mut sink, stream) = socket.split();
    let deliver = async {
        while let Some(message) = pending.recv().await {
            if sink.send(message).await.is_err() {
                break;
            }
        }
    };
    tokio::select! {
        () = deliver => {}
        () = receive_frames(stream, &code, id, &rooms) => {}
    }
    rooms.lock().leave(&code, id);
}

async fn receive_frames(
    mut stream: SplitStream<WebSocket>,
    code: &str,
    id: u8,
    rooms: &SharedRooms,
) {
    let mut window_started = Instant::now();
    let mut frames_in_window = 0;
    while let Ok(Some(Ok(message))) = timeout(SILENCE_TIMEOUT, stream.next()).await {
        if window_started.elapsed() >= Duration::from_secs(1) {
            window_started = Instant::now();
            frames_in_window = 0;
        }
        frames_in_window += 1;
        if frames_in_window > MAX_FRAMES_PER_SECOND {
            return;
        }
        match message {
            Message::Binary(frame) => match parse_ride_state(&frame) {
                Some(state) => rooms.lock().update_state(code, id, state),
                None => return,
            },
            Message::Ping(_) | Message::Pong(_) => {}
            Message::Text(text) => match parse_room_request(&text) {
                Some(RoomRequest::Relay(message)) => {
                    rooms.lock().relay_message(code, id, &message);
                }
                Some(RoomRequest::ChangeProfile(profile)) => {
                    rooms.lock().change_profile(code, id, *profile);
                }
                Some(RoomRequest::ChangeRoute(route)) => {
                    rooms.lock().change_route(code, id, route);
                }
                None => return,
            },
            Message::Close(_) => return,
        }
    }
}
