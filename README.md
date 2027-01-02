<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="client/public/logo.svg">
    <img src="docs/images/logo-on-light.svg" alt="Betot Gas" width="420">
  </picture>
</h1>

<p align="center">
  A motorbike touring game for phone browsers.<br>
  Ride misty Indonesian roads with friends, up to 10 in a room. No install and no login.
</p>

<p align="center">
  <a href="https://betotgas.arisjirat.com"><b>Play now</b></a> ·
  <a href="#controls">Controls</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://betotgas.arisjirat.com"><img src="docs/images/puncak-hairpin.webp" alt="A rider in a red jacket leans into a bend between the tea fields of Puncak" width="844"></a>
</p>

<table align="center">
  <tr>
    <td align="center"><img src="docs/images/batu-gate.webp" alt="The welcome gate of Batu over the road" width="410"><br>Into Batu</td>
    <td align="center"><img src="docs/images/puncak-tea-estate.webp" alt="The road past the Gunung Mas tea estate" width="410"><br>Gunung Mas, Puncak</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/cockpit.webp" alt="The road seen over the handlebar, with a dial and two mirrors" width="410"><br>Cockpit camera</td>
    <td align="center"><img src="docs/images/rain.webp" alt="Low sun on a wet road in the rain" width="410"><br>Rain on Bukit Kopi</td>
  </tr>
</table>

## What you can do

- **Tour together.** Share a room code and up to 10 riders are on the same road.
- **Ride seven routes.** Puncak, Gunung Lawu, Baduy, Pujon to Batu, Pujon to Coban Rondo and Ngantang to Selorejo follow parts of real roads. Bukit Kopi is made up.
- **Pick from nine rides.** Scooters, clutch bikes, a chopper and even a bicycle, with your own rider and outfit.
- **Mind the road.** Potholes, gravel, rain and traffic are waiting, and the brakes fade on a long way down.

## Controls

| | Phone | Keyboard |
|---|---|---|
| Throttle | Hold Gas for full, slide down to ease off | Up or W (full) |
| Front brake | Depan | Down or S (both brakes) |
| Rear brake | Belakang | Space |
| Steer | Drag on the left half, or tilt the phone (set it in the pause menu) | Left and right, or A and D |
| Wheelie on a scooter | Hold Angkat, tap it to balance, let go to come down | Left Shift with the throttle open |
| Wheelie on a bike with a clutch | Hold Kopling and Gas until the engine is loud, let Kopling go, then balance with Gas and Belakang: slide down or the front goes over | The same with Left Shift, Up and Space |
| Shift gears by hand, on a bike with a clutch | Set Gigi motor kopling to Manual in the settings, then Naik and Turun. Tap Gas on the way down to match the revs | E up, Q down |
| Stand on the pegs | Berdiri | F |
| Push backwards with the feet | Stop, then hold Mundur | Stop, then hold R |
| Cockpit camera | Handlebar icon | C |
| Horn | Horn icon | H |
| Talk to the room, or mute | Microphone icon | T |

The front brake stops you fastest, but a full squeeze while leaning in the rain puts you on the ground.

## Run it

You need Node.js 22 and Rust 1.95 or newer.

```sh
(cd client && npm ci && npm run build)
(cd server && cargo run)
```

Open <http://127.0.0.1:8080>. To fill a room with bots, run `node scripts/bots.mjs ws://127.0.0.1:8080 ABC234 9` in `client`.

## How it works

```mermaid
flowchart TB
    input[Touch or tilt] --> physics[Bike physics, 120 Hz]
    physics --> scene[Three.js scene]
    physics -->|16 bytes, 10 times a second| server[Rust server: rooms in memory]
    server -->|snapshot of the room| prediction[Friend prediction]
    prediction --> scene
```

- `client`: TypeScript and Three.js. Plants, sky, road textures and sounds are generated in code.
- `server`: one Rust binary that serves the game and relays rooms.
- `models`: the bike, rider and buildings, written in [Sculta](https://github.com/wrong-nebula/sculta) and built to GLB without a GPU.

See [CONTRIBUTING.md](CONTRIBUTING.md) to help, [docs/PLAN.md](docs/PLAN.md) for what is next and [docs/PROTOCOL.md](docs/PROTOCOL.md) for the wire format.

## Privacy

The server keeps your rider name, IP address, game errors and how well each voice call connected for 14 days, and a random visitor number, device, city, country and rides for 400 days. Addresses that probe for security holes are kept for 90 days after the last try.

## Licence

MIT. See [CREDITS.md](CREDITS.md) for outside work.
