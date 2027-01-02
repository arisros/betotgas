---
name: rider-outfit
description: Add or change what the rider in Betot Gas wears or how the rider looks. Use for a new helmet, jacket, gloves, hair or rain suit, for mixing pieces into a new outfit, for the male or female body, for the riding posture, and for "the rider looks like a toy", "a mannequin" or "compare it with a real rider". Read the sculta-model skill first for the language and budgets.
---

# Rider outfits

A rider is put together from pieces. An outfit is one small file that names the pieces.

## Make an outfit from pieces that exist

Create `client/src/content/outfits/<id>.ts`. It is found by itself.

```ts
export default {
  id: "adventure-f", name: "Petualang", body: "female",
  jacket: "touring", helmet: "adventure", gloves: "touring", hair: "kuncir", colors: {},
} satisfies OutfitSpec;
```

`colors` replaces the colour of a material by its name, such as `{ jacket: "#2b2f33" }`. `hair` is optional. In the menu a rider can swap the body and the helmet of any outfit, and `dressedAs` in `client/src/content/rider-look.ts` puts those choices on. Give outfits different colours, or they look the same once the helmet is swapped.

Riders also pick the colour of the shell and of the visor, from `HELMET_COLORS` and `VISOR_COLORS` in `rider-look.ts`. They replace the materials `helmet` and `visor`, so use those two names on every helmet. The stripes stay `paint`, in the colour of the bike, so friends can still tell each other apart. A rider who picks "Polos" gets the stripes and the peak in the colour of the shell, so check that a new helmet also looks right without them. A colour that an outfit gives its helmet must be in these lists, or the menu shows none as chosen.

## Add a piece

The file name decides where it belongs. Add `models/src/<name>.sculta`, build it, and commit the GLB with it. Only a helmet needs one more line: its Indonesian name in `HELMET_NAMES` in `rider-look.ts`.

| Slot | File | Groups it must have | Most triangles |
|---|---|---|---|
| Jacket | `jaket_<id>` | `torso`, `upper_arm_*`, `lower_arm_*` | 2,850 |
| Helmet | `helm_<id>` | `head` | 5,400 |
| Gloves | `sarung_<id>` | `hand_*` | 2,600 |
| Hair | `rambut_<id>` | `head`, and `head/tail` for what hangs loose | 1,150 |
| Head, legs and boots | `pengendara` | `head`, `thigh_*`, `shin_*`, `foot_*` | 5,400 |

`*` is `left` and `right`. The rider's left is positive X in the source. Together that is 17,400. The gloves get a large share, because nothing else is as close to the camera in the cockpit.

- A piece replaces the body's part in every group it has. A rain jacket with `thigh_*` and `shin_*` covers the trousers.
- Hair is added to the helmet and does not replace it.
- Long hair goes in the group `head/tail`, with its pivot at the tie. `client/src/rider/ponytail.ts` bends it: it hangs down the back at a standstill and flies back at speed. Draw it straight down as overlapping locks of different lengths.
- The game bends the sleeves at the elbow, the trousers at the knee and the boots at the ankle, in `body.ts`. Draw the thigh and the shin on one line with rings near the joint, and let the trousers end inside the shaft of the boot.
- `sarung_polos` is bare hands, for clothes that are worn without gloves.
- Headgear that is not a helmet, such as `helm_peci`, is a helmet piece too.
- Every helmet shares one head with ears from `pengendara`. `client/src/rider/face.ts` paints the eyes, brows, lips, stubble and hairline on it, and the two files use the same heights. Do not put a face in a helmet.
- Riders pick their skin from `SKIN_COLORS` in `rider-look.ts`. It colours the materials `skin` and `face`, so face, neck and hands match, and a colour for `skin` in a model is not used. Sculta reads colours as sRGB, and a colour in a `DataTexture` drawn here is linear until it is encoded.
- The jacket folds at the waist, 24 cm above the hips, when the rider falls. `body.ts` splits it there, so give `torso` a ring of points every 9 cm or less around that height.
- Put the four fingers of a glove in `hand_left/fingers_left` and `hand_right/fingers_right`, with the pivot of `sarung_touring`. They reach for the levers while the thumb holds on. Gloves without these groups still work, but their fingers stay on the grip.
- The game bends a hand like skin at the wrist and along the knuckles, in `body.ts`. The four fingers can therefore be one mesh with the hand, as in `sarung_polos`, as long as `hand_*/fingers_*` still holds the nails and the pivot. Run a bare hand about 7 cm on into the forearm.
- Keep the pivots of the existing pieces, or the arms and legs come apart:

