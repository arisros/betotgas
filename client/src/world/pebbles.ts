import * as THREE from "three";
import { landslidesOf, screeOf } from "../content/routes/hazards/landslides";
import type { Road } from "../sim/road/road";
import { bankAt } from "./terrain";

const STONES_EACH = 9;
/** Metres from the centre line where a stone leaves the cliff. */
const FROM = 9;
const FALL_SECONDS = 1.8;
const REST_SECONDS = 1.6;
const BEHIND = 30;
const AHEAD = 160;

/** A number from 0 to 1 that every rider gets alike. */
const chance = (seed: number) => {
  const wave = Math.sin(seed * 12.9898) * 43758.5453;
  return wave - Math.floor(wave);
};

/** Where one stone is `seconds` after the ride began: on its way down, lying on the road, or nowhere. */
export function stoneAt(patch: { s: number; d: number }, stone: number, seconds: number): { s: number; d: number; lift: number; size: number } | undefined {
  const period = 5 + chance(patch.s) * 4;
  const own = chance(patch.s + stone * 7.31);
  const since = ((seconds + chance(patch.s + 1) * period - own * 0.9) % period + period) % period;
  if (since > FALL_SECONDS + REST_SECONDS) return undefined;
  const fallen = Math.min(since / FALL_SECONDS, 1);
  const side = Math.sign(patch.d);
  const to = Math.abs(patch.d) + (own - 0.5) * 1.6;
  const shrinking = Math.min((FALL_SECONDS + REST_SECONDS - since) / 0.4, 1);
  return {
    s: patch.s + (chance(patch.s + stone * 3.17) - 0.5) * 4,
    d: side * THREE.MathUtils.lerp(FROM, to, fallen ** 1.4),
    lift: Math.abs(Math.sin(fallen * Math.PI * (3 + own))) * 0.5 * (1 - fallen),
    size: (0.1 + own * 0.16) * shrinking,
  };
}

/** Pebbles that tumble off the close cliffs, and the loose stones they leave. Nothing collides with them. */
export class Pebbles {
  readonly root = new THREE.Group();
  private readonly falling: THREE.InstancedMesh;
  private readonly patches: ReturnType<typeof screeOf>;
  private seconds = 0;

  constructor(private readonly road: Road) {
    const { id } = road.route;
    this.patches = landslidesOf(id).length ? screeOf(id) : [];
    const geometry = new THREE.DodecahedronGeometry(1, 0);
    const material = new THREE.MeshLambertMaterial({ color: 0x8a7a66, flatShading: true });
    this.falling = new THREE.InstancedMesh(geometry, material, Math.max(this.patches.length * STONES_EACH, 1));
    this.falling.count = 0;
    this.falling.frustumCulled = false;
    this.root.add(this.falling);
  }

  /** The lowest graphics level drops half of the stones. */
  update(s: number, seconds: number, hasDenseScenery: boolean): void {
    this.seconds += seconds;
    const placement = new THREE.Object3D();
    let count = 0;
    for (const patch of this.patches) {
      if (patch.s < s - BEHIND || patch.s > s + AHEAD) continue;
      for (let stone = 0; stone < STONES_EACH; stone += hasDenseScenery ? 1 : 2) {
        const now = stoneAt(patch, stone, this.seconds);
        if (!now) continue;
        const { x, y, z } = this.road.toWorld(now.s, now.d);
        const ground = Math.max(bankAt(this.road, now.s, now.d), 0);
        placement.position.set(x, y + ground + now.size + now.lift, z);
        placement.rotation.set(now.d * 3, stone, now.d * 2);
        placement.scale.set(now.size, now.size * 0.7, now.size);
        placement.updateMatrix();
        this.falling.setMatrixAt(count++, placement.matrix);
      }
    }
    this.falling.count = count;
    this.falling.instanceMatrix.needsUpdate = true;
  }
}
