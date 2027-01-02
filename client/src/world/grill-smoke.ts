import * as THREE from "three";
import type { Road } from "../sim/road/road";
import { facingRoad } from "./props";
import { stallOffsetAt } from "../sim/road/roadside";
import { Puffs } from "./puffs";

const GRILL_STALL = "lapak_jagung";
/** The charcoal in the model of that stall. */
const GRILL = new THREE.Vector3(0.57, 1.15, 0.97);
const SEEN_FROM = 90;
const SECONDS_BETWEEN = 0.09;
const PUFFS = 14;
const THICKNESS = 0.4;
const SMOKE = new THREE.Color(0xc9c8c4);

/** Smoke from the stalls that roast corn. Only the one near the camera smokes. */
export class GrillSmoke {
  private readonly puffs = new Puffs(PUFFS);
  readonly points = this.puffs.points;
  private readonly grills: THREE.Vector3[];
  private readonly velocity = new THREE.Vector3();
  private untilNext = 0;
  private thrown = 0;

  constructor(road: Road) {
    this.grills = road.route.stops.filter(({ stall }) => stall === GRILL_STALL).map((stop) => {
      const { s, side } = stop;
      const { x, y, z } = road.toWorld(s, side * stallOffsetAt(road.lots, stop));
      return GRILL.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, facingRoad(side) - road.at(s).heading).add({ x, y, z });
    });
  }

  update(camera: THREE.Vector3, seconds: number): void {
    this.untilNext -= seconds;
    const grill = this.grills.find((place) => place.distanceTo(camera) < SEEN_FROM);
    if (grill && this.untilNext <= 0) {
      this.untilNext = SECONDS_BETWEEN;
      const sway = Math.sin(this.thrown++ * 2.4);
      this.puffs.throwFrom(grill, this.velocity.set(0.5 + sway * 0.4, 2.6, sway * 0.5), SMOKE, THICKNESS);
    }
    this.puffs.drift(seconds);
  }
}
