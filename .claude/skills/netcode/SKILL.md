---
name: netcode
description: Work on Betot Gas multiplayer, including rooms, the WebSocket server, the binary protocol, friend prediction, reconnects and bots. Use for lag, jumping or missing friends, room problems, or any wire format change.
---

# Netcode

Each phone simulates its own bike and reports it. The server relays states and never simulates. Friends are drawn by predicting along the road.

## Changing the wire format

1. Edit `docs/PROTOCOL.md` and `docs/protocol-fixtures.json` first.
2. Update the client codec and the server codec in the same pull request.
3. Raise the version if an older client would misread the new format.

## Two ways for ride states

States and snapshots go over the ride lane, which is a WebRTC data channel, and fall back to the WebSocket by themselves. `client/src/net/ride-lane.ts` and `take_state` in `server/src/rooms.rs` decide which. Test a change with the lane, without it, and with a lane that stops in the middle of a ride.

## Friend prediction

- Advance `s` by speed since the last snapshot, for 700 ms at most, then hold still.
- When a snapshot disagrees with the prediction, blend the error away over about 160 ms. Jump only if it is over 16 m.
- Ignore a state whose sequence is older than the last one, allowing for wraparound.

## Testing

- `cargo test` covers rooms, limits and the codec.
- `node scripts/bots.mjs <ws address> <room code> 9` in `client` fills a room and reports the longest gap between snapshots.
- Test with 10 players and with a connection that drops and returns.
- Every value from the network is untrusted. Check its range before using it.
