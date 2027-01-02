//! Group voice for web apps.
//!
//! One [`Voice`] owns one UDP port. The app decides who may join which room, carries the browser's offer here and the
//! answer back, and everything after that runs between the browser and this crate.
//!
//! ```no_run
//! # async fn example(offer: String) -> Result<(), Box<dyn std::error::Error>> {
//! use squadline::{Config, Port, Voice};
//!
//! let udp = Port { listen: "0.0.0.0:3478".parse()?, public: Some("203.0.113.7:3478".parse()?) };
//! let voice = Voice::bind(Config { udp, ..Config::default() }).await?;
//! let answer = voice.join("room", "member", &offer).await?;
//! voice.leave("room", "member");
//! voice.close().await;
//! # Ok(())
//! # }
//! ```

#![warn(missing_docs)]

mod call;
mod config;
mod control;
mod engine;
mod line;
mod peers;
mod repeat;
mod task;
mod tcp;

use std::collections::HashMap;
use std::net::SocketAddr;
use std::{fmt, io};

use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};
use tokio::sync::{broadcast, oneshot, watch};

pub use call::{Call, Transport};
pub use config::{Config, Limits, Port};
use task::{Command, Task};

const EVENTS: usize = 1024;
const DATA: usize = 1024;

/// A running voice server. Clones are handles to the same one, and it stops when the last handle is gone.
#[derive(Clone, Debug)]
pub struct Voice {
    commands: UnboundedSender<Command>,
    events: broadcast::WeakSender<Event>,
    data: broadcast::WeakSender<Data>,
    stats: watch::Receiver<Stats>,
    address: SocketAddr,
    max_offer: usize,
}

/// Something the app may want to show.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Event {
    /// A member is connected.
    Joined {
        /// The room.
        room: String,
        /// Who.
        member: String,
    },
    /// A member is gone without ever being connected.
    Failed {
        /// The room.
        room: String,
        /// Who.
        member: String,
        /// Why.
        reason: Reason,
    },
    /// A connected member is gone.
    Left {
        /// The room.
        room: String,
        /// Who.
        member: String,
        /// Why.
        reason: Reason,
        /// The whole call, with averages for delay and loss.
        call: Call,
    },
    /// A member started or stopped speaking.
    Speaking {
        /// The room.
        room: String,
        /// Who.
        member: String,
        /// Started or stopped.
        is_speaking: bool,
    },
}

/// Bytes of the app, from a member or to one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Data {
    /// The room.
    pub room: String,
    /// Who sent it, or who gets it.
    pub member: String,
    /// At most 1024 bytes.
    pub bytes: Vec<u8>,
}

/// Why a member is gone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Reason {
    /// The app called [`Voice::leave`].
    Left,
    /// The same member joined again.
    Replaced,
    /// Nothing arrived for [`Config::idle`], or the connection broke.
    Lost,
    /// The server stopped.
    Closed,
}

impl Reason {
    fn told(self) -> Option<&'static str> {
        match self {
            Self::Left => Some("left"),
            Self::Replaced => Some("replaced"),
            Self::Closed => Some("closed"),
            Self::Lost => None,
        }
    }
}

/// Counted since the start, except for rooms and members.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[non_exhaustive]
pub struct Stats {
    /// Rooms now.
    pub rooms: usize,
    /// Members now, connected or still connecting.
    pub members: usize,
    /// Packets received.
    pub packets_in: u64,
    /// Bytes received, without IP and UDP headers.
    pub bytes_in: u64,
    /// Packets sent.
    pub packets_out: u64,
    /// Bytes sent, without IP and UDP headers.
    pub bytes_out: u64,
    /// Packets that belong to no member.
    pub unknown: u64,
    /// Packets above [`Config::max_packets`].
    pub dropped: u64,
}

/// Why a member could not join.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum JoinError {
    /// The room has no space.
    RoomFull,
    /// The server has no space for another room.
    TooManyRooms,
    /// The names of room and member must have 1 to 128 bytes.
    BadName,
    /// The offer is not one that a browser with Opus makes, or it is longer than [`Config::max_offer`].
    BadOffer(String),
    /// Phones cannot use the public address.
    BadAddress,
    /// The server has stopped.
    Closed,
}

