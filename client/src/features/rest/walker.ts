import * as THREE from "three";
import { dressedAs } from "../../content/rider-look";
import type { RiderProfile } from "../../content/rider-profile";
import type { Game } from "../../game/game";
import { createCrown } from "../../rider/crown";
import { onFoot, standOnFoot } from "../../rider/on-foot";
import { RiderView } from "../../rider/rider-view";
import { mixStances, stanceOf, type Rest, type Stance } from "../../rider/stances";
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

/** Seconds to change from one pose into another. */
const POSE_CHANGE = 0.45;

/** A copy that can fade by itself. Its shader changes are not copied by `clone`. */
function fading(source: THREE.Material): THREE.Material {
  const copy = source.clone();
  copy.onBeforeCompile = source.onBeforeCompile;
  copy.customProgramCacheKey = source.customProgramCacheKey;
  copy.alphaHash = !source.transparent;
  return copy;
}

/** One rider on foot, in their own clothes and colour. Who rides past gets the body of a rider on the bike, which is there already. */
export class Walker {
  private readonly view: RiderView;
  private readonly cup = createCup();
  private readonly dyes: THREE.Material[] = [];
  private change: { to: string; from: Stance | null; at: number } = { to: "", from: null, at: 0 };
  private stance: Stance | null = null;
  private readonly fades: { material: THREE.Material; opacity: number }[] = [];

  constructor(private readonly game: Game, look: RiderProfile, readonly isDetailed: boolean) {
    const { models, profile, stage } = game;
    const { outfit, body, helmet, build } = profile;
    // Clothes that did not arrive are replaced by the rider's own, as on the road.
    const worn = models.looks.has(look) ? look : { ...look, outfit, body, helmet, build };
    this.view = new RiderView(models, dressedAs(worn), (source) => this.dyed(source, look.color), isDetailed ? onFoot : undefined);
    stage.scene.add(this.view.root);
  }

  get position(): THREE.Vector3 {
    return this.view.root.position;
  }

  /** `presence` goes from 0 for gone to 1. */
  show({ s, d, facing, rest }: Moment, presence = 1): void {
    const { road } = this.game;
    const { x, y, z } = road.toWorld(s, d);
    this.view.root.position.set(x, Math.max(y, this.game.groundHeight(x, z)) - SUNK, z);
    this.view.root.rotation.y = -(road.at(s).heading + facing);
    const stance = this.stanceFor(rest);
    if (this.isDetailed) standOnFoot(this.view, stance);
    else this.view.stand(stance);
    this.fade(presence);
    const hasCup = rest.act === "drink";
    if (hasCup) this.view.takeOffHelmet(createCrown);
    else this.view.putOnHelmet();
    if (hasCup && !this.cup.parent) this.view.rightHand.add(this.cup);
    this.cup.visible = hasCup;
  }

  /** Moves the arms from one pose to the next, where the rider stays on the spot. */
  private stanceFor(rest: Rest): Stance {
    const to = rest.act === "picture" ? rest.pose : "";
    if (to !== this.change.to) this.change = { to, from: to && this.change.to ? this.stance : null, at: rest.seconds };
    const { from, at } = this.change;
    const share = THREE.MathUtils.smoothstep(rest.seconds - at, 0, POSE_CHANGE);
    return (this.stance = from && share < 1 ? mixStances(from, stanceOf(rest), share) : stanceOf(rest));
  }

  private fade(presence: number): void {
    this.view.root.visible = presence > 0.02;
    if (!this.isDetailed) return;
    if (this.fades.length === 0) this.ownMaterials();
    for (const { material, opacity } of this.fades) material.opacity = opacity * presence;
  }

  /** Riders share what is not in their colour, and one of them must not fade the others. */
  private ownMaterials(): void {
    const copies = new Map<THREE.Material, THREE.Material>();
    this.view.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
      const source: THREE.Material = node.material;
      if (!copies.has(source)) copies.set(source, fading(source));
      node.material = copies.get(source)!;
    });
    for (const material of copies.values()) this.fades.push({ material, opacity: material.opacity });
  }

  dispose(): void {
    this.view.root.removeFromParent();
    this.view.dispose();
    this.cup.geometry.dispose();
    (this.cup.material as THREE.Material).dispose();
    for (const dye of this.dyes) dye.dispose();
    for (const { material } of this.fades) material.dispose();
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
