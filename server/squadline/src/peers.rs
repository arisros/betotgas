use std::cmp::Reverse;
use std::collections::HashMap;
use std::net::{IpAddr, Ipv6Addr, SocketAddr};
use std::time::{Duration, Instant};

use tokio::sync::mpsc::Sender;

/// A phone sends its first check right after it connects.
const TIME_TO_PROVE: Duration = Duration::from_secs(5);

struct Peer {
    outbox: Sender<Vec<u8>>,
    /// When it last belonged to a member, or when it connected.
    proven_at: Instant,
    is_member: bool,
}

/// The open TCP connections. Anyone can open one, so a stranger gets little time and little room.
pub(crate) struct Peers {
    open: HashMap<SocketAddr, Peer>,
    max: usize,
    max_strangers: usize,
}

impl Peers {
    pub fn new(max: usize, max_strangers: usize) -> Self {
        Self {
            open: HashMap::new(),
            max,
            max_strangers,
        }
    }

    /// When every place is taken, the oldest stranger of the network that holds the most gives up its own.
    pub fn make_room_for(&mut self, address: SocketAddr) -> bool {
        let mut held: HashMap<IpAddr, usize> = HashMap::new();
        let strangers = || self.open.iter().filter(|(_, peer)| !peer.is_member);
        for (other, _) in strangers() {
            *held.entry(network_of(other.ip())).or_default() += 1;
        }
        let own = held.get(&network_of(address.ip())).copied();
        if own.unwrap_or(0) >= self.max_strangers {
            return false;
        }
        if self.open.len() < self.max {
            return true;
        }
        let replaced = strangers()
            .max_by_key(|(other, peer)| (held[&network_of(other.ip())], Reverse(peer.proven_at)))
            .map(|(other, _)| *other);
        replaced.is_some_and(|other| self.open.remove(&other).is_some())
    }

    pub fn add(&mut self, address: SocketAddr, outbox: Sender<Vec<u8>>, now: Instant) {
        let peer = Peer {
            outbox,
            proven_at: now,
            is_member: false,
        };
        self.open.insert(address, peer);
    }

    pub fn remove(&mut self, address: SocketAddr) {
        self.open.remove(&address);
    }

    pub fn send(&self, to: SocketAddr, bytes: Vec<u8>) {
        if let Some(peer) = self.open.get(&to) {
            let _ = peer.outbox.try_send(bytes);
        }
    }

    pub fn is_empty(&self) -> bool {
        self.open.is_empty()
    }

    /// Lets go of strangers who had their time, which closes their connections.
    pub fn sweep(&mut self, now: Instant, is_member: impl Fn(SocketAddr) -> bool) {
        self.open.retain(|address, peer| {
            peer.is_member = is_member(*address);
            if peer.is_member {
                peer.proven_at = now;
            }
            now - peer.proven_at < TIME_TO_PROVE
        });
    }
}

/// One home or server usually has a whole /64 of IPv6 addresses.
fn network_of(address: IpAddr) -> IpAddr {
    match address.to_canonical() {
        IpAddr::V6(address) => {
            Ipv6Addr::from_bits(address.to_bits() & !u128::from(u64::MAX)).into()
        }
        address => address,
    }
}

#[cfg(test)]
mod tests {
    use tokio::sync::mpsc::{Receiver, channel};

    use super::*;

    fn at(address: &str) -> SocketAddr {
        address.parse().unwrap()
    }

    fn connect(peers: &mut Peers, address: &str, now: Instant) -> Receiver<Vec<u8>> {
        let (outbox, frames) = channel(1);
        peers.add(at(address), outbox, now);
        frames
    }

    #[test]
    fn a_stranger_is_let_go_and_a_member_stays() {
        let start = Instant::now();
        let mut peers = Peers::new(10, 10);
        let member = connect(&mut peers, "192.0.2.1:1", start);
        let stranger = connect(&mut peers, "192.0.2.1:2", start);
        let is_member = |address| address == at("192.0.2.1:1");
        peers.sweep(start + Duration::from_secs(4), is_member);
        assert!(!stranger.is_closed());
        peers.sweep(start + Duration::from_secs(5), is_member);
        assert!(stranger.is_closed() && !member.is_closed());

        peers.sweep(start + Duration::from_secs(9), |_| false);
        assert!(!member.is_closed());
        peers.sweep(start + Duration::from_secs(10), |_| false);
        assert!(member.is_closed() && peers.is_empty());
    }

    #[test]
    fn strangers_of_one_network_cannot_take_every_place() {
        let now = Instant::now();
        let mut peers = Peers::new(4, 2);
        let _first = connect(&mut peers, "192.0.2.1:1", now);
        let _second = connect(&mut peers, "192.0.2.1:2", now);
        assert!(!peers.make_room_for(at("192.0.2.1:3")));
        assert!(!peers.make_room_for(at("[::ffff:192.0.2.1]:3")));
        assert!(peers.make_room_for(at("192.0.2.2:1")));
        peers.sweep(now, |address| address.port() == 1);
        assert!(peers.make_room_for(at("192.0.2.1:3")));
    }

    #[test]
    fn a_newcomer_replaces_the_oldest_stranger_of_the_busiest_network() {
        let start = Instant::now();
        let later = |seconds| start + Duration::from_secs(seconds);
        let mut peers = Peers::new(4, 3);
        let member = connect(&mut peers, "192.0.2.1:1", start);
        let phone = connect(&mut peers, "192.0.2.2:1", start);
        let oldest = connect(&mut peers, "192.0.2.3:1", later(1));
        let newest = connect(&mut peers, "192.0.2.3:2", later(2));
        peers.sweep(later(2), |address| address == at("192.0.2.1:1"));

        assert!(peers.make_room_for(at("192.0.2.4:1")));
        assert!(oldest.is_closed());
        assert!(!member.is_closed() && !phone.is_closed() && !newest.is_closed());
    }

    #[test]
    fn a_whole_ipv6_network_counts_as_one() {
        let now = Instant::now();
        let mut peers = Peers::new(4, 1);
        let _first = connect(&mut peers, "[2001:db8:0:1::1]:1", now);
        assert!(!peers.make_room_for(at("[2001:db8:0:1:ffff::2]:1")));
        assert!(peers.make_room_for(at("[2001:db8:0:2::1]:1")));
    }

    #[test]
    fn members_cannot_go_over_the_total() {
        let now = Instant::now();
        let mut peers = Peers::new(2, 2);
        let _first = connect(&mut peers, "192.0.2.1:1", now);
        let _second = connect(&mut peers, "192.0.2.2:1", now);
        peers.sweep(now, |_| true);
        assert!(!peers.make_room_for(at("192.0.2.3:1")));
    }
}