| Group | Pivot |
|---|---|
| `torso` | (0, 0.32, 0.87) |
| `head` | (0, 0.135, 1.575) |
| `upper_arm_left` | (0.200, 0.225, 1.355) |
| `lower_arm_left` | (0.335, 0.05, 1.13) |
| `hand_left` | (0.315, -0.245, 1.095) |
| `thigh_left` | (0.09, 0.30, 0.90) |
| `shin_left` | (0.185, -0.09, 0.80) |
| `foot_left` | (0.165, -0.09, 0.50) |

## Materials

| Name | Use |
|---|---|
| `fabric` | Cloth in the rider's colour |
| `paint` | Glossy parts in the rider's colour, such as a helmet stripe |
| `jacket`, `denim` | Cloth in its own colour |
| `reflective` | Light strips |
| `boot`, `boot_trim`, `sole` | Leather, toe cap with cuff, and sole of the boots. Set them in the `colors` of an outfit to match its clothes. The strap is `fabric` |
| `helmet`, `dark`, `silver`, `leather`, `skin`, `nail`, `hair` | As named |
| `teeth` | Parts of a helmet that stay white in every colour |
| `visor` | Tinted glass. `client/src/rider/visor-glass.ts` makes it see-through and adds the reflection, so whatever is behind it shows |
| `shield` | Clear glass over the whole face |

Folds, threads and side seams on `fabric`, `jacket` and `denim` come from `client/src/rider/cloth.ts`. Do not model them. A new cloth material must be added to `CLOTH` in `rider-view.ts`. Keep the rider's colour visible on the back, because that is how friends tell each other apart.

## Steps

1. **Find photos of real gear** from the side, from behind and up close. Keep them in a temporary folder, never in the repository.
2. **Write down what differs** between the photo and our rider before changing anything.
3. **Build:** `cd models && npm run build -- helm_racing`. A piece over its budget is not copied to the client, so the next photo still shows the old one.
4. **Take photos in the game's own light:**

   ```sh
   cd client
   npm run outfit-studio -- shots matic:male:touring:racing:touring adventure:female:touring:classic:touring:kuncir
   ```

   Each look is `<bike>:<body>:<jacket>:<helmet>:<gloves>[:<hair>]` and gives a side, back, front, standing, head and hands photo.
   For gloves and sleeves, look at each hand up close from the rider's own eyes:

   ```sh
   npm run hand-studio -- shots rest,brake,throttle matic:male:touring:racing:touring matic:male:touring:racing:touring::fat
   ```

   The poses are `rest`, `reach`, `brake`, `throttle`, `standing` and `steer`, or `all`. Each gives a left, right, outside and cockpit photo.
   For a rider off the bike, such as stretching, sitting with a coffee or posing for a picture, run `npm run rest-studio -- shots`. The poses are in `client/src/rider/stances.ts`. `on-foot.ts` opens the hands, which are drawn around the grip, and `drape.ts` makes the clothes bend, melt together at the shoulder and fold where the joints turn. Load both files and `crown.ts` with `import()`, because the first download has no room for them. Look at every glove and jacket with a raised arm.
5. **Compare with the photos**, fix, and repeat. Show the photos to the person who asked before opening a pull request.
6. **Check the cockpit** with `npm run screenshots -- shots cockpit adventure-cockpit`, then run the client checks.

## What makes a rider read as real

- Limbs taper. A sleeve is about 8 cm in radius at the shoulder and 4.5 cm at the wrist. A straight tube with a ball at each joint looks like a mannequin.
- Shoulders slope into the arms, and the chest is wide enough to swallow the top of the sleeve.
- The helmet almost touches the collar. A visible neck looks like a doll.
- A helmet is longer than it is wide, and the chin sticks out past the brow. It is not a ball.
- The jacket has a collar, a hem over the hips and a zip.
- The back is slightly bent and leans from the hips, further on low bars. At speed the rider lies down out of the wind: the back rounds, the head sinks between the shoulders and the elbows come in. `RELAXED_LEAN`, `TUCKED_LEAN` and `TUCKED_CURL` in `joints.ts` set how far. A head ahead of the shoulders looks hunched.
- Cloth is matt. Glossy bike paint on a jacket looks like plastic.
- Fingers wrap around the grip, bend at two knuckles and differ in length. Next to the middle finger, the ring finger is about 0.93, the index 0.90 and the little finger 0.75.

