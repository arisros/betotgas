use std::net::SocketAddr;
use std::time::Duration;

pub use squadline_core::Limits;

/// Where the server listens, and the address that phones use to reach it.
#[derive(Clone, Copy, Debug)]
pub struct Port {
    /// The address to bind.
    pub listen: SocketAddr,
    /// The address on the internet. Needed when `listen` is `0.0.0.0` or behind a NAT. Port 0 means the same port as `listen`.
    pub public: Option<SocketAddr>,
}

impl Port {
    /// A port that phones reach at the same address.
    #[must_use]
    pub fn new(listen: SocketAddr) -> Self {
        Self {
            listen,
            public: None,
        }
    }
}

/// Settings of one server.
#[derive(Clone, Debug)]
pub struct Config {
    /// Carries everything, as long as the phone's network allows UDP.
    pub udp: Port,
    /// A way in for networks that block UDP.
    pub tcp: Option<Port>,
    /// Rooms, members, slots and the silence that frees a slot.
    pub limits: Limits,
    /// The longest offer in bytes.
    pub max_offer: usize,
    /// Packets that one member may send in a second. A voice needs 25 to 50.
    pub max_packets: u32,
    /// TCP connections at the same time.
    pub max_tcp: usize,
    /// TCP connections from one address that do not belong to a member yet. Phones on mobile data can share an address.
    pub max_tcp_strangers: usize,
    /// How long a member may send nothing at all before they count as gone.
    pub idle: Duration,
}

impl Default for Config {
    /// Listens on this machine only, on any free UDP port.
    fn default() -> Self {
        Self {
            udp: Port::new(SocketAddr::from(([127, 0, 0, 1], 0))),
            tcp: None,
            limits: Limits::default(),
            max_offer: 32 * 1024,
            max_packets: 200,
            max_tcp: 500,
            max_tcp_strangers: 64,
            idle: Duration::from_secs(15),
        }
    }
}
