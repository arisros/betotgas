use serde::{Deserialize, Serialize};

pub(crate) const CHANNEL: &str = "squadline";
/// For bytes of the app. The browser opens it, and says there whether lost ones are sent again.
pub(crate) const DATA_CHANNEL: &str = "squadline-data";
pub(crate) const VERSION: u32 = 1;
pub(crate) const MAX_MESSAGE: usize = 1024;

#[derive(Debug, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum ToMember<'a> {
    Hello {
        version: u32,
        slots: usize,
    },
    Slot {
        kind: &'a str,
        slot: usize,
        member: Option<&'a str>,
    },
    Speaking {
        member: &'a str,
        is_speaking: bool,
    },
    Bye {
        reason: &'a str,
    },
}

#[derive(Debug, PartialEq, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum FromMember {
    Mute {
        member: String,
        is_muted: bool,
    },
    #[serde(other)]
    Unknown,
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, from_str, from_value, to_value};

    use super::*;

    #[test]
    fn messages_match_the_fixtures_that_the_browser_reads_too() {
        let fixtures: Value = from_str(include_str!("../../../docs/voice-fixtures.json")).unwrap();
        assert_eq!(fixtures["version"], VERSION);
        assert_eq!(fixtures["channel"], CHANNEL);
        let sent = [
            ToMember::Hello {
                version: VERSION,
                slots: 4,
            },
            ToMember::Slot {
                kind: "audio",
                slot: 2,
                member: Some("galih"),
            },
            ToMember::Slot {
                kind: "audio",
                slot: 2,
                member: None,
            },
            ToMember::Speaking {
                member: "galih",
                is_speaking: true,
            },
            ToMember::Speaking {
                member: "galih",
                is_speaking: false,
            },
            ToMember::Bye { reason: "left" },
            ToMember::Bye { reason: "replaced" },
            ToMember::Bye { reason: "closed" },
        ];
        assert_eq!(to_value(sent).unwrap(), fixtures["toMember"]);
        let read: Vec<FromMember> = from_value(fixtures["fromMember"].clone()).unwrap();
        let mute = |is_muted| FromMember::Mute {
            member: "galih".into(),
            is_muted,
        };
        assert_eq!(read, [mute(true), mute(false), FromMember::Unknown]);
    }
}
