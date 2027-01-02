import "./style.css";
import type { Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Feature } from "../../game/feature";
import { build, slots } from "../../game/shell";
import oldAdventureUrl from "./before/adventure.glb?url";
import oldMaticUrl from "./before/matic.glb?url";

const OLD_SHAPES = new Map([["matic", oldMaticUrl], ["adventure", oldAdventureUrl]]);

/** Switches the new light and shapes on and off while riding, to compare. Remove it once a look is chosen. */
export default {
  mount(game) {
    const button = build(`<button type="button" id="grounding-sample"></button>`);
    const newShapes = new Map<string, Object3D>();
    const oldShapes = new Map<string, Object3D>();
    const loader = new GLTFLoader();

    const showShape = async (isNew: boolean) => {
      const { bike } = game.profile;
      const models = game.models.bikes.get(bike);
      const oldUrl = OLD_SHAPES.get(bike);
      if (!models || !oldUrl) return;
      if (!newShapes.has(bike)) newShapes.set(bike, models.near);
      if (!isNew && !oldShapes.has(bike)) oldShapes.set(bike, (await loader.loadAsync(oldUrl)).scene);
      const near = (isNew ? newShapes : oldShapes).get(bike)!;
      if (near === models.near) return;
      game.models.looks.bikes.set(bike, { ...models, near });
      game.rebuildBike();
    };
    const show = async (isOn: boolean) => {
      button.textContent = isOn ? "Baru" : "Lama";
      game.stage.scene.userData.hasOldLand = !isOn;
      await showShape(isOn);
      game.setGrounding(isOn);
    };
    let isOn = new URLSearchParams(location.search).get("light") !== "old";
    const toggle = () => show((isOn = !isOn));
    button.addEventListener("click", toggle);
    game.onKey("KeyG", toggle);
    slots.hud.append(button);
    void show(isOn);
    if (import.meta.env.DEV) Object.assign(window, { sampleGame: game, showSample: show });
  },
} satisfies Feature;
