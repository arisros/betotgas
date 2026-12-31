import * as THREE from "three";
import type { Models } from "../content/models";
import type { Rub } from "../sim/ride/rub";
import type { Road } from "../sim/road/road";
import { createCrossTraffic, type CrossTraffic } from "./cross-traffic";
import { createFork } from "./fork";
import { clearOfFork } from "./fork-view";
import { Friction } from "./friction";
import { createGravel } from "./gravel";
import { GrillSmoke } from "./grill-smoke";
import { Paragliders } from "./paragliders";
import { plantRoadside } from "./planting";
import { createPlazas } from "./plaza";
import { createPotholes } from "./potholes";
import { createPowerLine } from "./power-line";
import { createProps } from "./props";
import { Rain } from "./rain";
import { splitLargeMeshes } from "./split";
import { Scenery } from "./scenery";
import { Spray } from "./spray";
import { plantTea } from "./tea";
import { createSights } from "./sights";
import { createTown } from "./town";
import { createRoadSurface, createTerrain, type Terrain } from "./terrain";
import { createWater } from "./water";

export interface WorldView {
  camera: THREE.Vector3;
  /** Metres. */
  drawDistance: number;
  rearWheel: THREE.Vector3;
  rubs: readonly Rub[];
  s: number;
  speed: number;
}

/** Everything beside, above and on the road, except the bikes. */
export class World {
  readonly root = new THREE.Group();
  private readonly scenery = new Scenery();
  private readonly rain = new Rain();
  private readonly spray = new Spray();
  private readonly friction = new Friction();
  private readonly paragliders: Paragliders;
  private readonly grillSmoke: GrillSmoke;
  private readonly crossTraffic: CrossTraffic;
  private readonly terrain: Terrain;

  constructor(private readonly road: Road, models: Models) {
    const terrain = createTerrain(road);
    this.terrain = terrain;
    this.paragliders = new Paragliders(road);
    this.grillSmoke = new GrillSmoke(road);
    this.crossTraffic = createCrossTraffic(road);
    const clearance = clearOfFork(road);
    this.scenery.add(
      terrain.mesh, createRoadSurface(road, { clearance }), createPotholes(road), createGravel(road), plantRoadside(road, terrain, clearance),
      createProps(road, models), ...createFork(road, terrain, models),
      createPlazas(road, models), plantTea(road, terrain),createPowerLine(road), createWater(road), createTown(road, terrain), createSights(road, terrain),
    );
    splitLargeMeshes(this.scenery);
    this.scenery.settle();
    this.root.add(
      this.scenery, this.rain.lines, this.spray.points, this.friction.root, this.paragliders.root, this.grillSmoke.points,
      this.crossTraffic.root,
    );
  }

  groundHeight(x: number, z: number): number {
    return this.terrain.groundAt(x, z);
  }

  update({ camera, drawDistance, rearWheel, rubs, s, speed }: WorldView, seconds: number): void {
    this.scenery.showAround(camera, drawDistance);
    const isWet = this.road.surfaceAt(s, 0) === "wet";
    this.spray.update(rearWheel, this.road.at(s).heading, speed, isWet, seconds);
    this.friction.update(rubs, seconds);
    this.paragliders.update(seconds);
    this.grillSmoke.update(camera, seconds);
    this.crossTraffic.update(camera);
    this.rain.update(camera, this.road.route.wetZone, s, seconds);
  }
}
