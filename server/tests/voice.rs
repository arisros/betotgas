use std::{
    path::Path,
    time::{Duration, Instant},
};

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use betotgas_server::{
    Monitor, ProgressApi, SharedRooms, app, carry_rides, monitor_page, open_voice, send_snapshots,
    watch_voice,
};
use futures_util::{SinkExt, StreamExt};
use squadline::Voice;
use tokio::{
    net::{TcpListener, TcpStream, UdpSocket},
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
    page: axum::Router,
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
    let monitor = Monitor::default();
    if let Some(voice) = &voice {
        tokio::spawn(carry_rides(voice.clone(), rooms.clone()));
        tokio::spawn(watch_voice(voice.clone(), monitor.clone(), rooms.clone()));
    }
    tokio::spawn(send_snapshots(rooms.clone()));
    let page = monitor_page(monitor.clone(), rooms.clone());
    let service = app(Path::new("missing"), rooms, ProgressApi::default(), monitor);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("ws://{}/ws/ABC234", listener.local_addr().unwrap());
    let served = service.clone();
    tokio::spawn(async move { axum::serve(listener, served).await.unwrap() });
    Game {
        voice,
        service,
        page,
        address,
    }
}

/// What the monitor shows right now.
async fn watch(game: &Game) -> serde_json::Value {
    let request = Request::get("/live").body(Body::empty()).unwrap();
    let response = game.page.clone().oneshot(request).await.unwrap();
    let first = response.into_body().into_data_stream().next().await;
    let text = String::from_utf8(first.unwrap().unwrap().to_vec()).unwrap();
    serde_json::from_str(text.trim().strip_prefix("data: ").unwrap()).unwrap()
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
    ask_at("/api/voice", game, token, offer).await
}

async fn ask_at(path: &str, game: &Game, token: &str, offer: String) -> (StatusCode, String) {
    let request = Request::post(path)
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

/// What a browser makes without any sound.
fn offer_data() -> String {
    let mut rtc = str0m::Rtc::builder().build(std::time::Instant::now());
    let mut change = rtc.sdp_api();
    change.add_channel("squadline-data".into());
    change.apply().unwrap().0.to_sdp_string()
}

#[tokio::test]
async fn a_ride_lane_needs_no_sound() {
    let game = start(true).await;
    let (_socket, welcome) = enter(&game).await;
    let token = welcome["voice"].as_str().unwrap();
    let (status, answer) = ask_at("/api/ride", &game, token, offer_data()).await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert!(answer.contains("m=application"));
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
async fn the_monitor_shows_a_call_and_remembers_how_it_went() {
    let game = start(true).await;
    assert_eq!(watch(&game).await["voice"]["talks"], serde_json::json!([]));
    let (mut room, welcome) = enter(&game).await;
    let wire = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let here = wire.local_addr().unwrap();
    let there = game.voice.as_ref().unwrap().address();
    let protocol = str0m::net::Protocol::Udp;
    let (mut phone, offer) = rider::Rider::new(protocol, here, 4, Instant::now());
    let (_, answer) = ask(&game, welcome["voice"].as_str().unwrap(), offer).await;
    phone.accept(&answer, there);
    let seen = watch(&game).await;
    assert_eq!(seen["voice"]["talks"][0]["rider"], "A");
    assert!(seen["voice"]["talks"][0]["seconds"].is_null());

    let end = Instant::now() + Duration::from_secs(1);
    let mut bytes = [0; 2000];
    while Instant::now() < end {
        let (packets, wake_at) = phone.poll(Instant::now());
        for packet in packets {
            wire.send_to(&packet, there).await.unwrap();
        }
        phone.speak(1, rider::LOUD, Instant::now());
        let wait = wake_at.min(Instant::now() + Duration::from_millis(40));
        if let Ok(Ok(length)) = tokio::time::timeout_at(wait.into(), wire.recv(&mut bytes)).await {
            phone.receive(&bytes[..length], Instant::now());
        }
    }
    let seen = watch(&game).await;
    let talk = &seen["voice"]["talks"][0];
    assert_eq!(
        (&talk["room"], &talk["is_speaking"]),
        (&"ABC234".into(), &true.into())
    );
    assert!(talk["seconds"].is_u64(), "{talk}");

    room.close(None).await.unwrap();
    members_become(&game, 0).await;
    sleep(Duration::from_millis(50)).await;
    let seen = watch(&game).await;
    assert_eq!(seen["voice"]["talks"], serde_json::json!([]));
    let event = &seen["events"][0];
    assert_eq!(
        (&event["name"], &event["rider"]),
        (&"voice".into(), &"A".into())
    );
    let call: serde_json::Value = serde_json::from_str(event["detail"].as_str().unwrap()).unwrap();
    assert!(call["seconds"].is_u64(), "{call}");
}

fn is_snapshot(message: &Message) -> bool {
    matches!(message, Message::Binary(_))
}

fn ride_state(sequence: u16) -> Vec<u8> {
    let mut state = vec![0; 20];
    state[0] = 1;
    state[2..4].copy_from_slice(&sequence.to_le_bytes());
    state
}

#[tokio::test]
async fn a_phone_gets_snapshots_on_the_way_that_it_uses() {
    let game = start(true).await;
    let (mut room, welcome) = enter(&game).await;
    let wire = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let there = game.voice.as_ref().unwrap().address();
    let protocol = str0m::net::Protocol::Udp;
    let here = wire.local_addr().unwrap();
    let (mut phone, offer) = rider::Rider::new(protocol, here, 0, Instant::now());
    let token = welcome["voice"].as_str().unwrap();
    let (status, answer) = ask_at("/api/ride", &game, token, offer).await;
    assert_eq!(status, StatusCode::OK);
    phone.accept(&answer, there);
    assert_eq!(
        watch(&game).await["voice"]["talks"],
        serde_json::json!([]),
        "a ride lane is not a call"
    );

    let started = Instant::now();
    let mut bytes = [0; 2000];
    let (mut sequence, mut next_state_at) = (0, started);
    while started.elapsed() < Duration::from_millis(1500) {
        if Instant::now() >= next_state_at && phone.has_data_channel() {
            sequence += 1;
            phone.send_data(&ride_state(sequence));
            next_state_at = Instant::now() + Duration::from_millis(100);
        }
        let (packets, wake_at) = phone.poll(Instant::now());
        for packet in packets {
            wire.send_to(&packet, there).await.unwrap();
        }
        let wait = wake_at.min(Instant::now() + Duration::from_millis(20));
        if let Ok(Ok(length)) = tokio::time::timeout_at(wait.into(), wire.recv(&mut bytes)).await {
            phone.receive(&bytes[..length], Instant::now());
        }
    }
    assert!(phone.data.len() > 5, "{} snapshots", phone.data.len());
    assert!(phone.data.iter().all(|snapshot| snapshot[..2] == [2, 1]));
    while let Ok(Some(Ok(message))) = timeout(Duration::from_millis(50), room.next()).await {
        assert!(!is_snapshot(&message), "the socket was not in use");
    }

    sleep(Duration::from_secs(1)).await;
    let state = Message::binary(ride_state(sequence + 1));
    room.send(state).await.unwrap();
    let snapshot = timeout(Duration::from_secs(1), room.next()).await;
    assert!(is_snapshot(&snapshot.unwrap().unwrap().unwrap()));

    room.close(None).await.unwrap();
    members_become(&game, 0).await;
    let (status, _) = ask_at("/api/ride", &game, token, offer_data()).await;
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