impl fmt::Display for JoinError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::RoomFull => f.write_str("the room is full"),
            Self::TooManyRooms => f.write_str("the server has no space for another room"),
            Self::BadName => f.write_str("the room or member name is empty or too long"),
            Self::BadOffer(why) => write!(f, "the offer cannot be used: {why}"),
            Self::BadAddress => f.write_str("the public address cannot be used"),
            Self::Closed => f.write_str("the voice server has stopped"),
        }
    }
}

impl std::error::Error for JoinError {}

impl From<squadline_core::Refused> for JoinError {
    fn from(refused: squadline_core::Refused) -> Self {
        match refused {
            squadline_core::Refused::RoomFull => Self::RoomFull,
            _ => Self::TooManyRooms,
        }
    }
}

impl Voice {
    /// Opens the ports and starts the server on the current tokio runtime.
    ///
    /// # Errors
    /// When a port cannot be opened, or when phones could not reach the address.
    pub async fn bind(config: Config) -> io::Result<Self> {
        str0m::crypto::from_feature_flags().install_process_default();
        let max_offer = config.max_offer;
        let (commands, inbox) = unbounded_channel();
        let (events, _) = broadcast::channel(EVENTS);
        let (data, _) = broadcast::channel(DATA);
        let weak_data = data.downgrade();
        let (to_stats, stats) = watch::channel(Stats::default());
        let weak = events.downgrade();
        let (task, address) = Task::bind(config, events, data, to_stats).await?;
        tokio::spawn(task.run(inbox));
        Ok(Self {
            commands,
            events: weak,
            data: weak_data,
            stats,
            address,
            max_offer,
        })
    }

    /// Lets a member in and gives back the answer for their browser. Joining again replaces the connection before.
    ///
    /// An offer without audio is fine for a member who only sends data.
    ///
    /// Check first that they may join. Everybody in the room sees the member's name, so do not use a secret for it.
    ///
    /// # Errors
    /// See [`JoinError`].
    pub async fn join(&self, room: &str, member: &str, offer: &str) -> Result<String, JoinError> {
        if offer.len() > self.max_offer {
            return Err(JoinError::BadOffer("too long".into()));
        }
        let (reply, answer) = oneshot::channel();
        let command = Command::Join {
            room: room.into(),
            member: member.into(),
            offer: offer.into(),
            reply,
        };
        self.commands.send(command).map_err(|_| JoinError::Closed)?;
        answer.await.unwrap_or(Err(JoinError::Closed))
    }

    /// Removes a member. It never waits, so it is safe to call while holding a lock.
    pub fn leave(&self, room: &str, member: &str) {
        let _ = self.commands.send(Command::Leave {
            room: room.into(),
            member: member.into(),
        });
    }

    /// Everything that happens from now on. A receiver that falls 1024 events behind misses the oldest ones.
    #[must_use]
    pub fn events(&self) -> broadcast::Receiver<Event> {
        self.events
            .upgrade()
            .map_or_else(|| broadcast::channel(1).1, |events| events.subscribe())
    }

    /// What browsers send from now on in a data channel with the label `squadline-data`. A receiver that falls 1024
    /// behind misses the oldest.
    #[must_use]
    pub fn data(&self) -> broadcast::Receiver<Data> {
        self.data
            .upgrade()
            .map_or_else(|| broadcast::channel(1).1, |data| data.subscribe())
    }

    /// Sends bytes to one member, and nothing when their data channel is not open or too far behind. It never waits.
    pub fn send(&self, data: Data) {
        let _ = self.commands.send(Command::Send(data));
    }

    /// Numbers for a monitor.
    #[must_use]
    pub fn stats(&self) -> Stats {
        *self.stats.borrow()
    }

    /// How everyone is connected now, by room and member.
    pub async fn calls(&self) -> HashMap<(String, String), Call> {
        let (reply, calls) = oneshot::channel();
        let _ = self.commands.send(Command::Calls { reply });
        calls.await.unwrap_or_default()
    }

    /// Where phones send their UDP packets.
    #[must_use]
    pub fn address(&self) -> SocketAddr {
        self.address
    }

    /// Says goodbye to everyone, closes the ports and waits until that is done.
    pub async fn close(&self) {
        let (done, is_done) = oneshot::channel();
        if self.commands.send(Command::Close { done }).is_ok() {
            let _ = is_done.await;
        }
    }
}
