---
name: ui-design
description: Design or change any screen, button, panel, colour, text size or wording in Betot Gas, including the home screen, lobby, settings, sheets, ride display, pause, finish and loading screen. Use for a new feature with something to tap or read, for "it looks off", "make it crisper", "the font is too small", "it does not fit on a small phone", for Indonesian button texts, and for improving the look from where it is now. Read the brand-logo skill for the logo, the icons and the loading pictures.
---

# UI design

The ride is the picture, and the interface is the kit around it: night asphalt, headlight cream, one red tank. Every screen has one red button, and everything else stays quiet.

The values live in `client/src/game/shell.css`. Read them there, because this page explains what they are for and not what they are today.

## Rules that hold everywhere

1. **One red button a screen.** It is the one that rides: `Gas Solo`, `Gas bareng`, `Masuk ABC234`, `Lanjut`. A screen that only chooses something has none.
2. **Panels are solid.** No gradient that fades a panel into the picture, no blur, no see-through menu. An edge is an edge. Only what floats over a moving road lets some of it through.
3. **The bike stays in sight.** A menu takes one side and the picture moves over, as the pause menu does with `#view`. It never lies on top of the bike.
4. **A ride needs no form.** Ask for a name or a code when it is needed, in a small sheet, and go on by itself after it.
5. **Colour has a meaning.** Do not use one because a screen looks empty.

## Colour

| Variable | Means | Use it for | Not for |
|---|---|---|---|
| `--asphalt` | Ground | Menus, sheets, panels | |
| `--paper` | Text, and what is chosen | Text, a chosen card or option, `button.confirm` | A large empty area |
| `--tank`, with text in `--on-tank` | Riding | `button.primary`, the open throttle, progress, the own bike on the map | Errors, decoration, a second button |
| `--board` | A place | Routes, distances, the class `board` | A button that is not a place |
| `--marking` | Watch out | Warnings, what went wrong | Highlights, headings |
| `--tint` | A quiet surface | Buttons and cards on asphalt | Anything over the road |
| `--panel`, `--glass` | A surface over the road | Notices, controls | Menus |
| `--rim` | An edge | Inputs, empty tracks, controls | Boxes around boxes |
| `--readable` | A dark rim on text | Every number that stands over the sky | Text on asphalt |

Two meanings have no variable yet and use the same values everywhere. Green `#2fbf5a` is "on" or "talking", with `#7fe3a0` for its text and icons. Signal red `#e2473d` is danger on a sign, the red zone and a failed microphone, and it is not the tank. Before you use either in another file, move it to a variable in `shell.css`.

A new colour needs a new meaning. Write it in `shell.css` and in this table in the same change.

## Type

Two families, loaded in `client/src/main.ts`. A new weight is a new file in the first load, so use these.

| Role | Style |
|---|---|
| Titles, red buttons, the speed | `italic 800`, `var(--display)` (Barlow Condensed) |
| Buttons, names, numbers, labels on boards | `600`, `var(--display)` |
| Sentences, notes, small labels | `500`, Barlow |

- Kanit is for the logo only.
- Nothing is smaller than `0.75rem`, and a sentence is `0.9rem` or more.
- A number that changes gets `font-variant-numeric: tabular-nums`, or it shakes.
- Sentence case. No all caps, and no small label above a title.
- A name that a player typed is set with `textContent`, and gets `text-overflow: ellipsis` and `min-width: 0`.

## Parts that exist

Use these before making a part. `build`, `find`, `icon`, `slots` and `showNotice` come from `client/src/game/shell.ts`.

| Need | Part |
|---|---|
| The button that rides | `class="primary"` |
| The button that takes a choice: `Pakai`, `Pilih`, `Simpan`, `Beres` | `class="confirm"` |
| Any other button | A plain `button`. It is quiet by itself |
| A route or a place | `class="board"` |
| The code of a room | `class="plate"` |
| A setting with options | `settingRow`, or `choiceRow` when it can be refused, from `game/setting-rows.ts` |
| A volume | `volumeRow` |
| A small form with one field | `createForm` in `features/menu/small-sheets.ts` |
| A card with a picture, a dot of paint | `.card` and `.swatch` in `features/menu/style.css` |
| A short message during a ride | `showNotice` |
| A small button on the home screen | `slots.corner` |
| A line in the pause menu, the lobby or the results | `slots.pause`, `slots.lobby`, `slots.finish` |

Icons are lines in a box of 24 by 24 with a stroke of 2, made with `icon(paths)`. Draw new ones the same way, and do not add an icon font or an emoji. A button with only an icon needs an `aria-label`.

### A sheet over the screen

Use a `<dialog>`, opened with `showModal()`. Every sheet has the same frame:

```css
#my-sheet {
  width: min(100% - 32px, 400px);
  max-height: calc(100% - 24px);
  margin: auto;
  padding: 20px;
  overflow-y: auto;
  touch-action: pan-y;
  color: inherit;
  background: var(--asphalt);
  border: 0;
  border-radius: 14px;
}
```

A feature may not import another one, so the frame is repeated in each `style.css`. Keep it equal. Call `stopPropagation` on `keydown` when the sheet has an input, or typing steers the bike.

## Shape and space

