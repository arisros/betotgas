---
name: road-atmosphere
description: Give a Betot Gas route the look and mood of its real place, including plants for the climate, tea on the slopes, mist, light, rain and lawns. Use for "it does not feel like Puncak", "more fog", "the tea looks fake", "wrong trees for a mountain", a bare or repeating hillside, or a scene that draws too many triangles. Read the road-route skill for the road itself.
---

# Atmosphere of a route

The route file says what grows and where the mist is. The world draws it. Never test for a route's `id` in `world` or `render`.

| Field | Effect | Drawn by |
|---|---|---|
| `climate` | `lowland` has bananas and palms, `highland` has pines, `mountain` (above about 1,500 m) is forest without bamboo and taro | `world/planting.ts`, `world/foliage.ts` |
| `air` | The time of day: `dusk` or `morning` | `render/air.ts` |
| `mountain` | One mountain on the horizon, in its real direction | `render/sky.ts` |
| `tea` | Hedges near the road and painted rows on the hills beyond | `world/tea.ts`, `world/terrain.ts` |
| `skies` | The sky, sun, light and clouds, which change along the way. The kinds are in `render/air.ts` | `render/atmosphere.ts`, `render/sky.ts` |
| `mist` | Fog, sky, sun and light, thickest in the middle of a stretch | `render/atmosphere.ts`, `render/sky.ts` |
| `wetZone` | Rain and a wet road | `world/rain.ts` |
| `buildings` | A lawn that opens the hill | `world/building-land.ts` |

## Steps

1. **Find photos taken from the road.** Write down what fills the picture: the colour of the slopes, what stands on the skyline, how far one can see.
2. **Pick three or four things** that make the place recognisable. Puncak is tea in rows, pines, mist near the pass and rows of warungs. Do those before any detail.
3. **Look before and after:** `npm run look -- <folder> <route> 235 690 1500 2720`. Look at `bukit-kopi` too, which must not change.
4. **Compare with the photos**, fix, and repeat. Show the pictures to the person who asked before opening a pull request.

## What makes it read as real

- Model what is near and paint what is far. Hedges stop 30 m from the road, and the texture on the hills takes over.
- Far rows are soft: low contrast, a little uneven, wide tiles. Sharp or wavy stripes shimmer and look like a pattern.
- Leaves are duller than they seem. Compare the green with a photo, not with memory.
- Mist changes the fog colour, the sky, the sun and the light together. Fog alone looks like a grey wall.
- Let mist grow over about 300 m, so the rider feels the climb.
- Let a sky change over 300 m or more, and close it to `overcast` before the rain. Follow one day: sunrise, morning, bright, cloudy, dusk, sunset.
- Leave gaps. Footpaths in the tea and a clear view into the valley do more than extra plants.
- Something famous needs open ground in front of it.

## Cost

- `npm run look` prints draw calls and triangles for each frame. Measure while riding, never in the menu, because the menu camera sees other things.
- Stay under about 450k triangles a frame with "realistic" graphics, as Puncak does now.
- Plant in stretches of 70 m, so what is out of view is skipped. `world/split.ts` does the same for large meshes.
- Fewer rows save more than a simpler hedge.
- A laptop says nothing about the frame rate on a phone. Ask for a test on a real one.

## Things that went wrong before

- The hill is not always on the right. Ask `road.cliffShareAt(s, side)`.
- Get the height of the ground from `bankAt`, not from `bankHeight`, which does not know the land of large buildings.
- The coarse hills have one point every 9 m. Keep them a little below the ground that is drawn beside the road, or they show through.
- A texture made with a canvas does not work in the tests. Give them the stand-in canvas from `world/terrain.test.ts`.
- New objects use up seeded random numbers, so leaves elsewhere move in the official screenshots. That is not a real change.
