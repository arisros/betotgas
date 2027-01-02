# Wire protocol, version 4

One WebSocket per player at `/ws/{code}`. Control messages are JSON text frames. Ride state is binary, little-endian, and travels over the ride lane where there is one.

A room code is 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. A room holds 10 players and disappears when the last one leaves, or 2 minutes after its leader lost the connection if nobody is there by then.

## Control messages

| From | Message | Meaning |
|---|---|---|
| Client | `{"type":"join","version":4,"route":"bukit-kopi","phone":"5d0c9a7be1f24c6688a1b03f","name":"Aris","color":"#d8342b","bike":"matic","outfit":"touring","plate":"D 1 KOPI","body":"male","helmet":"classic","build":"tall","helmetStyle":"plain","helmetColor":"#23262a","visorColor":"#c9962e","skinColor":"#8c6650"}` | Must be the first frame, within 5 seconds. After that the socket closes without a `rejected`, and the client may try again |
| Server | `{"type":"welcome","id":3,"route":"bukit-kopi","voice":"5f0c..."}` | Your player id, 0 to 9, the route of the room, and a pass for its voice. `voice` is missing when the server has none, see `docs/INTERCOM.md` |
| Client | `{"type":"profile","name":"Aris","color":"#33363b","bike":"kilat","outfit":"touring","plate":"D 1 KOPI"}` | The rider changed their bike or clothes. It has the same fields as `join`, without `version`, `route` and `phone`, and replaces all of them |
| Client | `{"type":"route","route":"puncak"}` | Takes the whole room to another route. Ignored unless the sender is the `leader` of the last roster |
| Client | `{"type":"leave"}` | The rider leaves for good. Without it the server takes the end of the connection for a lost signal or a page that loads again |
| Server | `{"type":"roster","route":"bukit-kopi","leader":{"id":3,"isStandIn":false},"players":[{"id":3,"name":"Aris","color":"#d8342b","bike":"matic","outfit":"touring","plate":"D 1 KOPI","body":"male","helmet":"classic","build":"tall","helmetStyle":"plain","helmetColor":"#23262a","visorColor":"#c9962e","skinColor":"#8c6650"}]}` | The route, who leads and the full list, sent on every change. A client on another route joins again on this one |
| Client | `{"type":"message","name":"photo.countdown","data":{"seconds":3}}` | Any small data for the same feature on the other phones |
| Server | `{"type":"message","from":3,"name":"photo.countdown","data":{"seconds":3}}` | The same message, sent to everyone except the sender |
| Server | `{"type":"rejected","reason":"full"}` | `full`, `version` or `invalid`, then the socket closes |

`name` is 1 to 12 characters after trimming. `plate` is up to 12 characters and can be empty. `color` is `#rrggbb`. `route`, `bike` and `outfit` are ids of 1 to 24 characters from `a-z`, `0-9` and `-`. A client that does not know an id uses its first bike or outfit.

`body`, `helmet` and `build` are ids too, and each can be empty or missing. The server sends a missing one as empty. Without a known `body` or `helmet` the rider wears what the outfit comes with, and without a known `build` they have the typical one.

`helmetColor` and `visorColor` are `#rrggbb`, and each can be empty or missing too. An empty one keeps the colour of the helmet's model. `helmetStyle` is an id that can be empty or missing: `plain` gives the whole helmet one colour, and anything else keeps its stripes in the rider's `color`.

`skinColor` is `#rrggbb` and can be empty or missing. An empty one is the usual skin.

A new route makes the server forget every ride state, because those places are on the old road.

`leader` is the rider who may start the ride and change the route. The first rider of a room leads it. When their connection is lost the rider who has been there the longest stands in, which is `isStandIn`, and a join with the same `phone` within 2 minutes gives the lead back. After that, or when the leader sends `leave`, the lead passes on for good.

`phone` is a random id that the phone keeps to itself, and the server never passes it on. A join with the `phone` of a rider who is already in the room replaces that rider, since their old connection is lost. The others get a roster without the rider and then one with them. It can be empty or missing, and then nobody is replaced.

A message name is 1 to 32 characters from `a-z`, `0-9`, `-` and `.`, and starts with the name of its feature. A message can be lost when a phone is too slow to keep up, and the server does not check its data.

## Ride state, client to server, 20 bytes

Sent 10 times per second.

| Offset | Type | Field |
|---|---|---|
| 0 | u8 | Message type, `1` |
| 1 | u8 | Flags: 1 brake, 2 horn, 4 crashed, 8 paused, 16 standing, 32 on the fork |
| 2 | u16 | Sequence, wraps. It counts intervals of 100 ms, also those in which nothing was sent |
| 4 | u32 | `s` in centimetres |
| 8 | i16 | `d` in centimetres |
| 10 | i16 | Heading relative to the road, milliradians |
| 12 | u16 | Speed, centimetres per second |
| 14 | i16 | Lean, milliradians, positive to the right |
| 16 | u8 | Front wheel height, 200 steps per radian |
| 17 | i8 | Steering, -127 full left to 127 full right |
| 18 | u8 | Gesture, 0 for none |
| 19 | u8 | Engine speed, 0 idle to 255 at the limiter |

Some routes have a fork, a second way that leaves the road at metre `at` and comes back at metre `rejoin`. A rider on it sets flag 32 and sends as `s` the matching place on the stretch it cuts off: `at + t / forkLength * (rejoin - at)`, where `t` is the metres ridden along the fork. `d` and `speed` are as ridden. A client without the fork ignores the flag and draws the friend on the road, so the version stays 3. The server relays the flag as it is.

## Snapshot, server to client, 6 + 20n bytes

Sent every 100 ms if any state changed. It includes the receiver, who ignores their own entry.

| Offset | Type | Field |
|---|---|---|
| 0 | u8 | Message type, `2` |
| 1 | u8 | Player count `n` |
| 2 | u32 | Server time in milliseconds, wraps |
| 6 + 20i | u8 | Player id |
| 7 + 20i | 19 bytes | Bytes 1 to 19 of that player's last ride state |

## Ride lane

A WebSocket holds everything back until a lost packet has been sent again. The ride lane is a second way for ride states and snapshots, over UDP, where a lost one is simply skipped. It works without the intercom and needs no microphone.

```mermaid
sequenceDiagram
    participant Phone
    participant Server
    Server->>Phone: welcome, with a voice pass (WebSocket)
    Phone->>Server: POST /api/ride, with the pass and an offer
    Server->>Phone: answer
    Phone->>Server: ride states (ride lane and WebSocket)
    Server->>Phone: snapshots (ride lane and WebSocket)
    Note over Phone: a snapshot came over the lane
    Phone->>Server: ride states (ride lane only)
    Server->>Phone: snapshots (ride lane only)
```

- The phone sends the pass as `Authorization: Bearer <pass>` and opens a data channel with the label `squadline-data`, unordered and with 0 retransmits. The lane uses the port of the voice server, and there is none without it.
- The frames are the same as on the WebSocket, one in each message.
- The phone also sends its states over the WebSocket until a snapshot has come over the lane within the last second, and one every 5 seconds after that, because the server closes a silent socket.
- The server sends snapshots over each way on which a state came within the last second, and over the WebSocket when there is none.
- A state or snapshot can come twice or late. Both sides ignore a state whose sequence is not newer than the last one.
- A client or server without the lane works with one that has it, so the version stays 3.

## Limits

The server closes a socket that sends a frame over 1024 bytes, more than 30 frames per second, or nothing for 30 seconds.
