import * as THREE from "three";
import { dressedAs } from "../../content/rider-look";
import type { RiderProfile } from "../../content/rider-profile";
import type { Game } from "../../game/game";
import { createCrown } from "../../rider/crown";
import { onFoot, standOnFoot } from "../../rider/on-foot";
import { RiderView } from "../../rider/rider-view";
import { stanceOf } from "../../rider/stances";
import type { Moment } from "./visit";

/** The soles sink this little into the paving, so nobody floats on a slope. */
const SUNK = 0.01;

function createCup(): THREE.Mesh {
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.028, 0.085, 14), new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.35 }),
  );
  cup.rotation.z = Math.PI / 2;
  cup.position.set(0, -0.026, -0.06);
  return cup;
}

/** One rider on foot, in their own clothes and colour. */
export class Walker {
  private readonly view: RiderView;
  private readonly cup = createCup();
  private readonly dyes: THREE.Material[] = [];

  constructor(private readonly game: Game, look: RiderProfile) {
    const { models, profile, stage } = game;
    const { outfit, body, helmet, build } = profile;
    // Clothes that did not arrive are replaced by the rider's own, as on the road.
    const worn = models.looks.has(look) ? look : { ...look, outfit, body, helmet, build };
    this.view = new RiderView(models, dressedAs(worn), (source) => this.dyed(source, look.color), onFoot);
    stage.scene.add(this.view.root);
  }

  get position(): THREE.Vector3 {
    return this.view.root.position;
  }

  show({ s, d, facing, rest }: Moment): void {
    const { road } = this.game;
    const { x, y, z } = road.toWorld(s, d);
    this.view.root.position.set(x, Math.max(y, this.game.groundHeight(x, z)) - SUNK, z);
    this.view.root.rotation.y = -(road.at(s).heading + facing);
    standOnFoot(this.view, stanceOf(rest));
    const hasCup = rest.act === "drink";
    if (hasCup) this.view.takeOffHelmet(createCrown);
    else this.view.putOnHelmet();
    if (hasCup && !this.cup.parent) this.view.rightHand.add(this.cup);
    this.cup.visible = hasCup;
  }

  dispose(): void {
    this.view.root.removeFromParent();
    this.view.dispose();
    this.cup.geometry.dispose();
    (this.cup.material as THREE.Material).dispose();
    for (const dye of this.dyes) dye.dispose();
  }

  private dyed(source: THREE.Object3D, color: string): THREE.Object3D {
    const copy = source.clone(true);
    copy.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !["paint", "fabric"].includes(node.material.name)) return;
      node.material = node.material.clone();
      node.material.color.set(color);
      this.dyes.push(node.material);
    });
    return copy;
  }
}
