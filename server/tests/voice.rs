use std::{path::Path, time::Duration};

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use betotgas_server::{Monitor, ProgressApi, SharedRooms, app, open_voice};
use futures_util::{SinkExt, StreamExt};
use squadline::Voice;
use tokio::{
    net::{TcpListener, TcpStream},
    time::{sleep, timeout},
};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};
use tower::ServiceExt;

#[path = "../squadline/tests/support/rider.rs"]
#[allow(dead_code)]
mod rider;

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Game {
    voice: Option<Voice>,
    service: axum::Router,
    address: String,
}

async fn start(has_voice: bool) -> Game {
    let voice = if has_voice {
        open_voice(Some("127.0.0.1:0".parse().unwrap()), None).await
    } else {
        None
    };
    assert_eq!(voice.is_some(), has_voice);
    let rooms = voice
        .clone()
        .map_or_else(SharedRooms::default, SharedRooms::with_voice);
    let service = app(
        Path::new("missing"),
        rooms,
        ProgressApi::default(),
        Monitor::default(),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("ws://{}/ws/ABC234", listener.local_addr().unwrap());
    let served = service.clone();
    tokio::spawn(async move { axum::serve(listener, served).await.unwrap() });
    Game {
        voice,
        service,
        address,
    }
}

/// Joins the room and gives the welcome message.
async fn enter(game: &Game) -> (Socket, serde_json::Value) {
    let (mut socket, _) = connect_async(&game.address).await.unwrap();
    let join = r##"{"type":"join","version":3,"route":"bukit-kopi","name":"A","color":"#d8342b","bike":"matic","outfit":"touring","plate":""}"##;
    socket.send(Message::text(join)).await.unwrap();
    let welcome = timeout(Duration::from_secs(2), socket.next()).await;
    let welcome = welcome.unwrap().unwrap().unwrap().into_text().unwrap();
    (socket, serde_json::from_str(&welcome).unwrap())
}

async fn ask(game: &Game, token: &str, offer: String) -> (StatusCode, String) {
    let request = Request::post("/api/voice")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::from(offer))
        .unwrap();
    let response = game.service.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let body = to_bytes(response.into_body(), 64 * 1024).await.unwrap();
    (status, String::from_utf8(body.to_vec()).unwrap())
}

async fn members_become(game: &Game, wanted: usize) {
    let stats = || game.voice.as_ref().unwrap().stats().members;
    for _ in 0..100 {
        if stats() == wanted {
            return;
        }
        sleep(Duration::from_millis(20)).await;
    }
    panic!("{} members instead of {wanted}", stats());
}

fn offer() -> String {
    let address = "127.0.0.1:9".parse().unwrap();
    let protocol = str0m::net::Protocol::Udp;
    rider::Rider::new(protocol, address, 4, std::time::Instant::now()).1
}

#[tokio::test]
async fn a_rider_joins_the_voice_of_their_room_and_leaves_it_with_the_room() {
    let game = start(true).await;
    let (mut socket, welcome) = enter(&game).await;
    let token = welcome["voice"].as_str().unwrap();
    let (status, answer) = ask(&game, token, offer()).await;
    assert_eq!(status, StatusCode::OK);
    assert!(answer.starts_with("v=0"));
    members_become(&game, 1).await;

    socket.close(None).await.unwrap();
    members_become(&game, 0).await;
    let (status, _) = ask(&game, token, offer()).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn nobody_gets_in_without_a_pass_or_with_nonsense() {
    let game = start(true).await;
    let (_socket, welcome) = enter(&game).await;
    for token in ["", "0", "0-1", "ABC234"] {
        let (status, _) = ask(&game, token, offer()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let token = welcome["voice"].as_str().unwrap();
    let (status, _) = ask(&game, token, "nonsense".into()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    members_become(&game, 0).await;
}

#[tokio::test]
async fn every_connection_gets_its_own_pass() {
    let game = start(true).await;
    let (mut first, welcome) = enter(&game).await;
    first.close(None).await.unwrap();
    while first.next().await.is_some_and(|message| message.is_ok()) {}
    sleep(Duration::from_millis(100)).await;
    let (_second, again) = enter(&game).await;
    assert_eq!(welcome["id"], again["id"]);
    assert_ne!(welcome["voice"], again["voice"]);
}

#[tokio::test]
async fn a_server_without_voice_says_nothing_about_it() {
    let game = start(false).await;
    let (_socket, welcome) = enter(&game).await;
    assert!(welcome.get("voice").is_none());
    let (status, _) = ask(&game, "", offer()).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_port_that_cannot_be_opened_does_not_stop_the_game() {
    let taken = std::net::UdpSocket::bind("127.0.0.1:0").unwrap();
    assert!(
        open_voice(taken.local_addr().ok(), None).await.is_none(),
        "the port is in use"
    );
    assert!(open_voice(None, None).await.is_none());
}
