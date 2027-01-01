//! Puts the packet before into the next one (RFC 2198), so a phone that lost one still hears it.
//! The browser of the speaker cannot do this by itself, since it does not know what the listeners lose.

use str0m::media::Pt;

const MORE_FOLLOWS: u8 = 0x80;
const MAX_TIME_BACK: u32 = 0x3fff;
const MAX_LENGTH: usize = 0x3ff;

/// A packet that this listener should already have.
pub(crate) struct Earlier {
    pub time_back: u32,
    pub payload: Vec<u8>,
}

/// Nothing when the earlier packet does not fit, such as after a pause.
pub(crate) fn with_earlier(opus: Pt, earlier: &Earlier, payload: &[u8]) -> Option<Vec<u8>> {
    let length = earlier.payload.len();
    if earlier.time_back > MAX_TIME_BACK || length > MAX_LENGTH {
        return None;
    }
    let sizes = earlier.time_back << 10 | length as u32;
    let mut both = vec![*opus | MORE_FOLLOWS];
    both.extend_from_slice(&sizes.to_be_bytes()[1..]);
    both.push(*opus);
    both.extend_from_slice(&earlier.payload);
    both.extend_from_slice(payload);
    Some(both)
}

/// Takes the repeats out of the lines on which the phones speak, as the browser would upload everything twice.
pub(crate) fn only_for_listeners(answer: &str, red: Pt) -> String {
    let attributes = ["rtpmap", "fmtp", "rtcp-fb"].map(|name| format!("a={name}:{red} "));
    let number = red.to_string();
    let mut sections: Vec<Vec<&str>> = vec![vec![]];
    for line in answer.split_inclusive("\r\n") {
        if line.starts_with("m=") {
            sections.push(vec![]);
        }
        sections.last_mut().expect("starts with one").push(line);
    }
    let mut kept = String::with_capacity(answer.len());
    for section in sections {
        let is_speaking = section.iter().any(|line| line.trim_end() == "a=recvonly");
        for line in section {
            if is_speaking && line.starts_with("m=audio ") {
                let formats = line.trim_end().split(' ').enumerate();
                let others = formats.filter(|(place, format)| *place < 3 || *format != number);
                kept.push_str(&others.map(|(_, text)| text).collect::<Vec<_>>().join(" "));
                kept.push_str("\r\n");
            } else if !is_speaking || !attributes.iter().any(|name| line.starts_with(name)) {
                kept.push_str(line);
            }
        }
    }
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_earlier_packet_comes_first_with_its_age_and_length() {
        let earlier = Earlier {
            time_back: 1920,
            payload: vec![7, 7],
        };
        let both = with_earlier(Pt::from(111), &earlier, &[9]).unwrap();
        assert_eq!(both, [0xef, 0x1e, 0x00, 0x02, 0x6f, 7, 7, 9]);
    }

    #[test]
    fn a_packet_from_before_a_pause_is_not_repeated() {
        let earlier = Earlier {
            time_back: MAX_TIME_BACK + 1,
            payload: vec![7],
        };
        assert_eq!(with_earlier(Pt::from(111), &earlier, &[9]), None);
    }

    #[test]
    fn only_the_speaking_line_loses_the_repeats() {
        let line = |direction: &str| {
            format!(
                "m=audio 9 UDP/TLS/RTP/SAVPF 63 111\r\na=rtpmap:63 red/48000/2\r\na=fmtp:63 111/111\r\na=rtpmap:111 opus/48000/2\r\na={direction}\r\n"
            )
        };
        let answer = format!("v=0\r\n{}{}", line("recvonly"), line("sendonly"));
        let spoken =
            "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=recvonly\r\n";
        assert_eq!(
            only_for_listeners(&answer, Pt::from(63)),
            format!("v=0\r\n{spoken}{}", line("sendonly"))
        );
    }
}
