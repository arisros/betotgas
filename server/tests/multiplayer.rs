use std::{path::Path, time::Duration};

use betotgas_server::{Monitor, ProgressApi, SharedRooms, app, send_snapshots};
use futures_util::{SinkExt, StreamExt};
use tokio::{net::TcpListener, net::TcpStream, time::timeout};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

async fn start_server() -> String {
    let rooms = SharedRooms::default();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(send_snapshots(rooms.clone()));
    tokio::spawn(async move {
        let service = app(
            Path::new("missing"),
            rooms,
            ProgressApi::default(),
            Monitor::default(),
        );
        axum::serve(listener, service).await.unwrap();
    });
    format!("ws://{address}/ws/ABC234")
}

async fn join(url: &str, name: &str) -> Socket {
    join_on_phone(url, name, "").await
}

async fn join_on_phone(url: &str, name: &str, phone: &str) -> Socket {
    let (mut socket, _) = connect_async(url).await.unwrap();
    let message = format!(
        r##"{{"type":"join","version":4,"route":"bukit-kopi","phone":"{phone}","name":"{name}","color":"#d8342b","bike":"matic","outfit":"touring","plate":""}}"##
    );
    socket.send(Message::text(message)).await.unwrap();
    socket
}

async fn next_matching(socket: &mut Socket, matches: impl Fn(&Message) -> bool) -> Message {
    timeout(Duration::from_secs(2), async {
        loop {
            let message = socket.next().await.unwrap().unwrap();
            if matches(&message) {
                return message;
            }
        }
    })
    .await
    .expect("the server answers within two seconds")
}

fn text_contains(message: &Message, part: &str) -> bool {
    matches!(message, Message::Text(text) if text.contains(part))
}

#[tokio::test]
async fn a_friend_sees_my_ride_and_my_departure() {
    let url = start_server().await;
    let mut aris = join(&url, "Aris").await;
    let mut budi = join(&url, "Budi").await;
    next_matching(&mut aris, |message| text_contains(message, "Budi")).await;

    let mut state = [0; 20];
    state[0] = 1;
    state[4] = 42;
    aris.send(Message::binary(state.to_vec())).await.unwrap();
    let snapshot = next_matching(&mut budi, Message::is_binary)
        .await
        .into_data();
    assert_eq!(snapshot.len(), 26);
    assert_eq!((snapshot[1], snapshot[6], snapshot[10]), (1, 0, 42));

    aris.close(None).await.unwrap();
    next_matching(&mut budi, |message| {
        text_contains(message, "roster") && !text_contains(message, "Aris")
    })
    .await;
}

#[tokio::test]
async fn a_rider_who_connects_again_is_in_the_room_once() {
    let url = start_server().await;
    let mut budi = join(&url, "Budi").await;
    let mut lost = join_on_phone(&url, "Aldi", "a1b2c3").await;
    next_matching(&mut lost, |message| text_contains(message, "welcome")).await;
    let mut aldi = join_on_phone(&url, "Aldi", "a1b2c3").await;
    next_matching(&mut aldi, |message| text_contains(message, "welcome")).await;
    for is_there in [true, false, true] {
        let roster = next_matching(&mut budi, |message| {
            text_contains(message, "roster") && text_contains(message, "Aldi") == is_there
        });
        let roster = roster.await.into_text().unwrap();
        assert_eq!(roster.matches("Aldi").count(), usize::from(is_there));
        assert!(!roster.contains("a1b2c3"));
    }
}

#[tokio::test]
async fn a_message_reaches_the_others_but_not_its_sender() {
    let url = start_server().await;
    let mut aris = join(&url, "Aris").await;
    let mut budi = join(&url, "Budi").await;
    next_matching(&mut aris, |message| text_contains(message, "Budi")).await;
    next_matching(&mut budi, |message| text_contains(message, "Budi")).await;

    let countdown = r#"{"type":"message","name":"photo.countdown","data":{"seconds":3}}"#;
    aris.send(Message::text(countdown)).await.unwrap();
    let received = next_matching(&mut budi, |message| {
        text_contains(message, "photo.countdown")
    });
    assert!(text_contains(
        &received.await,
        r#""from":0,"name":"photo.countdown","data":{"seconds":3}"#
    ));

    budi.close(None).await.unwrap();
    let next = next_matching(&mut aris, Message::is_text).await;
    assert!(text_contains(&next, "roster"));
}

