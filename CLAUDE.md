# Betot Gas

A motorbike touring game for phone browsers. Up to 10 friends ride the same road together, joined by a room code, with no login.

Several people and agents work here at once. Stay inside one area per branch, and change a contract before the code that depends on it.

## Areas

One ticket changes one area. Each area is a folder, so people do not meet in the same file.

| Path | Owns | Must not |
|---|---|---|
| `client/src/sim/road` | Road spline, `s`/`d` coordinates, surface grip | Import Three.js |
| `client/src/sim/ride` | Bike physics | Import Three.js, read the clock, use `Math.random` |
| `client/src/render` | Renderer, resolution, sky, light, fog, cameras | Know about features |
| `client/src/world` | Terrain, road surface, plants, props, rain, spray | Know about features |
| `client/src/bike` | One bike on screen: wheels, fork, lights, dashboard | Run physics |
| `client/src/rider` | The rider's body, clothes, poses and gestures | Run physics |
| `client/src/audio` | Every sound | Touch the DOM |
| `client/src/input` | Touch, keys and tilt, turned into a ride input | Run physics |
| `client/src/net` | WebSocket, binary codec, friend prediction | Touch the DOM |
| `client/src/content` | Loaded models and data files | Hold hand-edited GLB files |
| `client/src/features/<name>` | One feature: its logic, markup and styles | Import another feature |
| `client/src/game` | The ride loop, events, slots and shared styles | Import a feature |
| `server` | Rooms, relay, voices, static files, stored progress, the monitor (Rust, axum) | Simulate bikes |
| `models` | `.sculta` sources and the GLB build into `client/src/content/models` | |

## Adding a feature

Create `client/src/features/<name>/index.ts` with a default export that has `mount(game)`. It is found by itself, so there is no list to edit.

- Add elements to a place in `slots` from `game/shell.ts`, and keep the styles in the feature's own `style.css`.
- Put a button that comes and goes during the ride in `slots.hud`, which lies above the area for steering.
- Read `game.ride`, `game.input` and `game.friends`. Listen with `game.events.on` and `game.onFrame`.
- Read who is in the room from `game.roster`, who leads it from `game.leaderId`, who talks from `game.speaking` and who is connected to the voice from `game.inVoice`, and listen for `roster`, `speaking` and `inVoice`.
- Use the colours of `game/shell.css`: `--tank` only for the start button, the open throttle and progress, `--paper` for text and what is chosen, `--board` for routes and places, `--marking` only for warnings.
- Add a camera with `game.cameraViews`, a small button on the menu with `slots.corner`, a pause menu entry with `slots.pause`, a lobby entry with `slots.lobby`, a result after the finish with `slots.finish`, and a choice on the settings screen with `slots.settings` and `game/setting-rows.ts`.
- Set `isOffByDefault: true` while it is unfinished, and open the game with `?with=<name>` to try it.
- Keep a choice on the phone with `defineSetting` from `game/settings.ts`.
- Change the route with `chooseRoute` from `game/chosen-route.ts`, or `visitRoute` to follow a room. Both load the page again. `game/route-map.ts` draws the shape of a road. The leader of a room takes everyone along with `game.changeRoomRoute`.
- Put the rider on another bike with `game.switchBike`, once `game.models.looks` has it. The room hears about it by itself.
- Keep what the rider earned or built with `game.progress`, under the feature's own name. It follows the rider to a new phone.
- Take the rider off with `game.park`, which holds the bike where it stands, and put them back with `game.rideOn`. Name friends who walk around in `game.offBike`, and send a picture to the album with the `photo` event.
- Talk to the same feature on the other phones with `game.roomMessages`.
- If a feature needs something `Game` does not offer, change `Game` in its own pull request first.

## Contracts

- `Game` in `client/src/game/game.ts` is what features build on.
- Units are metres, seconds and radians. `s` is distance along the road, `d` is the offset from the centre line, positive to the right. The route runs from 0 to `road.length`, and the road itself from `road.start` (below 0) to `road.end`. A place on a fork is a far larger `s`, so compare places with `road.progress(s)` and move with `road.advance`, never by adding to `s`.
- Physics runs at a fixed 120 Hz.
- `Telemetry` in `client/src/sim/ride/telemetry.ts` is what the bike is doing. Sound, effects and displays read it, and only physics changes it.
- Bikes, routes and outfits are one file each in `client/src/content`, described by `client/src/content/catalog.ts` and `client/src/sim/road/route.ts`.
- The voice of a room is `docs/INTERCOM.md`, and both sides test against `docs/voice-fixtures.json`.
- The wire format is `docs/PROTOCOL.md`. Client and server both test against `docs/protocol-fixtures.json`.
- Model names, axes and triangle budgets are in the `sculta-model` skill.

A contract change goes in its own pull request, with both sides updated.

## Rules

- Never copy code, models, textures or text from another game. Outside assets need a licence that allows commercial use and a line in `CREDITS.md`.
- This repo is public. No IP addresses, proxy config, tokens or deploy manifests.
- Names explain the code. Comments are for a reason the code cannot show, one line at most.
- Conventional Commits: `type(scope): subject`, with the area as the scope.
- No AI attribution in commits, pull requests or files.

## Merging and deploying

- Every change reaches `main` through a pull request with green checks. Direct pushes are blocked.
- Only a maintainer merges, and the maintainers are in `.github/CODEOWNERS`. An agent opens the pull request, reports it and stops there, even if it has the rights to merge.
- Merging is the approval to deploy: the image built from `main` goes live by itself. Never deploy another branch or a local build.
- The menu and the pause menu show the release: its number goes up by one with every merge, next to the merge time and commit. A local build shows "Versi uji".
- Merge commits only, so branches stacked on each other stay valid. Update a branch by merging `main` into it, never by force pushing.
- Unfinished work may land on `main` if it is off by default.

## Run it

Build the client, then start the server and open <http://127.0.0.1:8080>:

```sh
(cd client && npm ci && npm run build) && (cd server && cargo run)
```

`npm run dev` in `client` adds hot reload, and `jumpTo(700)` in its console moves the bike to 700 m. `node scripts/bots.mjs ws://127.0.0.1:8080 ABC234 9` fills a room with nine bots.

`npm run phone` in `client` starts the game and its rooms for every phone on the same Wi-Fi and shows a QR code to scan. Add a query to open a route or feature, such as `npm run phone -- "?route=puncak"`. Use it on trusted networks only.

## Before a pull request

Run the checks for the area you changed. CI runs all of them.

- `client`: `npm run check`, which also checks the area borders, and `npm run build && npm run size` for the 9.8 MB first load
- A visual change: `npm run screenshots -- shots rain cockpit` in `client` for the scenes in `client/scripts/scenes.json`. CI takes all of them for every pull request.
- `server`: `cargo fmt --check && cargo clippy -- -D warnings && cargo test`
- `models`: `npm run build`

A change to ride feel or frame rate needs a test on a real phone. A desktop or headless browser does not count.

## Skills

`sculta-model` for 3D models, `bike-model` for motorbikes, `rider-outfit` for clothes, helmets and the rider's body, `road-route` for real roads, landmarks and famous buildings, `road-atmosphere` for plants, tea, mist and light, `threejs-graphics` for Three.js shaders, lighting, materials, textures, effects and rendering cost, `ride-feel` for physics and handling, `netcode` for multiplayer, `ui-design` for every screen, button, colour and text, `brand-logo` for the logo, app icons and loading pictures.
