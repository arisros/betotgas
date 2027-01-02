use serde::{Deserialize, Serialize};

pub const PROTOCOL_VERSION: u32 = 4;
pub const ROOM_CODE_LENGTH: usize = 6;
pub const RIDE_STATE_BYTES: usize = 20;
pub const ROOM_CODE_ALPHABET: &str = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const RIDE_STATE_TYPE: u8 = 1;
const SNAPSHOT_TYPE: u8 = 2;
const MAX_NAME_CHARS: usize = 12;
const MAX_ID_LENGTH: usize = 24;
const MAX_MESSAGE_NAME_LENGTH: usize = 32;

/// A ride state without its type byte, relayed exactly as the rider sent it.
pub type RelayedState = [u8; RIDE_STATE_BYTES - 1];

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum ClientMessage {
    Join {
        route: String,
        /// Missing in an older client.
        #[serde(default)]
        phone: String,
        #[serde(flatten)]
        profile: Box<Profile>,
    },
    Message {
        name: String,
        data: serde_json::Value,
    },
    Profile(Box<Profile>),
    Route {
        route: String,
    },
    Leave,
}

/// What a rider can send as text once they are in the room.
#[derive(Debug, PartialEq)]
pub enum RoomRequest {
    Relay(RoomMessage),
    ChangeProfile(Box<Profile>),
    ChangeRoute(String),
    Leave,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RejectReason {
    Full,
    Version,
    Invalid,
}

impl RejectReason {
    pub const fn name(self) -> &'static str {
        match self {
            Self::Full => "full",
            Self::Version => "version",
            Self::Invalid => "invalid",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct RosterEntry {
    pub id: u8,
    #[serde(flatten)]
    pub profile: Profile,
}

/// Who may start the ride and change the route.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Leader {
    pub id: u8,
    /// Only until the leader of the room is back.
    #[serde(rename = "isStandIn")]
    pub is_stand_in: bool,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum ServerMessage<'a> {
    Welcome {
        id: u8,
        route: &'a str,
        /// Opens the voice of the room. Missing when this server has none.
        #[serde(skip_serializing_if = "Option::is_none")]
        voice: Option<&'a str>,
    },
    Roster {
        route: &'a str,
        leader: Leader,
        players: &'a [RosterEntry],
    },
    Message {
        from: u8,
        name: &'a str,
        data: &'a serde_json::Value,
    },
    Rejected {
        reason: RejectReason,
    },
}

impl ServerMessage<'_> {
    pub fn to_json(&self) -> String {
        serde_json::to_string(self).expect("server messages always serialize")
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Profile {
    pub name: String,
    pub color: String,
    pub bike: String,
    pub outfit: String,
    pub plate: String,
    /// Empty when the rider did not choose, which is also what an older client sends.
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub helmet: String,
    #[serde(default)]
    pub build: String,
    #[serde(default, rename = "helmetStyle")]
    pub helmet_style: String,
    #[serde(default, rename = "helmetColor")]
    pub helmet_color: String,
    #[serde(default, rename = "visorColor")]
    pub visor_color: String,
    #[serde(default, rename = "skinColor")]
    pub skin_color: String,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Join {
    pub route: String,
    /// Random and only known to the phone, so a new connection can take the place of its old one. It can be empty.
    pub phone: String,
    pub profile: Profile,
}

#[derive(Debug, PartialEq)]
pub struct RoomMessage {
    pub name: String,
    pub data: serde_json::Value,
}

pub fn parse_join(text: &str) -> Result<Join, RejectReason> {
    // An older client lacks the newer fields, so its version is read before anything else.
    let message: serde_json::Value =
        serde_json::from_str(text).map_err(|_| RejectReason::Invalid)?;
    if message["type"] == "join" && message["version"] != PROTOCOL_VERSION {
        return Err(RejectReason::Version);
    }
    let Ok(ClientMessage::Join {
        route,
        phone,
        profile,
    }) = serde_json::from_value(message)
    else {
        return Err(RejectReason::Invalid);
    };
    match checked(*profile) {
        Some(profile) if is_id(&route) && (phone.is_empty() || is_id(&phone)) => Ok(Join {
            route,
            phone,
            profile,
        }),
        _ => Err(RejectReason::Invalid),
    }
}

/// Trims what the rider typed. None when a field is not allowed.
fn checked(mut profile: Profile) -> Option<Profile> {
    profile.name = profile.name.trim().to_owned();
    profile.plate = profile.plate.trim().to_owned();
    profile.color.make_ascii_lowercase();
    let is_valid = !profile.name.is_empty()
        && is_short_text(&profile.name)
        && is_short_text(&profile.plate)
        && is_hex_color(&profile.color)
        && is_id(&profile.bike)
        && is_id(&profile.outfit)
        && [
            &profile.body,
            &profile.helmet,
            &profile.build,
            &profile.helmet_style,
        ]
        .into_iter()
        .all(|id| id.is_empty() || is_id(id))
        && [
            &profile.helmet_color,
            &profile.visor_color,
            &profile.skin_color,
        ]
        .into_iter()
        .all(|color| color.is_empty() || is_hex_color(color));
    is_valid.then_some(profile)
}

pub fn parse_room_request(text: &str) -> Option<RoomRequest> {
    match serde_json::from_str(text).ok()? {
        ClientMessage::Message { name, data } if is_message_name(&name) => {
            Some(RoomRequest::Relay(RoomMessage { name, data }))
        }
        ClientMessage::Profile(profile) => {
            checked(*profile).map(|profile| RoomRequest::ChangeProfile(Box::new(profile)))
        }
        ClientMessage::Route { route } if is_id(&route) => Some(RoomRequest::ChangeRoute(route)),
        ClientMessage::Leave => Some(RoomRequest::Leave),
        _ => None,
    }
}

pub fn is_short_text(text: &str) -> bool {
    text.chars().count() <= MAX_NAME_CHARS && !text.chars().any(char::is_control)
}

pub fn is_id(text: &str) -> bool {
    (1..=MAX_ID_LENGTH).contains(&text.len())
        && text
            .bytes()
            .all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'-'))
}

fn is_message_name(text: &str) -> bool {
    (1..=MAX_MESSAGE_NAME_LENGTH).contains(&text.len())
        && text
            .bytes()
            .all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.'))
}

fn is_hex_color(color: &str) -> bool {
    color.len() == 7
        && color.starts_with('#')
        && color[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
}

pub fn is_room_code(code: &str) -> bool {
    code.len() == ROOM_CODE_LENGTH && code.chars().all(|c| ROOM_CODE_ALPHABET.contains(c))
}

pub fn parse_ride_state(frame: &[u8]) -> Option<RelayedState> {
    match frame.split_first() {
        Some((&RIDE_STATE_TYPE, state)) => state.try_into().ok(),
        _ => None,
    }
}

/// States can overtake each other when a phone sends them on two ways.
pub fn is_newer_state(state: &RelayedState, latest: &RelayedState) -> bool {
    let sequence = |state: &RelayedState| u16::from_le_bytes([state[1], state[2]]);
    let ahead = sequence(state).wrapping_sub(sequence(latest));
    ahead > 0 && ahead < 0x8000
}

pub fn encode_snapshot(server_milliseconds: u32, states: &[(u8, RelayedState)]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(6 + states.len() * RIDE_STATE_BYTES);
    frame.push(SNAPSHOT_TYPE);
    frame.push(states.len() as u8);
    frame.extend_from_slice(&server_milliseconds.to_le_bytes());
    for (player_id, state) in states {
        frame.push(*player_id);
        frame.extend_from_slice(state);
    }
    frame
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture_bytes(message: &str) -> Vec<u8> {
        let fixtures: serde_json::Value =
            serde_json::from_str(include_str!("../../docs/protocol-fixtures.json")).unwrap();
        let hex = fixtures[message]["hex"].as_str().unwrap();
        (0..hex.len())
            .step_by(2)
            .map(|index| u8::from_str_radix(&hex[index..index + 2], 16).unwrap())
            .collect()
    }

    #[test]
    fn snapshot_matches_the_shared_fixture() {
        let state = parse_ride_state(&fixture_bytes("rideState")).unwrap();
        assert_eq!(
            encode_snapshot(1000, &[(3, state)]),
            fixture_bytes("snapshot")
        );
    }

    #[test]
    fn rejects_ride_states_with_the_wrong_type_or_length() {
        let mut frame = fixture_bytes("rideState");
        assert!(parse_ride_state(&frame[..19]).is_none());
        assert!(parse_ride_state(&[]).is_none());
        frame[0] = 9;
        assert!(parse_ride_state(&frame).is_none());
    }

    fn join_with(field: &str, value: serde_json::Value) -> Result<Join, RejectReason> {
        let mut message = serde_json::json!({
            "type": "join", "version": PROTOCOL_VERSION, "route": "bukit-kopi", "name": " Aris ",
            "color": "#D8342B", "bike": "matic", "outfit": "touring", "plate": "D 1 KOPI",
        });
        message[field] = value;
        parse_join(&message.to_string())
    }

    #[test]
    fn join_is_trimmed_and_checked() {
        let join = join_with("plate", "D 1 KOPI".into()).unwrap();
        assert_eq!(join.route, "bukit-kopi");
        assert_eq!(join.profile.name, "Aris");
        assert_eq!(join.profile.color, "#d8342b");
        assert!(join_with("plate", "".into()).is_ok());
        for (field, value) in [
            ("name", " "),
            ("name", "thirteen char"),
            ("color", "red"),
            ("bike", "../secret"),
            ("outfit", ""),
            ("route", "Bukit Kopi"),
            ("plate", "D\n1"),
            ("body", "Male"),
            ("helmet", "../secret"),
            ("build", "very tall"),
            ("helmetStyle", "Plain!"),
            ("helmetColor", "white"),
            ("visorColor", "#12345"),
            ("skinColor", "brown"),
        ] {
            assert_eq!(join_with(field, value.into()), Err(RejectReason::Invalid));
        }
        assert_eq!(parse_join("not json"), Err(RejectReason::Invalid));
    }

    #[test]
    fn choices_of_the_rider_are_relayed_and_can_be_missing() {
        assert_eq!(join_with("plate", "".into()).unwrap().profile.helmet, "");
        let mut profile = join_with("helmet", "classic".into()).unwrap().profile;
        profile.build = "tall".into();
        profile.helmet_style = "plain".into();
        profile.visor_color = "#c9962e".into();
        profile.skin_color = "#8c6650".into();
        let roster = ServerMessage::Roster {
            route: "bukit-kopi",
            leader: Leader {
                id: 1,
                is_stand_in: true,
            },
            players: &[RosterEntry { id: 1, profile }],
        }
        .to_json();
        assert!(roster.contains(r#""leader":{"id":1,"isStandIn":true}"#));
        assert!(roster.contains(r#""body":"","helmet":"classic","build":"tall""#));
        assert!(
            roster.contains(r##""helmetStyle":"plain","helmetColor":"","visorColor":"#c9962e""##)
        );
        assert!(roster.contains(r##""skinColor":"#8c6650""##));
    }

    #[test]
    fn an_older_client_is_told_to_update() {
        let old = r##"{"type":"join","version":1,"name":"A","color":"#d8342b"}"##;
        assert_eq!(parse_join(old), Err(RejectReason::Version));
        assert_eq!(join_with("version", 2.into()), Err(RejectReason::Version));
    }

    #[test]
    fn room_messages_need_a_plain_name() {
        let message = parse_room_request(r#"{"type":"message","name":"photo.start","data":3}"#);
        assert!(matches!(message, Some(RoomRequest::Relay(message)) if message.data == 3));
        for text in [
            r#"{"type":"message","name":"Photo Start","data":3}"#,
            r#"{"type":"message","name":"","data":3}"#,
            r#"{"type":"join"}"#,
            "not json",
        ] {
            assert!(parse_room_request(text).is_none());
        }
    }

    #[test]
    fn a_new_profile_or_route_is_checked_like_a_join() {
        let profile_on = |bike: &str| {
            let message = serde_json::json!({
                "type": "profile", "name": " Aris ", "color": "#D8342B", "bike": bike,
                "outfit": "touring", "plate": "",
            });
            parse_room_request(&message.to_string())
        };
        let Some(RoomRequest::ChangeProfile(profile)) = profile_on("kilat") else {
            panic!("a valid profile is accepted");
        };
        assert_eq!(
            (profile.name.as_str(), profile.color.as_str()),
            ("Aris", "#d8342b")
        );
        assert!(profile_on("../secret").is_none());
        assert_eq!(
            parse_room_request(r#"{"type":"route","route":"puncak"}"#),
            Some(RoomRequest::ChangeRoute("puncak".into()))
        );
        assert!(parse_room_request(r#"{"type":"route","route":"Puncak Pass"}"#).is_none());
    }

    #[test]
    fn room_codes_skip_lookalike_characters() {
        assert!(is_room_code("ABC234"));
        assert!(!is_room_code("ABC10O"));
        assert!(!is_room_code("abc234"));
        assert!(!is_room_code("ABC23"));
    }
}
