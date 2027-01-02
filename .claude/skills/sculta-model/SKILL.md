---
name: sculta-model
description: Create or change a 3D model in Betot Gas with Sculta, the text-based modelling engine. Use for the motorbike, warung, gates, signs, fences, bridges and any other hard-surface prop, and for triangle budget or GLB build problems. Not for plants, terrain or animated characters.
---

# Sculta models

Sources are `models/src/<name>.sculta`. GLB files are build output, so change the source and rebuild. No Blender or GPU is needed.

## Steps

1. Read the language: `npx sculta spec`, run inside `models`.
2. Write or edit the source. Keep each moving part as its own named part.
3. Build and render: `npm run build -- <name>`. It writes a preview PNG to `models/out`, checks the triangle budget and copies the GLB to `client/src/content/models`. Commit that GLB with the source.
4. Open the preview and compare it with the real object. Passing the watertight check does not mean it looks right.
5. Put the preview in the pull request.

## Conventions

- Metres, Z up, front facing -Y in the source. Real size.
- The origin is on the ground at the centre. A bike's origin is the ground point midway between the axles.
- A bike has the groups `fork`, `fork/wheel_front` and `wheel_rear`, because the client animates them by name. The levers are `fork/lever_left` and `fork/lever_right`, each with its pivot at the clamp. A bike with gears also has `gear_pedal` on the left and `brake_pedal` on the right. Everything else is body.
- The brake light uses the material `brake`, and every other lens uses `lamp`. Put the turn signal lenses in the groups `signal_left` and `signal_right`, and the bolt-on driving lamps in `fork/spot_lamps`. The client lights them by these names and hides the driving lamps until they are fitted.
- The client moves the suspension by part name. In the `fork` group, `caliper`, `legs`, `fork_legs` and everything named `fender...` slide with the front wheel, so let the tubes reach 10 cm into each other. The swing arm and shock parts are listed under `suspension` in the bike's file in `client/src/content/bikes`. Tyre parts are named `tyre_...` and `tread_...`, because they flatten on the road.
- Use at most 10 materials per model. Mirror faces use the material `mirror`. The part that takes the player's colour uses the material `paint`.

## Triangle budgets

| Model | Near | Far |
|---|---|---|
| Bike | 20,000 | 2,000 |
| Rider, all pieces together | 15,000 (see the `rider-outfit` skill) | none |
| Building | 4,000 | none |
| Small prop | 800 | none |

The limits are enforced by `MAX_TRIANGLES` in `models/build.mjs`. Lower `segs` before using `decimate`, which spoils clean edges.

## Limits

Sculta cannot rig, sculpt or paint textures. If a shape still looks wrong after three revisions, say so in the pull request and propose a licensed asset.
