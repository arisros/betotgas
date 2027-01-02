use std::{
    convert::Infallible,
    net::{IpAddr, Ipv4Addr, SocketAddr},
};

use axum::{
    extract::{ConnectInfo, FromRequestParts},
    http::{HeaderMap, HeaderName, header, request::Parts},
};
use serde::Serialize;

use crate::monitor::Monitor;

const MAX_PLACE_CHARS: usize = 40;
/// The first match wins, so a system comes before the ones its name also mentions.
const DEVICES: [(&str, &str); 7] = [
    ("iPhone", "iPhone"),
    ("iPad", "iPad"),
    ("Android", "Android"),
    ("Windows", "Windows"),
    ("Macintosh", "Mac"),
    ("CrOS", "ChromeOS"),
    ("Linux", "Linux"),
];

/// Headers a proxy in front always writes. Without such a proxy, leave them out, since anyone can send them.
#[derive(Clone, Default)]
pub struct CallerHeaders {
    pub address: Option<HeaderName>,
    pub city: Option<HeaderName>,
    pub country: Option<HeaderName>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CallerDetails {
    pub address: IpAddr,
    pub device: &'static str,
    pub city: String,
    pub country: String,
}

impl CallerDetails {
    fn read(headers: &HeaderMap, names: &CallerHeaders, peer: IpAddr) -> Self {
        let place = |name: &Option<HeaderName>| {
            let value = name.as_ref().and_then(|name| headers.get(name));
            value
                .map(|value| {
                    String::from_utf8_lossy(value.as_bytes())
                        .chars()
                        .filter(|letter| !letter.is_control())
                        .take(MAX_PLACE_CHARS)
                        .collect()
                })
                .unwrap_or_default()
        };
        let agent = headers
            .get(header::USER_AGENT)
            .and_then(|agent| agent.to_str().ok())
            .unwrap_or_default();
        Self {
            address: client_address(headers, names.address.as_ref(), peer),
            device: DEVICES
                .iter()
                .find(|(part, _)| agent.contains(part))
                .map_or("Other", |(_, device)| device),
            city: place(&names.city),
            country: place(&names.country),
        }
    }
}

impl<S: Send + Sync> FromRequestParts<S> for CallerDetails {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Infallible> {
        let unknown = CallerHeaders::default();
        let names = parts
            .extensions
            .get::<Monitor>()
            .map_or(&unknown, Monitor::caller_headers);
        Ok(Self::read(&parts.headers, names, peer_of(parts)))
    }
}

pub fn peer_of(parts: &Parts) -> IpAddr {
    parts
        .extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map_or(Ipv4Addr::UNSPECIFIED.into(), |ConnectInfo(peer)| peer.ip())
}

/// A proxy adds the address it saw at the end of a list, and anything before that came from the caller.
pub fn client_address(headers: &HeaderMap, name: Option<&HeaderName>, peer: IpAddr) -> IpAddr {
    name.and_then(|name| headers.get_all(name).iter().next_back())
        .and_then(|value| value.to_str().ok()?.rsplit(',').next()?.trim().parse().ok())
        .unwrap_or(peer)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PEER: IpAddr = IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1));

    #[test]
    fn a_caller_cannot_choose_its_own_address() {
        let name = HeaderName::from_static("x-forwarded-for");
        let mut headers = HeaderMap::new();
        headers.insert(&name, "1.1.1.1, 203.0.113.7".parse().unwrap());
        assert_eq!(client_address(&headers, None, PEER), PEER);
        assert_eq!(
            client_address(&headers, Some(&name), PEER),
            "203.0.113.7".parse::<IpAddr>().unwrap()
        );
        headers.insert(&name, "nonsense".parse().unwrap());
        assert_eq!(client_address(&headers, Some(&name), PEER), PEER);
    }

    #[test]
    fn a_place_is_read_only_from_a_header_that_was_configured() {
        let mut headers = HeaderMap::new();
        headers.insert("x-city", "Bandung".parse().unwrap());
        let agent = "Mozilla/5.0 (Linux; Android 15; Pixel 9)";
        headers.insert(header::USER_AGENT, agent.parse().unwrap());
        let ignored = CallerDetails::read(&headers, &CallerHeaders::default(), PEER);
        assert_eq!((&*ignored.city, ignored.device), ("", "Android"));
        let names = CallerHeaders {
            city: Some(HeaderName::from_static("x-city")),
            ..CallerHeaders::default()
        };
        assert_eq!(CallerDetails::read(&headers, &names, PEER).city, "Bandung");
    }
}