## A smooth helmet

Look at helmets that people wear in Indonesia: a full face, a half face with a clear shield and a dark sun visor inside, a retro one with a short bent visor, and an adventure one with a peak. Shops that show a helmet from all sides give the best photos.

Measure the outline from the side and rear photos instead of guessing. A real full face is about 35 cm long and 26 cm wide. Its forehead already sits 6 cm behind the chin, its highest point is near the middle, and the back narrows towards the neck. Straight sides and a flat top look like a bucket.

Start from `helm_racing`, or `helm_half` for an open face. `SIDE` and `BACK` are the two outlines of the shell. Everything else is placed on it by `on_shell`, as a turn from the front, a percentage of the way to the crown and a height above the shell.

- Lay visors, stripes and vents on the shell with `patch` and `stripe`. Cutting the shell with a polygon gives sharp corners, and a box for a vent looks glued on.
- The glass is see-through, so every helmet needs an opening in front of the shared face. `helm_racing` cuts `_port`, a 15 cm thick sheet with the outline of the visor, out of the shell. A thinner one leaves the face inside the shell. Make it a little smaller than the seal, which hides the cut edge.
- End a full-face visor at the temple, not halfway along the head, with a thin dark seal and a cover in the shell's colour behind it.
- Make a peak one wide shell from pivot to pivot, not a board with arms.
- Let vents and spoilers grow out of the shell with a low `soft`, and put a slim dark slot in them.
- Make the nape wide enough to cover the jacket's collar, on the scooter and on the adventure bike.
- Look from the front. Two dark vents over a curved chin slot read as a smiling face, and one round vent reads as a nose.

## Things that went wrong before

- The head moves forward when the rider leans, so hair that hangs right in the rest pose sinks into the back. Look at the seated and the standing photo.
- A glove is narrowest at the crease of the wrist, and its cuff is no wider than the palm. A wide cuff looks like a cup around the arm.
- Bare hands put together from separate shapes look like clay. Fuse them with `smooth_add`, thin them out with `decimate`, and leave veins, tendons and creases to `client/src/rider/skin.ts`, which draws them on the material `skin` of hands and forearms.
- A new helmet that the rider sees from inside gets a line in `client/src/content/helmet-views.ts`. Without one the cockpit view stays open.
- End a sleeve flat at the wrist. A round end reaches into the hand and comes through the glove when the throttle is open.
- The print on the back is a separate curved plane in `rider-view.ts`. Move it when the back of the jacket changes shape.
- Give every `sweep`, `ellipse2d` and `sphere` its `segs`. Round caps on small rings and an unseen face cost hundreds of triangles.
- A part that lies almost level with the helmet surface comes out jagged. Sink its edge into the shell.

## Bodies

Pieces are drawn on a broad body, 56 cm across the shoulders of the jacket. `client/src/rider/proportions.ts` fits them to typical Indonesian builds, about 1.65 m tall for `male` and 1.54 m for `female`. It scales the back, head, limb lengths and girth. If a rider looks too big, compare these with a tape measure before touching the bike, because the bikes are drawn at their real size:

| Seated, `male` | Size |
|---|---|
| Seat to the top of the helmet | about 87 cm |
| Helmet, wide and long | 26 and 33 cm |
| Around the sleeve of the upper arm | about 37 cm |

Elbows that stick out make any build look like a bodybuilder. `SEATED_ELBOW` in `joints.ts` sets them. Every piece fits both, so never draw a piece twice, and change the build there instead of in a model.

Riders also pick a build, such as thin or tall. Each one is a line in `client/src/content/builds.ts` that scales the typical body. Try one with `npm run outfit-studio -- shots matic:male:touring:racing:touring::fat`.

## Brands

Real shapes are fine. Logos, model names and the graphics of a real helmet or jacket are not. Draw your own.

Run `npm run menu-pictures` in `client/` after adding or changing a choice, and commit the pictures. The menu shows them, and a test fails when one is missing.
