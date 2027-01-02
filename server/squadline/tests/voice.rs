//! The whole server over real sockets.

use std::net::SocketAddr;
use std::time::{Duration, Instant};

use serde_json::json;
use squadline::{Config, Event, JoinError, Port, Reason, Transport, Voice};
use str0m::net::Protocol;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::time::{sleep, timeout};

#[path = "support/rider.rs"]
#[allow(dead_code)]
mod rider;
use rider::{LOUD, PACKET_MS, Rider};

fn here() -> SocketAddr {
    "127.0.0.1:0".parse().unwrap()
}

fn config() -> Config {
    Config {
        udp: Port::new(here()),
        tcp: Some(Port::new(here())),
        ..Config::default()
    }
}

fn tcp_address(answer: &str) -> SocketAddr {
    let line = answer
        .lines()
        .find(|line| line.contains("tcptype passive"))
        .expect("a TCP candidate");
    let words: Vec<_> = line.split(' ').collect();
    format!("{}:{}", words[4], words[5]).parse().unwrap()
}

enum Wire {
    Udp(UdpSocket, SocketAddr),
    Tcp(TcpStream),
}

impl Wire {
    async fn send(&mut self, bytes: &[u8]) {
        let _ = match self {
            Self::Udp(socket, server) => socket.send_to(bytes, *server).await.map(|_| ()),
            Self::Tcp(stream) => {
                let length = u16::try_from(bytes.len()).unwrap().to_be_bytes();
                stream.write_all(&[&length[..], bytes].concat()).await
            }
        };
    }

    async fn receive(&mut self) -> Vec<u8> {
        let mut bytes = vec![0; 2000];
        let length = match self {
            Self::Udp(socket, _) => socket.recv(&mut bytes).await.unwrap_or(0),
            Self::Tcp(stream) => {
                let mut length = [0; 2];
                while stream.peek(&mut length).await.is_ok_and(|seen| seen == 1) {
                    sleep(Duration::from_millis(1)).await;
                }
                let whole = usize::from(u16::from_be_bytes(length)) + 2;
                let mut framed = vec![0; whole];
                while stream
                    .peek(&mut framed)
                    .await
                    .is_ok_and(|seen| seen > 0 && seen < whole)
                {
                    sleep(Duration::from_millis(1)).await;
                }
                if stream.read_exact(&mut framed).await.is_err() {
                    sleep(Duration::from_secs(60)).await;
                }
                bytes[..whole - 2].copy_from_slice(&framed[2..]);
                whole - 2
            }
        };
        bytes.truncate(length);
        bytes
    }
}