#[tokio::test]
async fn a_friend_sees_my_new_bike_and_the_new_route() {
    let url = start_server().await;
    let mut aris = join(&url, "Aris").await;
    next_matching(&mut aris, |message| text_contains(message, "roster")).await;
    let mut budi = join(&url, "Budi").await;
    next_matching(&mut budi, |message| text_contains(message, "roster")).await;

    let new_bike = r##"{"type":"profile","name":"Aris","color":"#33363b","bike":"kilat","outfit":"touring","plate":""}"##;
    aris.send(Message::text(new_bike)).await.unwrap();
    next_matching(&mut budi, |message| {
        text_contains(
            message,
            r##""id":0,"name":"Aris","color":"#33363b","bike":"kilat""##,
        )
    })
    .await;

    let new_route = r#"{"type":"route","route":"puncak"}"#;
    aris.send(Message::text(new_route)).await.unwrap();
    next_matching(&mut budi, |message| {
        text_contains(message, r#""type":"roster","route":"puncak""#)
    })
    .await;
}

#[tokio::test]
async fn a_leader_who_drops_out_is_stood_in_for_and_one_who_leaves_is_not() {
    let url = start_server().await;
    let mut aris = join_on_phone(&url, "Aris", "a1").await;
    next_matching(&mut aris, |message| text_contains(message, "roster")).await;
    let mut budi = join_on_phone(&url, "Budi", "b2").await;
    let leader_is = |leader: &'static str| {
        move |message: &Message| text_contains(message, &format!(r#""leader":{leader}"#))
    };
    next_matching(&mut budi, leader_is(r#"{"id":0,"isStandIn":false}"#)).await;

    aris.close(None).await.unwrap();
    next_matching(&mut budi, leader_is(r#"{"id":1,"isStandIn":true}"#)).await;
    let mut aris = join_on_phone(&url, "Aris", "a1").await;
    next_matching(&mut budi, leader_is(r#"{"id":0,"isStandIn":false}"#)).await;

    aris.send(Message::text(r#"{"type":"leave"}"#))
        .await
        .unwrap();
    next_matching(&mut budi, leader_is(r#"{"id":1,"isStandIn":false}"#)).await;
}

#[tokio::test]
async fn a_late_join_is_closed_without_a_rejection() {
    let (mut socket, _) = connect_async(start_server().await).await.unwrap();
    let first_answer = timeout(Duration::from_secs(8), socket.next()).await;
    assert!(!matches!(
        first_answer.expect("the server closes after five seconds"),
        Some(Ok(Message::Text(_)))
    ));
}

#[tokio::test]
async fn the_eleventh_rider_is_told_the_room_is_full() {
    let url = start_server().await;
    let mut riders = Vec::new();
    for _ in 0..10 {
        let mut rider = join(&url, "A").await;
        next_matching(&mut rider, |message| text_contains(message, "welcome")).await;
        riders.push(rider);
    }
    let mut eleventh = join(&url, "B").await;
    next_matching(&mut eleventh, |message| {
        text_contains(message, r#""reason":"full""#)
    })
    .await;
}

#[tokio::test]
async fn a_flooding_client_is_disconnected() {
    let url = start_server().await;
    let mut socket = join(&url, "A").await;
    let mut state = [0; 20];
    state[0] = 1;
    for _ in 0..60 {
        if socket.send(Message::binary(state.to_vec())).await.is_err() {
            break;
        }
    }
    let closed = timeout(Duration::from_secs(2), async {
        while let Some(Ok(message)) = socket.next().await {
            if message.is_close() {
                break;
            }
        }
    });
    assert!(closed.await.is_ok());
}
