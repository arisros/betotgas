use std::{
    collections::HashMap,
    net::{IpAddr, Ipv6Addr},
    time::{Duration, Instant},
};

use crate::store::KeyHash;

const CLEAN_INTERVAL: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Action {
    Request,
    CreateRider,
    ClaimCode,
    Save,
    CreateCode,
    Visit,
    Record,
}

impl Action {
    /// Many phones on mobile data share one address, so limits by address are loose.
    const fn limit(self) -> (u32, Duration) {
        match self {
            Self::Request => (600, Duration::from_secs(60)),
            Self::CreateRider => (60, Duration::from_secs(3600)),
            Self::ClaimCode => (30, Duration::from_secs(600)),
            Self::Save => (30, Duration::from_secs(60)),
            Self::CreateCode => (5, Duration::from_secs(600)),
            Self::Visit => (120, Duration::from_secs(60)),
            Self::Record => (5000, Duration::from_secs(86_400)),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Caller {
    Address(IpAddr),
    Rider(KeyHash),
}

impl Caller {
    pub fn at(address: IpAddr) -> Self {
        Self::Address(Self::network(address))
    }

    /// One IPv6 customer owns a whole /64, so the lower half says nothing.
    pub fn network(address: IpAddr) -> IpAddr {
        match address.to_canonical() {
            IpAddr::V6(v6) => {
                let network = v6.to_bits() & !u128::from(u64::MAX);
                Ipv6Addr::from_bits(network).into()
            }
            v4 => v4,
        }
    }
}

struct Window {
    ends: Instant,
    used: u32,
}

#[derive(Default)]
pub struct Limits {
    windows: HashMap<(Action, Caller), Window>,
    next_clean: Option<Instant>,
}

impl Limits {
    pub fn allow(&mut self, action: Action, caller: Caller, now: Instant) -> bool {
        if self.next_clean.is_none_or(|due| now >= due) {
            self.windows.retain(|_, window| window.ends > now);
            self.next_clean = Some(now + CLEAN_INTERVAL);
        }
        let (most, length) = action.limit();
        let window = self.windows.entry((action, caller)).or_insert(Window {
            ends: now + length,
            used: 0,
        });
        if window.ends <= now {
            *window = Window {
                ends: now + length,
                used: 0,
            };
        }
        window.used = window.used.saturating_add(1);
        window.used <= most
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn caller(address: &str) -> Caller {
        Caller::at(address.parse().unwrap())
    }

    #[test]
    fn a_limit_blocks_one_caller_until_its_window_ends() {
        let mut limits = Limits::default();
        let start = Instant::now();
        let (most, length) = Action::CreateCode.limit();
        for _ in 0..most {
            assert!(limits.allow(Action::CreateCode, caller("10.0.0.1"), start));
        }
        assert!(!limits.allow(Action::CreateCode, caller("10.0.0.1"), start));
        assert!(limits.allow(Action::CreateCode, caller("10.0.0.2"), start));
        assert!(limits.allow(Action::Save, caller("10.0.0.1"), start));
        assert!(limits.allow(Action::CreateCode, caller("10.0.0.1"), start + length));
    }

    #[test]
    fn finished_windows_are_forgotten() {
        let mut limits = Limits::default();
        let start = Instant::now();
        for last in 0..100 {
            limits.allow(Action::Save, caller(&format!("10.0.0.{last}")), start);
        }
        let later = start + Duration::from_secs(3600);
        limits.allow(Action::Save, caller("10.0.1.1"), later);
        assert_eq!(limits.windows.len(), 1);
    }

    #[test]
    fn one_ipv6_network_counts_as_one_caller() {
        assert!(caller("2001:db8:1:2::1") == caller("2001:db8:1:2:ffff::9"));
        assert!(caller("2001:db8:1:2::1") != caller("2001:db8:1:3::1"));
        assert!(caller("::ffff:10.0.0.1") == caller("10.0.0.1"));
    }
}
