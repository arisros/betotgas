---
name: brand-logo
description: Use, place or change the Betot Gas logo, the app icons, the favicon and the pictures on the loading screen. Use for "the logo is too small", "put the logo on a light page", a new icon size, a poster or share picture with the logo, another loading picture, or an idea to improve the mark. Read the ui-design skill for colours and screens.
---

# Logo and brand pictures

The mark is two letters that hold the whole trip. Read from left to right it goes from the coast to the mountain.

| Part | Is |
|---|---|
| The back of the B | A road that is pulled out to the left, because "betot" is to pull hard. Three lane marks get larger towards the rider |
| The upper bowl of the B | Half a sun |
| The lower bowl of the B | A wave that curls |
| The G | Red, with a mountain as its bar and one short line for a slope |
| The end of the G | Comes far down, so it does not read as an O |
| The name | BETOT over GAS, at the right, in Kanit 800 italic |

## Files

| File | Use |
|---|---|
| `client/public/logo.svg` | On dark and over pictures |
| `docs/images/logo-on-light.svg` | On white, such as the README |
| `client/public/icons/app.svg`, `app-192.png`, `app-512.png` | The app on a phone |
| `client/public/icons/app-maskable-512.png` | Android, which cuts its own shape. The mark keeps to the middle 66% |
| `client/public/icons/apple-touch-icon.png` | iPhone, without round corners of its own |
| `client/public/icons/favicon.svg` | 16 to 32 px. No lane marks and no slope, and a wider G |

Never edit these by hand. All of them come from one script, which needs Chrome and ImageMagick:

```sh
node .claude/skills/brand-logo/scripts/draw-logo.mjs /tmp/logo-sheet.png
```

The shapes and colours stand at the top of it. The name is kept as outlines inside `logo.svg`, so the font is not needed. To set another name, write the outlines of the new text there and keep the font in `CREDITS.md`.

## Use it

- Leave free space around it as wide as half the height of the mark.
- The whole logo is at least 150 px wide. Below that, use the icon without the name.
- Over a picture it gets the soft dark shadow of `h1` in `shell.css`. It gets no box, outline or glow.
- On dark the letters are cream and the G is a slightly lighter red than `--tank`. On light they are asphalt and `--tank`. In an icon both letters are cream on red.
- Do not tilt it, recolour it, stretch it, or set the name in the font of the interface.

## Tried and turned down

- Palms and mountains standing on or beside the letters. The letters have to be the picture.
- Extra shapes around the letters, which looked forced.
- The G as a road. It read as an O, and the road is the back of the B now.
- More than one line on the slope.
- A small mark to make room for the name. The mark leads and the name follows.
- Bowlby One and other display fonts for the name.

## Loading pictures

`client/public/loading/` holds three pictures of the real game, and `client/index.html` picks one at random before anything else loads. Only that one is downloaded.

To take a picture, ride to a strong place and hide the display, or use `npm run look -- <folder> <route> <metre> --clean`. A good one has:

- the road and a bike as the subject, in daylight, with green and sky
- no buttons, numbers or pointer over it
- calm at the top left on its side and at the top when upright, because the logo stands there
- nothing that matters in the lowest fifth, where the road with the progress is
- no name of a real person on a plate

Make it 1040 px wide and 36 kB at most:

```sh
magick shot.png -resize 1040x /tmp/shot.png && avifenc -q 34 -s 1 -y 420 /tmp/shot.png client/public/loading/<name>.avif
```

Then add the name in four places: the list in `client/index.html`, a `body[data-photo]` rule in `client/src/game/shell.css` with `--photo-place` for both shapes, the last list of `choices` in `client/scripts/check-size.mjs`, and the loop in `menu-screens.mjs` of the ui-design skill. Look at it on its side and upright with `menu-screens.mjs`, naming the screen `loading`.

## Improve from here

Change one part at a time and keep the rest, because the owner settled each part on its own. Show three to five versions in one picture, each large, at 64 px and at 16 px, on dark and on light. Number them, so the answer can be "9B". Update the tables here when one is chosen.
