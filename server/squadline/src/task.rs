use std::collections::HashMap;
use std::io;
use std::net::SocketAddr;
use std::time::{Duration, Instant};

use str0m::net::Protocol;
use tokio::net::{TcpListener, UdpSocket};
use tokio::sync::mpsc::{Receiver, Sender, UnboundedReceiver, channel};
use tokio::sync::{broadcast, oneshot, watch};
use tokio::time::{MissedTickBehavior, interval, sleep_until};

use crate::engine::{Engine, Packet};
use crate::peers::Peers;
use crate::tcp::{FromPeer, close, serve};
use crate::{Call, Config, Data, Event, JoinError, Port, Stats};

const MAX_DATAGRAM: usize = 2000;
const AT_ONCE: usize = 64;
const TCP_QUEUE: usize = 1024;
const SWEEP: Duration = Duration::from_secs(1);

pub(crate) enum Command {
    Join {
        room: String,
        member: String,
        offer: String,
        reply: oneshot::Sender<Result<String, JoinError>>,
    },
    Leave {
        room: String,
        member: String,
    },
    Send(Data),
    Calls {
        reply: oneshot::Sender<HashMap<(String, String), Call>>,
    },
    Close {
        done: oneshot::Sender<()>,
    },
}

pub(crate) struct Task {
    engine: Engine,
    udp: UdpSocket,
    tcp: Option<TcpListener>,
    peers: Peers,
    to_inbox: Sender<(SocketAddr, FromPeer)>,
    inbox: Receiver<(SocketAddr, FromPeer)>,
    events: broadcast::Sender<Event>,
    data: broadcast::Sender<Data>,
    stats: watch::Sender<Stats>,
}

fn public(port: &Port, bound: SocketAddr) -> io::Result<SocketAddr> {
    let mut address = port.public.unwrap_or(bound);
    if address.port() == 0 {
        address.set_port(bound.port());
    }
    if address.ip().is_unspecified() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "set the public address, phones cannot reach an unspecified one",
        ));
    }
    Ok(address)
}

impl Task {
    pub async fn bind(
        config: Config,
        events: broadcast::Sender<Event>,
        data: broadcast::Sender<Data>,
        stats: watch::Sender<Stats>,
    ) -> io::Result<(Self, SocketAddr)> {
        let udp = UdpSocket::bind(config.udp.listen).await?;
        let udp_address = public(&config.udp, udp.local_addr()?)?;
        let (mut tcp, mut tcp_address) = (None, None);
        if let Some(port) = &config.tcp {
            let listener = TcpListener::bind(port.listen).await?;
            tcp_address = Some(public(port, listener.local_addr()?)?);
            tcp = Some(listener);
        }
        let (to_inbox, inbox) = channel(TCP_QUEUE);
        let peers = Peers::new(config.max_tcp, config.max_tcp_strangers);
        let engine = Engine::new(config, udp_address, tcp_address, Instant::now());
        Ok((
            Self {
                engine,
                udp,
                tcp,
                peers,
                to_inbox,
                inbox,
                events,
                data,
                stats,
            },
            udp_address,
        ))
    }

    pub async fn run(mut self, mut commands: UnboundedReceiver<Command>) {
        let mut buffer = [0; MAX_DATAGRAM];
        let mut closing = None;
        let mut sweep = interval(SWEEP);
        sweep.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            let wake_at = self.engine.wake_at();
            tokio::select! {
                command = commands.recv() => match command {
                    Some(Command::Join { room, member, offer, reply }) => {
                        let _ = reply.send(self.engine.join(&room, &member, &offer, Instant::now()));
                    }
                    Some(Command::Leave { room, member }) => self.engine.leave(&room, &member, Instant::now()),
                    Some(Command::Send(Data { room, member, bytes })) => self.engine.send_data(&room, &member, &bytes, Instant::now()),
                    Some(Command::Calls { reply }) => drop(reply.send(self.engine.calls(Instant::now()))),
                    Some(Command::Close { done }) => {
                        closing = Some(done);
                        self.engine.close(Instant::now());
                    }
                    None => self.engine.close(Instant::now()),
                },
                Ok((length, source)) = self.udp.recv_from(&mut buffer) => {
                    self.engine.receive(Protocol::Udp, source, &buffer[..length], Instant::now());
                    for _ in 1..AT_ONCE {
                        let Ok((length, source)) = self.udp.try_recv_from(&mut buffer) else { break };
                        self.engine.receive(Protocol::Udp, source, &buffer[..length], Instant::now());
                    }
                }
                Some((peer, message)) = self.inbox.recv() => match message {
                    FromPeer::Frame(bytes) => self.engine.receive(Protocol::Tcp, peer, &bytes, Instant::now()),
                    FromPeer::Closed => self.peers.remove(peer),
                },
                Some(Ok((stream, peer))) = accept(self.tcp.as_ref()) => {
                    self.peers.sweep(Instant::now(), |peer| self.engine.is_member(Protocol::Tcp, peer));
                    if self.peers.make_room_for(peer) {
                        self.peers.add(peer, serve(stream, peer, self.to_inbox.clone()), Instant::now());
                    } else {
                        close(stream);
                    }
                }
                _ = sweep.tick(), if !self.peers.is_empty() => {
                    self.peers.sweep(Instant::now(), |peer| self.engine.is_member(Protocol::Tcp, peer));
                }
                () = async { sleep_until(wake_at.unwrap_or_else(Instant::now).into()).await }, if wake_at.is_some() => {}
            }
            self.engine.wake(Instant::now());
            self.flush().await;
            if closing.is_some() || commands.is_closed() && commands.is_empty() {
                break;
            }
        }
        self.engine.close(Instant::now());
        self.flush().await;
        drop(self);
        if let Some(done) = closing {
            let _ = done.send(());
        }
    }

    async fn flush(&mut self) {
        for Packet {
            protocol,
            to,
            bytes,
        } in self.engine.packets.drain(..)
        {
            if protocol == Protocol::Udp {
                let _ = self.udp.send_to(&bytes, to).await;
            } else {
                self.peers.send(to, bytes);
            }
        }
        for event in self.engine.events.drain(..) {
            let _ = self.events.send(event);
        }
        for data in self.engine.data.drain(..) {
            let _ = self.data.send(data);
        }
        self.stats.send_replace(self.engine.stats());
    }
}

async fn accept(
    listener: Option<&TcpListener>,
) -> Option<io::Result<(tokio::net::TcpStream, SocketAddr)>> {
    Some(listener?.accept().await)
}