/// Joins, waits for the connection and speaks for a while, or only listens.
async fn ride(
    voice: Voice,
    member: &str,
    protocol: Protocol,
    speaks: Option<u8>,
    length: Duration,
) -> Rider {
    let now = Instant::now();
    let udp = UdpSocket::bind(here()).await.unwrap();
    let (mut rider, mut wire);
    if protocol == Protocol::Udp {
        let (made, offer) = Rider::new(protocol, udp.local_addr().unwrap(), 4, now);
        rider = made;
        let answer = voice.join("room", member, &offer).await.unwrap();
        rider.accept(&answer, voice.address());
        wire = Wire::Udp(udp, voice.address());
    } else {
        // The port has to be known before the offer, so the first join only asks for the address.
        let (_, offer) = Rider::new(Protocol::Udp, udp.local_addr().unwrap(), 4, now);
        let server = tcp_address(&voice.join("room", member, &offer).await.unwrap());
        let stream = TcpStream::connect(server).await.unwrap();
        let (made, offer) = Rider::new(protocol, stream.local_addr().unwrap(), 4, now);
        rider = made;
        let answer = voice.join("room", member, &offer).await.unwrap();
        rider.accept(&answer, server);
        wire = Wire::Tcp(stream);
    }
    let end = now + length;
    let mut speak_at = now;
    while Instant::now() < end {
        let (packets, wake_at) = rider.poll(Instant::now());
        for packet in packets {
            wire.send(&packet).await;
        }
        let until = wake_at.min(speak_at).min(end);
        tokio::select! {
            bytes = wire.receive() => rider.receive(&bytes, Instant::now()),
            () = tokio::time::sleep_until(until.into()) => {}
        }
        if Instant::now() >= speak_at {
            speak_at += Duration::from_millis(PACKET_MS.into());
            if let Some(voice) = speaks {
                rider.speak(voice, LOUD, Instant::now());
            }
        }
    }
    rider
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn riders_on_udp_and_tcp_hear_each_other() {
    let voice = Voice::bind(config()).await.unwrap();
    let mut events = voice.events();
    let length = Duration::from_secs(7);
    let (a, b, c) = tokio::join!(
        ride(voice.clone(), "a", Protocol::Udp, Some(1), length),
        ride(voice.clone(), "b", Protocol::Tcp, Some(2), length),
        ride(voice.clone(), "c", Protocol::Udp, None, length),
    );
    assert_eq!(
        (a.voices(), b.voices(), c.voices()),
        (vec![2], vec![1], vec![1, 2])
    );
    assert!(b.heard.len() > 50, "{}", b.heard.len());
    assert!(b.has(&json!({ "type": "hello", "version": 1, "slots": 4 })));
    let stats = voice.stats();
    assert_eq!((stats.rooms, stats.members), (1, 3));
    assert!(stats.packets_in > 100 && stats.packets_out > 100 && stats.dropped == 0);
    let calls = voice.calls().await;
    let transport = |name: &str| calls[&("room".to_owned(), name.to_owned())].transport;
    assert_eq!(transport("a"), Some(Transport::Udp));
    assert_eq!(transport("b"), Some(Transport::Tcp));
    let mut joined = vec![];
    while let Ok(event) = events.try_recv() {
        if let Event::Joined { member, .. } = event {
            joined.push(member);
        }
    }
    joined.sort();
    assert_eq!(joined, ["a", "b", "c"]);
}

#[tokio::test]
async fn closing_says_goodbye_and_frees_the_port() {
    let voice = Voice::bind(config()).await.unwrap();
    let mut events = voice.events();
    let closer = voice.clone();
    let closing = async {
        while !matches!(events.recv().await.unwrap(), Event::Joined { .. }) {}
        sleep(Duration::from_millis(500)).await;
        timeout(Duration::from_secs(1), closer.close())
            .await
            .unwrap();
        events.recv().await.unwrap()
    };
    let (rider, last) = tokio::join!(
        ride(
            voice.clone(),
            "a",
            Protocol::Udp,
            None,
            Duration::from_secs(2)
        ),
        closing
    );
    assert!(rider.has(&json!({ "type": "bye", "reason": "closed" })));
    assert!(matches!(
        last,
        Event::Left { reason: Reason::Closed, call, .. } if call.connected_for.is_some()
    ));
    assert_eq!(voice.join("room", "a", "").await, Err(JoinError::Closed));
    voice.leave("room", "a");
    voice.close().await;
    assert!(voice.events().try_recv().is_err());
    UdpSocket::bind(voice.address()).await.unwrap();
}

#[tokio::test]
async fn dropping_the_last_handle_stops_the_server() {
    let voice = Voice::bind(config()).await.unwrap();
    let (address, mut events) = (voice.address(), voice.events());
    let clone = voice.clone();
    drop(voice);
    assert!(
        clone
            .join("room", "a", "nonsense")
            .await
            .is_err_and(|error| matches!(error, JoinError::BadOffer(_)))
    );
    drop(clone);
    let end = timeout(Duration::from_secs(1), events.recv())
        .await
        .unwrap();
    assert!(end.is_err());
    UdpSocket::bind(address).await.unwrap();
}

#[tokio::test]
async fn mistakes_in_the_settings_show_at_the_start() {
    let everywhere = "0.0.0.0:0".parse().unwrap();
    assert!(
        Voice::bind(Config {
            udp: Port::new(everywhere),
            ..config()
        })
        .await
        .is_err()
    );
    let public = Some("203.0.113.7:0".parse().unwrap());
    let voice = Voice::bind(Config {
        udp: Port {
            listen: everywhere,
            public,
        },
        ..config()
    })
    .await
    .unwrap();
    assert_eq!(voice.address().ip().to_string(), "203.0.113.7");
    assert_ne!(voice.address().port(), 0);
    let long = "x".repeat(40_000);
    assert_eq!(
        voice.join("room", "a", &long).await,
        Err(JoinError::BadOffer("too long".into()))
    );
}

#[tokio::test]
async fn broken_tcp_connections_do_not_disturb_the_server() {
    let config = Config {
        max_tcp: 2,
        ..config()
    };
    let voice = Voice::bind(config).await.unwrap();
    let (_, offer) = Rider::new(
        Protocol::Udp,
        "127.0.0.1:9".parse().unwrap(),
        1,
        Instant::now(),
    );
    let server = tcp_address(&voice.join("other", "x", &offer).await.unwrap());
    for bytes in [
        &[][..],
        &[0, 0],
        &[255, 255, 1, 2],
        &[0, 9, 1],
        &[0, 3, 0, 1, 2],
    ] {
        let mut stream = TcpStream::connect(server).await.unwrap();
        stream.write_all(bytes).await.unwrap();
        drop(stream);
        sleep(Duration::from_millis(50)).await;
    }
    let mut oldest = TcpStream::connect(server).await.unwrap();
    sleep(Duration::from_millis(50)).await;
    let _second = TcpStream::connect(server).await.unwrap();
    sleep(Duration::from_millis(50)).await;
    let _third = TcpStream::connect(server).await.unwrap();
    assert_eq!(
        timeout(Duration::from_secs(1), oldest.read(&mut [0; 1]))
            .await
            .unwrap()
            .unwrap_or(0),
        0
    );
    let rider = ride(voice, "a", Protocol::Tcp, None, Duration::from_secs(2)).await;
    assert!(rider.is_connected);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn strangers_on_tcp_are_let_go_while_a_rider_goes_on_talking() {
    let voice = Voice::bind(Config {
        max_tcp_strangers: 3,
        ..config()
    })
    .await
    .unwrap();
    let nowhere = "127.0.0.1:9".parse().unwrap();
    let (_, offer) = Rider::new(Protocol::Udp, nowhere, 1, Instant::now());
    let server = tcp_address(&voice.join("other", "x", &offer).await.unwrap());
    let length = Duration::from_secs(8);
    let talks = tokio::spawn(ride(voice.clone(), "a", Protocol::Tcp, Some(1), length));
    let listens = tokio::spawn(ride(voice.clone(), "b", Protocol::Udp, None, length));
    sleep(Duration::from_millis(1500)).await;

    let began = Instant::now();
    let strangers: Vec<_> = (0..5)
        .map(|_| {
            tokio::spawn(async move {
                let mut stream = TcpStream::connect(server).await.unwrap();
                let (mut reading, mut writing) = stream.split();
                let keep_busy = async {
                    while writing.write_all(&[0, 1, 99]).await.is_ok() {
                        sleep(Duration::from_millis(200)).await;
                    }
                    std::future::pending::<()>().await;
                };
                let mut nothing = [0; 1];
                tokio::select! {
                    _ = reading.read(&mut nothing) => {}
                    () = keep_busy => {}
                }
                began.elapsed()
            })
        })
        .collect();
    let mut lasted = vec![];
    for stranger in strangers {
        let time = timeout(length, stranger).await.expect("it is let go");
        lasted.push(time.unwrap());
    }
    lasted.sort();
    assert!(lasted[1] < Duration::from_secs(2), "{lasted:?}");
    assert!(lasted[2] > Duration::from_secs(4), "{lasted:?}");

    assert!(talks.await.unwrap().is_connected);
    let listener = listens.await.unwrap();
    assert!(listener.heard.len() > 150, "{}", listener.heard.len());
}
