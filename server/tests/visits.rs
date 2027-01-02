use std::{path::Path, time::Duration};

use betotgas_server::{CallerHeaders, Monitor, ProgressApi, SharedRooms, app, monitor_page};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    time::timeout,
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Server {
    game: String,
    monitor: String,
}

async fn serve(service: axum::Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap().to_string();
    tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
    address
}

async fn start_server(stats: Option<&Path>) -> Server {
    let headers = CallerHeaders {
        address: Some("x-test-ip".parse().unwrap()),
        city: Some("x-test-city".parse().unwrap()),
        country: None,
    };
    let monitor = Monitor::open(stats, headers).unwrap();
    let rooms = SharedRooms::default();
    let game = app(
        Path::new("missing"),
        rooms.clone(),
        ProgressApi::default(),
        monitor.clone(),
    );
    Server {
        game: serve(game).await,
        monitor: serve(monitor_page(monitor, rooms)).await,
    }
}

impl Server {
    async fn visit(&self, page: char, is_resumed: bool) -> Socket {
        self.visit_page(&page.to_string().repeat(32), is_resumed)
            .await
    }

    async fn visit_page(&self, page: &str, is_resumed: bool) -> Socket {
        let mut request = format!("ws://{}/ws/visit", self.game)
            .into_client_request()
            .unwrap();
        let headers = request.headers_mut();
        headers.insert("x-test-ip", "203.0.113.7".parse().unwrap());
        headers.insert("x-test-city", "Bandung".parse().unwrap());
        headers.insert("user-agent", "Mozilla/5.0 (iPhone)".parse().unwrap());
        let (mut socket, _) = connect_async(request).await.unwrap();
        let hello = json!({
            "type": "hello", "version": 1, "visitor": "a".repeat(32),
            "page": page, "resumed": is_resumed,
        });
        send(&mut socket, hello).await;
        socket
    }

    async fn request(&self, what: &str, address: &str, body: &str) -> String {
        let mut stream = TcpStream::connect(&self.game).await.unwrap();
        let length = body.len();
        let request = format!(
            "{what} HTTP/1.1\r\nhost: game\r\nconnection: close\r\nx-test-ip: {address}\r\ncontent-length: {length}\r\n\r\n{body}"
        );
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).await.unwrap();
        answer
    }

    /// The monitor shows the newest state every second, so this waits for one that fits.
    async fn live_until(&self, fits: impl Fn(&Value) -> bool) -> Value {
        let mut stream = TcpStream::connect(&self.monitor).await.unwrap();
        let request = "GET /live HTTP/1.1\r\nhost: monitor\r\n\r\n";
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut text = String::new();
        timeout(Duration::from_secs(5), async {
            let mut buffer = [0; 4096];
            loop {
                let read = stream.read(&mut buffer).await.unwrap();
                assert!(read > 0, "the monitor closed the stream");
                text.push_str(std::str::from_utf8(&buffer[..read]).unwrap());
                let latest = text
                    .lines()
                    .filter_map(|line| serde_json::from_str(line.strip_prefix("data: ")?).ok())
                    .next_back();
                if let Some(latest) = latest.filter(&fits) {
                    return latest;
                }
            }
        })
        .await
        .expect("the monitor shows it within five seconds")
    }
}

