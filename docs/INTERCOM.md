# Intercom

Riders in a room talk to each other. Every phone sends its voice once, to our server, and the server forwards it to the others.

```mermaid
sequenceDiagram
    participant Phone
    participant Server
    participant Friends
    Phone->>Server: join the room (WebSocket)
    Server->>Phone: welcome, with a voice pass
    Phone->>Server: POST /api/voice, with the pass and an offer
    Server->>Phone: answer
    Phone->>Server: voice (UDP, or TCP where UDP is blocked)
    Server->>Friends: the same voice, to at most 4 at once
```

## Why through the server

| | Through our server | Phone to phone |
|---|---|---|
| Upload in a room of 10 | 1 stream | 9 streams |
| Two phones behind the NAT of a mobile network | Works, both reach the server | Often fails without a relay |
| Riders see each other's address | No | Yes |
| Cost for us | A public UDP port and its traffic | None, until a relay is needed |

## Who is connected

Each phone tells the room that its voice is connected with the room message `intercom.connected`, when it changes and every 5 seconds. The lists of riders show a microphone beside those names.

## Talking

One press on the microphone button, or the T key, switches the microphone on. It stays on through the lobby and the ride until the rider presses again or leaves the room. The button is green while the others can hear the rider, and red with a struck microphone while muted. Everybody starts muted.

## When packets get lost

The server puts the packet before into each packet to a listener (RFC 2198), so a single lost one is heard from the next. The browser of the speaker cannot do this: it only knows what gets lost on the way to the server, not on the way to a friend with a bad signal. The speaker does not upload more. A browser that cannot read the repeats gets plain packets.

## Privacy

- The microphone is off until the rider first presses the button. It then stays open until they leave the room or the game is out of sight for a minute, because a browser can ask for permission each time it opens. Nothing is sent while the rider is muted or the game is out of sight, but the phone shows that the microphone is on.
- The server decrypts a voice to forward it, and never stores it.
- A pass belongs to one connection to a room. It ends when the rider leaves.
- The monitor shows who is connected, for how long, how long they spoke, and the delay and loss of the connection. It keeps that for 14 days, and never what was said.

## Running it

Voice is off until the server has an address for it. Without one, nothing about it shows in the game. The ride lane in `docs/PROTOCOL.md` uses the same port.

| Variable | Meaning |
|---|---|
| `BETOTGAS_VOICE_ADDRESS` | Address and port to listen on, for both UDP and TCP |
| `BETOTGAS_VOICE_PUBLIC_ADDRESS` | The address that phones use, when it is not the one above, such as behind a NAT or in a container |

The port has to be open to the internet for UDP and TCP. An HTTP proxy cannot carry it. If the port cannot be opened, the server says so and runs on without voice.

Anyone can open a TCP connection to it. One that does not belong to a rider within 5 seconds is closed, one address may have 64 of those, and 500 connections are the limit for all together. When all 500 are taken, a new one replaces the oldest of the address that holds the most, but never a rider's.

A browser gives a page the microphone only over https or on this computer.

## Measured

On a laptop, with made-up riders. Phones on mobile data are not measured yet.

| Check | Result |
|---|---|
| 10 rooms of 10, one talking in each | 14% of one core, 26 MB |
| One hour in a room of 10 (simulated) | No packet lost, memory flat at 17 MB |
| Data for a phone while one friend talks | About 48 kbit/s, of which 17 are the repeats |
| Sound the browser has to make up when 16% of the packets to the listener are lost | 3.8%, and 12.8% without the repeats |

## Code

- `server/squadline` and `server/squadline-core` forward the voices and know nothing about the game. They move to a repository of their own later.
- `client/src/features/intercom/squadline` is the browser side of the same library. The two share the messages in `docs/voice-fixtures.json`.
- `server/src/voice.rs` decides who may join.
