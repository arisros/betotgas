---
name: road-route
description: Add a real Indonesian touring road to Betot Gas or change one, including its shape, stops, landmarks and famous buildings such as a mosque or a gate. Use for "add Sitinjau Lauik", "make the road like the real one", "what is the iconic bend here", "put the mosque beside the road", or a wrong place on the map. Read the road-atmosphere skill for plants, tea and mist, and the sculta-model skill for a building's model.
---

# Routes from real roads

A route is one small file in `client/src/content/routes`, plus a generated shape. It is found by itself. The fields are in `client/src/sim/road/route.ts`.

## Where facts may come from

| Need | Source | Rule |
|---|---|---|
| Road line, place names, building outlines | OpenStreetMap | ODbL. Set `credit` and keep the row in `CREDITS.md` |
| Heights | NASA SRTM | Public domain |
| What a place looks like | Photos | Only to look at. Keep them in a temporary folder, never in the repository |
| Google Maps, Street View | None | Never trace or copy data from them |

Do not invent a fact. Say in the pull request which places are measured and which are placed by hand.

## Steps

1. **Choose 3 to 5 km** with the bends people know. Ask which section matters before importing.
2. **Import the shape:** `npm run import-route -- <id> <lat,lon> <lat,lon> <first metre> <metres>` in `client`. It writes `routes/shapes/<id>.ts` with the bends, heights and banks. Never edit that file by hand.
3. **Check that the road does not meet itself.** The drawn banks are 25 m wide, so two parts closer than 50 m overlap.
4. **Write `routes/<id>.ts`** with stops, rain and landmarks.
5. **Look at it:** `npm run look -- <folder> <id> 100 700 1500`. Add `--clean` to hide the buttons.
6. **Show the pictures** to the person who asked before opening a pull request.

## A race track

`npm run import-circuit -- <id> <OpenStreetMap way> <first metre>` in `client` imports a closed way and makes the lap end right behind its start. The route sets `circuit: { halfWidth }`, and `client/src/world/circuit.ts` draws the kerbs, fences and stands. Offsets in that file are real metres from the centre line.

## Landmarks

- Find named places near the road with the Overpass API, then project each one onto the road to get its `s` and side. The highest point of the route should agree with the name of the pass.
- A bend without a known name may be named after its shape, such as "Letter S". Say that the name is ours, and use the riders' own name once someone knows it.
- Keep names under about 18 letters, or the map wraps them.
- Put `s` where the rider is beside the place, not where it comes into view.

## Stops

Every route gets a plaza at each end, and road beyond both ends that bends out of sight. Keep stops on the left at least 30 m away from metre 6 and from the end of the route.

A stop makes a flat place with a warung. Three or more stops in a row, each at most 12 m after the last, become rice, tea or a village. For a row of warungs use 13 m.

To put another stall there, name its model with `stall: "lapak_sate"`. Any `lapak_*` file works, and only a route that uses it downloads it. `guidePosts: true` puts black and white posts along the valley.

## Places to rest

`photoSpots: [{ name: "Kali Konto", s: 366, side: -1, sight: { s: 402, d: -48, height: -7 } }]` makes a place to rest at a view: a lot 42 m long with a bench and a fence, a brown sign about 100 m before it and a wooden board with its name. Choose places for what riders see there, such as a river, rice or a lake. `sight` is that thing, and every camera of the rest is aimed at it. No tall plant grows before it, and `paddies` go on behind the lot.

A `warung` or `lapak_sate` in `stops`, 14 m from the middle of the view and on the same side, stands back on the lot and serves coffee. Riders take their helmets off only there. Keep every other stop 20 m away, and the lot off the inside of a tight bend. Look at it from all cameras before a pull request, as a tree or a gate can stand in the way.

## Gravel

`gravel: [{ s: 610, d: -2.2, length: 7, width: 1.6 }]` spreads loose stones on the tarmac. Put it where trucks and rain leave it: the inside of a bend, or in front of a stall. Keep it out of the wet zone, and leave at least 0.8 m of the rider's own lane free. A test checks both.

The rail opens by itself in front of plazas, lonely stops, villages and large buildings, and a bike can pull onto the forecourt. It stays along rice and tea, and in front of a building across a drop. `sim/road/roadside.ts` decides this.

## A famous building

```ts
buildings: [{
  model: "masjid_attaawun", s: 783, d: 45, turn: -0.35, height: 4.5, radius: 28,
  sign: ["MASJID ATTA'AWUN", "Cisarua, Puncak"],
}],
```

1. **Measure first.** Take the outline from OpenStreetMap for the size, the distance and the side of the road. Find which side faces the road. A mosque in Java faces about 295 degrees.
2. **Look at photos from the road and from above.** Write down the three things that make it recognisable, and model those first.
3. **Model it** in `models/src/<name>.sculta` in real metres, with the origin at the centre of the whole site and the front facing the road. Let walls and floors go 3 m below the ground. Add a budget to `models/build.mjs`, at most 9,000 triangles.
4. **Name the file** `masjid_*`, or add its pattern to `client/src/content/buildings.ts`. Only a route that uses a building downloads it.
5. **Keep it clear of the road.** `d` minus `radius` must be at least 16, and `building-land.test.ts` checks every other part of the road too.
6. **Ride towards it.** The garden lowers the hill on the approach. If the building still hides behind a slope, a rider passes without seeing it.

Do not write imitation Arabic script. Use a geometric pattern, or real calligraphy that someone has checked. Names of places are fine. Logos and sponsor signs are not.

## Before a pull request

- `npm run check`, `npm run build && npm run size`
- The autopilot finishes the route on every bike with no crash.
- A change to `route.ts` is a contract change and goes in its own pull request.
- Merge the other open pull requests locally and run the tests again. Two that pass alone can fail together.