- Corners: `14px` for buttons and sheets, `10px` for cards and boards inside them, `18px` on top of the bottom sheet, round for controls and icon buttons, `24px` for pills in the corner.
- A tap target is 48 px high. 44 px is the least, and only on a phone on its side.
- Keep `--left`, `--right`, `--top` and `--bottom` as the distance to the edge. They hold the notch.
- Gaps are 8 px inside a group and 12 to 16 px between groups.
- Cards to choose from stand in a grid of three columns with at most four rows in sight, and the rest scrolls down. `createChoices` does this by itself. What belongs to the choice, such as a name, numbers and colours, stays above the grid and does not scroll away.
- A list that is too tall scrolls inside its panel with a header that stays. The page itself never scrolls.

## Screens and sizes

`body[data-screen]` is `loading`, `menu`, `lobby`, `ride`, `pause` or `finish`. On the menu `body[data-page]` is `home`, `route`, `bike` or `rider`. Show and hide with these in CSS, and not with a class of your own.

| Shape | Query | Layout |
|---|---|---|
| Phone on its side, where the game is played | `(max-height: 460px)` | Panel at the left, the home choices in one row below |
| Upright phone | `(max-width: 600px) and (min-height: 461px)` | Sheet at the bottom, the bike above it |
| Desktop | none | As on its side, with more air |

Look at 844 x 390, 390 x 844, 640 x 300, 360 x 600 and 1280 x 720. 640 x 300 breaks first: drop pictures before text, and text before buttons.

During a ride the thumbs own both lower corners. The middle of the picture is the road, so nothing stands there. `body.is-minimal` has the small set of controls, and a new button for the ride must be hidden or moved there.

### What can be tapped lies on top

Steering is a gesture on a large, unseen area, `#steer-pad`: the left 48% of the screen, and its full height on a phone on its side. A button under it looks fine and works with a mouse at its other end, but a thumb on it steers the bike.

From bottom to top: `#view`, the gesture areas, the fixed controls in `slots.controls`, then `slots.hud`, then `slots.screens`. The order in `client/index.html` decides this, and `game/layers.test.ts` keeps it.

- A button that comes and goes, such as `Turun & ngopi`, goes into `slots.hud`. It is then above every gesture without a `z-index`.
- A new area for a gesture is the first child of its slot: use `prepend`, never `append`.
- Do not raise a single button with a `z-index` or a class on `body`. If something covers it, it is in the wrong slot.
- A cover that only looks, such as a fade or a picture, gets `pointer-events: none`.
- Such a button is 64 px high, because the rider looks at the road. It also stays while the bike still rolls a little: show it below one speed and hide it above a higher one, or it is gone when the finger lands.
- It keeps clear of the throttle and the brakes, because it would now take their touch.

Check it with a touch and not with `element.click()`, which ignores what lies on top. `document.elementFromPoint` has to give the button at its left edge, its middle and its right edge, on 844 x 390, 390 x 844 and 667 x 375.

## Motion

Motion answers a tap or shows progress. The one scene that plays by itself is the start of the ride. Put anything else that moves behind `@media (prefers-reduced-motion: reduce)`.

## Words

The game speaks the Indonesian that friends use with each other: `lo`, `nggak`, `bareng`, `gas`. Short, a little cheeky, and always clear about what happens next.

| Say | For |
|---|---|
| `Gas Solo` | Ride alone |
| `Touring` | Open a room with friends |
| `Ikut Touring`, `Kode touring` | Enter the code of somebody else's room |
| `Masuk ABC234` | The red button after opening an invitation |
| `Gas bareng` | The leader starts the ride |
| `Lanjut`, `Ke menu`, `Ulang dari awal` | The pause menu |
| `Pakai`, `Pilih`, `Simpan`, `Beres`, `Batal` | Take a bike or clothes, take a route, save, close, cancel |
| `Rute`, `Motor`, `Rider`, `Setelan` | The screens |

- A button says what it does, and the same thing has the same name on every screen.
- An error says what to do: `Isi dulu namanya, biar teman lo tahu ini siapa.` It does not apologise.
- Code, comments, commits and docs stay in English.

## Tried and turned down

The owner saw these and said no. Do not bring them back without a new reason.

- Yellow as the main colour. It was on everything, so nothing led.
- Panels that fade into the picture.
- One form with a name, a code, six tabs and two buttons.
- `Bareng` for the button of a room, and `Ikut Touring` on the home screen, which sounds like joining one that exists.
- A pause menu that covers the bike.
- Bikes, clothes and helmets in one row that scrolls sideways. Most of them were out of sight.
- A red loading screen, and a drawn landscape behind it. Real pictures of the game are better.

## Check a change

Start the client with `npm run dev` and a room server as in `CLAUDE.md`. Then take every screen in every size:

```sh
node .claude/skills/ui-design/scripts/menu-screens.mjs http://127.0.0.1:5173/ /tmp/menu-screens
```

Look at `sheet.png` in that folder. To go faster, name sizes and screens: `... /tmp/menu-screens small-landscape,upright home,lobby`. It fails on an error in the page.

1. Is there one red button, and is it the one that rides?
2. Does any text break badly or get cut, also with the longest bike, route and player name?
3. Is the bike in sight?
4. Can everything be reached with Tab, with a ring that shows?
5. Does a touch on every edge of a button reach it, and not the steering?
6. Run `npm run check`, and `npm run build && npm run size`. Almost nothing is left of the first load, so a picture or a font must replace something.

Scenes during a ride are in `npm run screenshots`. Try a changed control on a real phone.

## Improve from here

Change the kit before a screen. A better button, card or sheet goes into `shell.css` or `setting-rows.ts`, and every screen gets it. Show the owner two or three directions as pictures of the real screen, next to how it is now, before building one. When the owner picks, update this page in the same pull request: the rule that changed, and what was turned down.
