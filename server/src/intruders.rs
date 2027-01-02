use std::{collections::HashMap, net::IpAddr};

use serde::Serialize;

use crate::{caller::CallerDetails, honeypot::BAIT_LETTERS, limits::Caller};

const MAX_INTRUDERS: usize = 5000;
const INTRUDERS_SHOWN: usize = 50;
/// A wrong link or an old bookmark is no reason to suspect anyone.
const UNKNOWN_PAGES_FORGIVEN: u32 = 9;
const QUIET_SECONDS: i64 = 600;
const MAX_PATH_CHARS: usize = 100;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Intruder {
    pub address: IpAddr,
    pub city: String,
    pub country: String,
    pub device: String,
    pub first_at: i64,
    pub last_at: i64,
    pub hits: u32,
    pub last_path: String,
    /// The fake password only this address was given. Empty until it takes one.
    #[serde(skip)]
    pub bait: String,
    pub took_bait: bool,
    pub used_bait: bool,
    /// Who was given the bait that was used here. The same person often returns from another address.
    pub bait_given_to: Option<IpAddr>,
}

/// What just happened is worth telling, or only worth counting.
pub struct Noted<'a> {
    pub intruder: &'a Intruder,
    pub is_news: bool,
}

#[derive(Default)]
pub struct Intruders {
    known: HashMap<IpAddr, Intruder>,
    unknown_pages: HashMap<IpAddr, (u32, i64)>,
}

impl Intruders {
    pub fn from_history(intruders: Vec<Intruder>) -> Self {
        Self {
            known: intruders
                .into_iter()
                .map(|intruder| (intruder.address, intruder))
                .collect(),
            unknown_pages: HashMap::new(),
        }
    }

    pub fn probe(&mut self, path: &str, caller: &CallerDetails, now: i64) -> Option<Noted<'_>> {
        let last_at = self.known.get(&key(caller)).map(|known| known.last_at);
        let intruder = self.note(path, caller, now)?;
        Some(Noted {
            intruder,
            is_news: last_at.is_none_or(|last_at| now - last_at >= QUIET_SECONDS),
        })
    }

    pub fn unknown_page(
        &mut self,
        path: &str,
        caller: &CallerDetails,
        now: i64,
    ) -> Option<Noted<'_>> {
        if self.unknown_pages.len() >= MAX_INTRUDERS {
            self.unknown_pages
                .retain(|_, (_, since)| now - *since < QUIET_SECONDS);
        }
        if !self.known.contains_key(&key(caller)) {
            let (pages, since) = self.unknown_pages.entry(key(caller)).or_insert((0, now));
            if now - *since >= QUIET_SECONDS {
                (*pages, *since) = (0, now);
            }
            *pages += 1;
            if *pages <= UNKNOWN_PAGES_FORGIVEN {
                return None;
            }
        }
        self.unknown_pages.remove(&key(caller));
        self.probe(path, caller, now)
    }

    /// Everyone gets their own fake password, and always the same one.
    pub fn take_bait(&mut self, path: &str, caller: &CallerDetails, now: i64) -> Option<Noted<'_>> {
        let new_bait = random_bait()?;
        let intruder = self.note(path, caller, now)?;
        let is_news = !intruder.took_bait;
        if is_news {
            intruder.bait = new_bait;
            intruder.took_bait = true;
        }
        Some(Noted { intruder, is_news })
    }

    pub fn use_bait(
        &mut self,
        bait: &str,
        path: &str,
        caller: &CallerDetails,
        now: i64,
    ) -> Option<Noted<'_>> {
        let given_to = self
            .known
            .values()
            .find(|known| known.bait == bait)?
            .address;
        let intruder = self.note(path, caller, now)?;
        let is_news = !intruder.used_bait;
        intruder.used_bait = true;
        intruder.bait_given_to = Some(given_to);
        Some(Noted { intruder, is_news })
    }

    /// The most serious come first, then the newest.
    pub fn shown(&self) -> Vec<&Intruder> {
        let mut shown: Vec<_> = self.known.values().collect();
        shown.sort_by_key(|known| {
            std::cmp::Reverse((known.used_bait, known.took_bait, known.last_at))
        });
        shown.truncate(INTRUDERS_SHOWN);
        shown
    }

    fn note(&mut self, path: &str, caller: &CallerDetails, now: i64) -> Option<&mut Intruder> {
        if self.known.len() >= MAX_INTRUDERS && !self.known.contains_key(&key(caller)) {
            let harmless = self.known.values().filter(|known| !known.took_bait);
            let oldest = harmless.min_by_key(|known| known.last_at)?.address;
            self.known.remove(&oldest);
        }
        let intruder = self.known.entry(key(caller)).or_insert_with(|| Intruder {
            address: key(caller),
            city: caller.city.clone(),
            country: caller.country.clone(),
            device: caller.device.into(),
            first_at: now,
            last_at: now,
            hits: 0,
            last_path: String::new(),
            bait: String::new(),
            took_bait: false,
            used_bait: false,
            bait_given_to: None,
        });
        intruder.hits = intruder.hits.saturating_add(1);
        intruder.last_at = now;
        intruder.last_path = path.chars().take(MAX_PATH_CHARS).collect();
        Some(intruder)
    }
}