async fn get(server: &str, path: String) -> String {
    let mut stream = TcpStream::connect(server).await.unwrap();
    let request = format!("GET {path} HTTP/1.1\r\nhost: monitor\r\nconnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).await.unwrap();
    answer
}

async fn send(socket: &mut Socket, message: Value) {
    let text = message.to_string();
    socket.send(Message::text(text)).await.unwrap();
}

fn ride(route: &str, room: Value) -> Value {
    json!({
        "type": "ride", "number": 1, "route": route, "bike": "matic", "name": "Aris", "body": "male",
        "room": room, "seconds": 30, "crashes": 0, "finished": false, "resumed": false,
    })
}

fn event_names(live: &Value) -> Vec<&str> {
    let events = live["events"].as_array().unwrap();
    events
        .iter()
        .map(|event| event["name"].as_str().unwrap())
        .collect()
}

#[tokio::test]
async fn a_rider_without_a_room_is_seen_from_start_to_leave() {
    let server = start_server(None).await;
    let mut phone = server.visit('1', false).await;
    let live = server
        .live_until(|live| live["counts"]["in_menu"] == 1)
        .await;
    let visitor = &live["visitors"][0];
    assert_eq!(visitor["device"], "iPhone");
    assert_eq!(visitor["rider"], "");
    assert_eq!(visitor["city"], "Bandung");
    assert_eq!(visitor["address"], "203.0.113.7");

    send(&mut phone, ride("puncak", Value::Null)).await;
    send(&mut phone, json!({ "type": "crash" })).await;
    let live = server
        .live_until(|live| live["visitors"][0]["ride"]["crashes"] == 1)
        .await;
    assert_eq!(live["counts"]["alone"], 1);
    let started_at = live["visitors"][0]["ride"]["started_at"].as_i64().unwrap();
    assert!((29..=35).contains(&(live["now"].as_i64().unwrap() - started_at)));
    assert_eq!(live["visitors"][0]["rider"], "Aris");
    assert_eq!(live["visitors"][0]["body"], "male");

    send(
        &mut phone,
        json!({ "type": "error", "message": "x\n".repeat(150) }),
    )
    .await;
    let welcome = phone.next().await.unwrap().unwrap();
    assert_eq!(welcome.to_text().unwrap(), r#"{"type":"welcome"}"#);
    // Reading is what makes this phone answer the ping that measures its latency.
    assert!(phone.next().await.unwrap().unwrap().is_ping());
    phone.flush().await.unwrap();
    let live = server
        .live_until(|live| live["visitors"][0]["latency_ms"].is_u64())
        .await;
    assert_eq!(live["events"][0]["name"], "error");
    assert_eq!(live["events"][0]["detail"], "x".repeat(150));
    assert_eq!(live["events"][0]["rider"], "Aris");

    phone.close(None).await.unwrap();
    let live = server
        .live_until(|live| live["visitors"].as_array().unwrap().is_empty())
        .await;
    assert_eq!(
        event_names(&live),
        ["leave", "error", "crash", "start", "arrive", "restart"]
    );
}

#[tokio::test]
async fn a_reconnect_replaces_the_old_connection_without_new_events() {
    let server = start_server(None).await;
    let mut old = server.visit('1', false).await;
    send(&mut old, ride("puncak", json!("ABC234"))).await;
    server
        .live_until(|live| live["counts"]["in_rooms"] == 1)
        .await;

    let mut new = server.visit('1', true).await;
    let mut resumed = ride("puncak", json!("ABC234"));
    resumed["resumed"] = json!(true);
    resumed["crashes"] = json!(3);
    resumed["finished"] = json!(true);
    server
        .live_until(|live| live["counts"]["in_menu"] == 1)
        .await;
    send(&mut new, resumed).await;
    server
        .live_until(|live| live["counts"]["in_rooms"] == 1)
        .await;
    old.close(None).await.unwrap();
    while old.next().await.is_some_and(|message| message.is_ok()) {}
    let live = server.live_until(|_| true).await;
    assert_eq!(live["visitors"].as_array().unwrap().len(), 1);
    assert_eq!(live["visitors"][0]["ride"]["crashes"], 3);
    assert_eq!(live["visitors"][0]["ride"]["has_finished"], true);
    assert_eq!(event_names(&live), ["start", "arrive", "restart"]);
}

#[tokio::test]
async fn a_bad_message_ends_the_visit() {
    let server = start_server(None).await;
    for bad in [
        ride("../secret", Value::Null),
        ride("puncak", json!("abc")),
        json!({ "type": "unknown" }),
    ] {
        let mut phone = server.visit('1', false).await;
        send(&mut phone, bad).await;
        let closed = timeout(Duration::from_secs(2), async {
            while let Some(Ok(message)) = phone.next().await {
                if message.is_close() {
                    return;
                }
            }
        });
        closed.await.expect("the server hangs up");
    }
}

#[tokio::test]
async fn one_address_cannot_take_every_place() {
    let server = start_server(None).await;
    let mut phones = Vec::new();
    for number in 0..61 {
        phones.push(server.visit_page(&format!("{number:032x}"), false).await);
    }
    let mut refused = phones.pop().unwrap();
    let answer = timeout(Duration::from_secs(2), refused.next()).await;
    assert!(answer.unwrap().unwrap().unwrap().is_close());
    let live = server
        .live_until(|live| live["counts"]["in_menu"] == 60)
        .await;
    assert_eq!(live["visitors"].as_array().unwrap().len(), 60);
}

#[tokio::test]
async fn a_refused_room_shows_up_as_an_event() {
    let server = start_server(None).await;
    let url = format!("ws://{}/ws/ABC234", server.game);
    let (mut socket, _) = connect_async(url).await.unwrap();
    send(&mut socket, json!({ "type": "join", "version": 1 })).await;
    let live = server
        .live_until(|live| live["events"][0]["name"] == "reject")
        .await;
    assert_eq!(live["events"][0]["detail"], "version");
}

#[tokio::test]
async fn a_stolen_password_gives_the_thief_away_also_after_a_restart() {
    let folder = tempfile::tempdir().unwrap();
    let server = start_server(Some(folder.path())).await;
    let leak = server.request("GET /api/.env", "203.0.113.8", "").await;
    assert!(leak.starts_with("HTTP/1.1 200"), "{leak}");
    let password = leak.split("ADMIN_PASSWORD=").nth(1).unwrap().trim();
    let other = server.request("GET /.env", "203.0.113.9", "").await;
    assert!(!other.contains(password), "every address gets its own");
    server
        .live_until(|live| live["intruders"].as_array().unwrap().len() == 2)
        .await;
    tokio::time::sleep(Duration::from_millis(300)).await;

    let restarted = start_server(Some(folder.path())).await;
    let login = format!("user=admin&password={password}");
    let answer = restarted
        .request("POST /admin/login", "198.51.100.4", &login)
        .await;
    assert!(answer.starts_with("HTTP/1.1 401"), "{answer}");
    let live = restarted
        .live_until(|live| live["events"][0]["name"] == "attack")
        .await;
    assert_eq!(live["events"][0]["address"], "198.51.100.4");
    let worst = &live["intruders"][0];
    assert_eq!(worst["address"], "198.51.100.4");
    assert_eq!(worst["bait_given_to"], "203.0.113.8");
    assert!(!live.to_string().contains(password));
}

#[tokio::test]
async fn the_monitor_lists_every_path_an_intruder_tried() {
    let folder = tempfile::tempdir().unwrap();
    let server = start_server(Some(folder.path())).await;
    for path in ["GET /.env", "GET /dump.sql", "GET /.env"] {
        server.request(path, "203.0.113.8", "").await;
    }
    tokio::time::sleep(Duration::from_millis(300)).await;

    let tried = |address: &str| get(&server.monitor, format!("/tried-paths?address={address}"));
    let answer = tried("203.0.113.8").await;
    let paths: Value = serde_json::from_str(answer.split("\r\n\r\n").nth(1).unwrap()).unwrap();
    let mut hits: Vec<_> = paths
        .as_array()
        .unwrap()
        .iter()
        .map(|tried| (tried["path"].as_str().unwrap(), tried["hits"].as_u64()))
        .collect();
    hits.sort_unstable();
    assert_eq!(hits, [("/.env", Some(2)), ("/dump.sql", Some(1))]);
    assert!(tried("nonsense").await.starts_with("HTTP/1.1 400"));

    let forgetful = start_server(None).await;
    let answer = get(&forgetful.monitor, "/tried-paths?address=::1".into()).await;
    assert!(answer.starts_with("HTTP/1.1 404"), "{answer}");
    let on_game_port = get(&server.game, "/tried-paths?address=203.0.113.8".into()).await;
    assert!(on_game_port.starts_with("HTTP/1.1 404"), "{on_game_port}");
}

#[tokio::test]
async fn a_guess_at_the_admin_password_is_a_probe_and_no_attack() {
    let server = start_server(None).await;
    let guess = "user=admin&password=hunter2";
    server
        .request("POST /admin/login", "203.0.113.8", guess)
        .await;
    let live = server
        .live_until(|live| live["events"][0]["name"] == "probe")
        .await;
    assert_eq!(live["intruders"][0]["used_bait"], false);
    assert!(!live.to_string().contains("hunter2"));
}

#[tokio::test]
async fn events_survive_a_restart_and_the_game_port_shows_no_monitor() {
    let folder = tempfile::tempdir().unwrap();
    let server = start_server(Some(folder.path())).await;
    let mut phone = server.visit('1', false).await;
    send(&mut phone, ride("puncak", Value::Null)).await;
    server.live_until(|live| live["counts"]["alone"] == 1).await;
    tokio::time::sleep(Duration::from_millis(300)).await;

    let restarted = start_server(Some(folder.path())).await;
    let live = restarted.live_until(|_| true).await;
    assert_eq!(
        event_names(&live),
        ["restart", "start", "arrive", "restart"]
    );

    for page in ["GET /live", "GET /report"] {
        let answer = server.request(page, "203.0.113.7", "").await;
        assert!(answer.starts_with("HTTP/1.1 404"), "{answer}");
    }
}
