# Benchmark

What we aim for, and how to judge it the same way. The goal is a ride that looks, sounds and feels like a misty afternoon on a mountain road in West Java, on a phone.

Do not add pictures or recordings of other games here. Compare with them privately, and put only our own screenshots in a pull request.

## Scenes

Judge the picture in the fixed scenes of `client/scripts/scenes.json`, so two people look at the same thing.

| Scene | Shows |
|---|---|
| start | Gate, parked bike, first impression |
| warung | Chase camera, low sun, roadside place |
| bend | Lean, chevrons, barrier, distant hills |
| cockpit | Dashboard, mirrors, hands, road close up |
| standing | Rider pose and clothes from behind |
| rain | Wet road, spray, rain, fog |
| portrait | A phone held upright |

## Score

Give each row 0 to 5. The table says what 0, 3 and 5 are. A ticket that touches a row says its score before and after, and why.

| | 0 | 3 | 5 |
|---|---|---|---|
| Light | Flat, no direction | Clear sun side and shadow side | Warm haze in layers, glow around the sun, shadows across the road |
| Road | One flat colour | Grain, lines and a wet look | Cracks, worn paint, puddles that mirror the sky, sharp at the front wheel |
| Plants | Repeated flat shapes | Several kinds, dense near the road | Species you can name, moving in wind, no visible repeats or popping |
| Places | Empty roadside | A warung and signs | Villages, terraces and traffic that make each kilometre different |
| Bike | Toy shapes | Right proportions and materials | Panel gaps, bolts, cables, reflections, working dashboard |
| Rider | Stiff doll | Right pose, clear clothes | Joints that bend, looks into bends, puts a foot down, clothes with folds |
| Ride | Slides on rails | Lean, brakes and weight feel different | You can feel engine braking, front dive, a locked wheel, and paint in the rain |
| Sound | A single tone | Engine, wind and horn | Load, engine braking, brake friction, tyre squeal and passing friends, clear without looking |
| HUD | Covers the road | Readable, nothing overlaps | Readable at a glance in the sun, one thumb for each hand |

## Today

Scored on 30 December 2026 by the first author, from these scenes and without a phone. Replace these with scores from riders.

| Light | Road | Plants | Places | Bike | Rider | Ride | Sound | HUD |
|---|---|---|---|---|---|---|---|---|
| 3 | 2 | 4 | 2 | 3 | 2 | 3 | 2 | 4 |

HUD went from 3 to 4 on 2 January 2027: on a phone held sideways only the controls stand over the road, since the points moved up into the sky, and light text has a dark rim. It is not 5 until a rider has read it on a phone in the sun.

Plants went from 3 to 4 on 2 January 2027: a plant no longer swaps or leaves in one frame, it fades dot by dot, and the hills hold more trees. It is not 5 while the same few shapes repeat, and until a rider has watched the fade on a phone.

## Frame pacing

`?with=frame-meter` times every frame of a ride and shows the result at the finish: the typical, 95th and 99th percentile frame, late frames (1.5 times the typical one or more), frames over 50 ms, and what was made for the first time while riding. Add `&ride-itself=25` to have the bike ride at 25 m/s, so two rides are the same.

On a phone, which is what counts:

1. Run `npm run phone -- "?route=pujon&with=frame-meter&ride-itself=25"` in `client` and scan the code. After a merge, open the game with the same query.
2. Close other apps, turn battery saving off, start at full brightness and let a warm phone cool down.
3. Type a name, ride alone, and leave the screen on until the finish.
4. At the finish, tap the screen for the summary and take a screenshot of the result. Do it twice before the change and twice after, and note the phone and browser.

In a desktop Chrome, to compare two builds (not phone performance):

```sh
cd client && npm run build && npm run smooth -- --route=pujon --speed=30
```

A Pujon ride takes about 12 minutes and a Puncak ride more than twice that. `--slow=4` (the default) makes the CPU four times slower, `--graphics=realistic` holds one level, and `--view=cockpit` rides with the mirrors. Run both builds one after the other with nothing else busy, more than once.

## Limits that come first

A higher score does not count if it breaks one of these.

- 30 FPS, steady, on a real mid-range phone with 8 riders.
- First load under 9.8 MB.
- Nothing copied, and every outside asset listed in `CREDITS.md`.