fn key(caller: &CallerDetails) -> IpAddr {
    Caller::network(caller.address)
}

fn random_bait() -> Option<String> {
    let mut bytes = [0; BAIT_LETTERS / 2];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000;

    fn caller(address: &str) -> CallerDetails {
        CallerDetails {
            address: address.parse().unwrap(),
            device: "Linux",
            city: String::new(),
            country: "NL".into(),
        }
    }

    #[test]
    fn a_bait_leads_back_to_the_address_that_took_it() {
        let mut intruders = Intruders::default();
        let (scanner, attacker) = (caller("203.0.113.1"), caller("203.0.113.2"));
        let first = intruders.take_bait("/.env", &scanner, NOW).unwrap();
        assert!(first.is_news);
        let bait = first.intruder.bait.clone();
        let again = intruders.take_bait("/.env", &scanner, NOW).unwrap();
        assert!(!again.is_news && again.intruder.bait == bait);
        let other = intruders.take_bait("/.env", &attacker, NOW).unwrap();
        assert_ne!(other.intruder.bait, bait);

        let used = intruders.use_bait(&bait, "/admin", &attacker, NOW).unwrap();
        assert!(used.is_news);
        assert_eq!(used.intruder.bait_given_to, Some(scanner.address));
        assert_eq!(intruders.shown()[0].address, attacker.address);
        let unknown = "f".repeat(BAIT_LETTERS);
        assert!(intruders.use_bait(&unknown, "/", &attacker, NOW).is_none());
    }

    #[test]
    fn a_few_wrong_links_are_forgiven_and_many_are_not() {
        let mut intruders = Intruders::default();
        let visitor = caller("203.0.113.1");
        for page in 0..UNKNOWN_PAGES_FORGIVEN {
            let path = format!("/{page}");
            assert!(intruders.unknown_page(&path, &visitor, NOW).is_none());
        }
        assert!(intruders.unknown_page("/x", &visitor, NOW).unwrap().is_news);
        assert!(!intruders.unknown_page("/y", &visitor, NOW).unwrap().is_news);
        let later = NOW + QUIET_SECONDS;
        assert!(intruders.probe("/.git", &visitor, later).unwrap().is_news);
    }

    #[test]
    fn a_full_list_forgets_the_oldest_harmless_address() {
        let mut intruders = Intruders::default();
        let thief = caller("198.51.100.1");
        intruders.take_bait("/.env", &thief, 0);
        for index in 0..MAX_INTRUDERS as u32 {
            let address = std::net::Ipv4Addr::from_bits(0x0a00_0000 + index).to_string();
            intruders.probe("/.git", &caller(&address), i64::from(index) + 1);
        }
        assert_eq!(intruders.known.len(), MAX_INTRUDERS);
        assert!(intruders.known.contains_key(&thief.address));
    }
}
