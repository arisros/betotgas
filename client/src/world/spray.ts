import * as THREE from "three";
import { FlyingDrops } from "./flying-drops";
import { Puffs } from "./puffs";

const DROPS = 480;
const DROP_SECONDS = 0.6;
const MIN_SPEED = 3;
/** Metres per second at which the tyres throw all the water they can. */
const FULL_SPEED = 20;
const MIST_PER_SECOND = 64;
const MIST = new THREE.Color(0xc3ccd0);
const WHEELBASE = 1.32;
const FRONT_SHARE = 0.35;

const around = (most: number) => (Math.random() - 0.5) * 2 * most;

/** Water from both tyres on wet tarmac: fans to the sides, a plume behind the rear wheel and fine mist that hangs in the air. */
export class Spray {
  readonly root = new THREE.Group();
  private readonly drops = new FlyingDrops(DROPS, DROP_SECONDS, { color: 0xd3dadc, size: 0.026, opacity: 0.7 });
  private readonly mist = new Puffs(60);
  private readonly source = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private owedDrops = 0;
  private owedMist = 0;

  constructor() {
    this.root.add(this.drops.points, this.mist.points);
  }

  update(wheel: THREE.Vector3, heading: number, speed: number, isWet: boolean, seconds: number): void {
    const strength = isWet && speed > MIN_SPEED ? Math.min(speed / FULL_SPEED, 1) : 0;
    this.owedDrops += strength * (DROPS / DROP_SECONDS) * seconds;
    this.owedMist += strength ** 2 * MIST_PER_SECOND * seconds;
    const [aheadX, aheadZ] = [Math.sin(heading), -Math.cos(heading)];
    for (; this.owedDrops >= 1; this.owedDrops--) {
      const isFront = Math.random() < FRONT_SHARE;
      const along = (isFront ? WHEELBASE : 0) - 0.12 + around(0.1);
      const side = Math.random() < 0.5 ? -1 : 1;
      const edge = side * 0.05;
      this.source.set(wheel.x + aheadX * along - aheadZ * edge, wheel.y + 0.03, wheel.z + aheadZ * along + aheadX * edge);
      // The water leaves with a part of the speed of the bike, so it falls behind without flying back.
      const back = -speed * (0.42 + Math.random() * 0.42);
      const up = isFront ? 0.4 + Math.random() * 1.1 : 0.6 + Math.random() * (1.2 + speed * 0.13);
      const out = isFront ? side * (0.5 + Math.random() * (0.8 + speed * 0.05)) : around(0.5 + speed * 0.05);
      this.drops.throwFrom(this.source, heading, back, out, up);
    }
    for (; this.owedMist >= 1; this.owedMist--) {
      this.source.set(wheel.x - aheadX * 0.25, wheel.y + 0.12, wheel.z - aheadZ * 0.25);
      const ahead = speed * (0.7 + Math.random() * 0.25);
      this.velocity.set(aheadX * ahead + around(0.5), 0.3 + Math.random() * 0.8, aheadZ * ahead + around(0.5));
      this.mist.throwFrom(this.source, this.velocity, MIST, 0.12 + 0.24 * strength);
    }
    this.drops.fall(seconds);
    this.mist.drift(seconds);
  }
}
