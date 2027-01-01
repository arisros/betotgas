---
name: threejs-graphics
description: Three.js r188 reference for graphics work in Betot Gas, covering shaders, lighting and shadows, materials, textures, geometry, animation, post-processing and rendering performance. Use when making the ride look better or more real, or when a visual change costs too many frames.
---

# Three.js graphics

General Three.js reference for this game. `CLAUDE.md` and the project skills (`road-atmosphere`, `road-route`, `bike-model`, `rider-outfit`, `sculta-model`) win whenever they disagree with a reference.

## Read only what the change needs

| Change | Reference |
|---|---|
| Custom look, patching a built-in material | [shaders.md](references/shaders.md) |
| Sun, sky light, shadows | [lighting.md](references/lighting.md) |
| Paint, metal, wet road | [materials.md](references/materials.md) |
| Road, signs, compression, mipmaps | [textures.md](references/textures.md) |
| Bloom, grading, anti-aliasing | [postprocessing.md](references/postprocessing.md) |
| Draw calls, instancing, profiling | [performance.md](references/performance.md) |
| Meshes, instanced geometry | [geometry.md](references/geometry.md) |
| Rider and prop movement | [animation.md](references/animation.md) |
| Scene, camera, renderer basics | [fundamentals.md](references/fundamentals.md) |
| Loading models and textures, asset budgets | [loaders.md](references/loaders.md), [asset-pipeline.md](references/asset-pipeline.md) |

The other references (`audio`, `exporters`, `interaction`, `labels`, `physics`, `react-three-fiber`, `webxr`) are kept so the set is complete. The game has its own physics and audio and uses neither React nor WebXR.

## How this game differs from the references

- It renders with `WebGLRenderer` (`client/src/render/stage.ts`). Skip the WebGPU and TSL parts.
- The target is 30 FPS on a mid-range phone, and `npm run size` limits the first load. Every effect needs a cheaper graphics level or an off switch.
- Bikes and props are built from `.sculta` sources, not downloaded models.
- A new texture or asset needs a licence that allows commercial use and a line in `CREDITS.md`.
- Check a claim about the API against `client/node_modules/three` before relying on it.
- A headless screenshot shows the look, never the frame rate. Use a real phone and `?with=frame-meter` (`docs/BENCHMARK.md`).

## Source

The files in `references` are adapted from [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills) at commit `9dd1234`, under the MIT licence in [LICENSE](LICENSE): frontmatter removed and cross links pointed at these files.
