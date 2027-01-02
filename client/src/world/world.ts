import * as THREE from "three";
import { surfaceDetail } from "../content/surfaces";
import type { Models } from "../content/models";
import type { Rub } from "../sim/ride/rub";
import type { Road } from "../sim/road/road";
import { createCircuit } from "./circuit";
import { circuitView } from "./circuit-view";
import { createCrossTraffic, type CrossTraffic } from "./cross-traffic";
import { setDensity } from "./density";
import { createFork } from "./fork";
import { clearOfFork } from "./fork-view";
import { Friction } from "./friction";
import { createGravel } from "./gravel";
import { GrillSmoke } from "./grill-smoke";
import { landRelief } from "./land-surface";
import { Paragliders } from "./paragliders";
import { plantHills, plantRoadside } from "./planting";
import { createPlazas } from "./plaza";
import { createPotholes } from "./potholes";
import { createPowerLine } from "./power-line";
import { createProps } from "./props";
import { Rain } from "./rain";
import { Reflector } from "./reflections";
import { splitLargeMeshes } from "./split";
import { Scenery } from "./scenery";
import { Spray } from "./spray";
import { createRiver } from "./river";
import { plantTea } from "./tea";
import { setLeafLight, setPlantFade } from "./foliage";
import { VergeDetails } from "./verge-details";
import { GRASS_CLUMPS, VergeGrass } from "./verge-grass";
import { createSights } from "./sights";
import { createLots } from "./lots";
import { createViewSigns } from "./view-signs";
import { createPlayground, createTown } from "./town";
import { Pebbles } from "./pebbles";
import { TownTrees, streetTrees, type TreeAt } from "./town-trees";
import { createRoadSurface, createTerrain, type Terrain } from "./terrain";
import { createWater } from "./water";
import { weathered } from "./weathered";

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
  private readonly vergeGrass: VergeGrass[];
  private readonly vergeDetails: VergeDetails;
  private isDense = true;
  private readonly teaShoots: THREE.Group;
  private readonly playground: ReturnType<typeof createPlayground>;
  private readonly townTrees: TownTrees;
  private readonly pebbles: Pebbles;
  private readonly reflector: Reflector;

  private readonly road: Road;

  constructor(ridden: Road, models: Models) {
    const road = circuitView(ridden);
    this.road = road;
    const isCircuit = road.route.circuit !== undefined;
    const terrain = createTerrain(road);
    this.terrain = terrain;
    this.paragliders = new Paragliders(road);
    this.grillSmoke = new GrillSmoke(road);
    this.crossTraffic = createCrossTraffic(road);
    this.playground = createPlayground(road, terrain);
    this.vergeGrass = [new VergeGrass(road), new VergeGrass(road, GRASS_CLUMPS)];
    this.vergeDetails = new VergeDetails(road);
    const clearance = clearOfFork(road);
    const { tea, shoots } = plantTea(road, terrain);
    this.teaShoots = shoots;
    const water = createWater(road);
    this.reflector = new Reflector(road, water);
    this.root.userData.reflector = this.reflector;
    const trees: TreeAt[] = streetTrees(road, terrain);
    this.scenery.add(
      terrain.mesh, createRoadSurface(road, { clearance, hasCentreLine: !isCircuit }), createPotholes(road), createGravel(road), plantRoadside(road, terrain, clearance),
      plantHills(road, terrain, clearance), weathered(createProps(road, models)), ...createLots(road), ...createViewSigns(road), ...createFork(road, terrain, models),
      ...(isCircuit ? createCircuit(ridden, terrain) : [weathered(createPlazas(road, models)), createPowerLine(road)]), tea, shoots, water, weathered(createRiver(road, terrain)),
      weathered(createTown(road, terrain, trees)), createSights(road, terrain, trees),
    );
    this.townTrees = new TownTrees(models.trees ?? new Map(), trees);
    this.pebbles = new Pebbles(road);
    splitLargeMeshes(this.scenery);
    this.scenery.settle();
    this.root.add(
      this.scenery, this.rain.lines, this.spray.root, this.friction.root, this.paragliders.root, this.grillSmoke.points,
      this.crossTraffic.root, this.townTrees.root, this.pebbles.root, ...this.vergeGrass.map(({ mesh }) => mesh),
      ...this.vergeDetails.meshes,
    );
    if (this.playground) this.root.add(this.playground.root);
  }

  groundHeight(x: number, z: number): number {
    return this.terrain.groundAt(x, z);
  }

  update({ camera, drawDistance, rearWheel, rubs, s, speed }: WorldView, seconds: number): void {
    this.scenery.showAround(camera, drawDistance);
    this.reflector.at(s);
    // The stage writes what the graphics level allows on the scene.
    const hasFullPlants = this.root.parent?.userData.hasFullPlants !== false;
    const hasDenseScenery = this.root.parent?.userData.hasDenseScenery !== false;
    if (hasDenseScenery !== this.isDense) setDensity(this.scenery, hasDenseScenery);
    this.isDense = hasDenseScenery;
    for (const grass of this.vergeGrass) grass.update(s, hasFullPlants, hasDenseScenery);
    this.vergeDetails.update(s, hasDenseScenery);
    this.teaShoots.visible = hasFullPlants;
    this.townTrees.update(s);
    this.pebbles.update(s, seconds, hasDenseScenery);
    setLeafLight(hasFullPlants);
    setPlantFade(hasFullPlants);
    surfaceDetail.value = this.root.parent?.userData.hasFullSurfaces === false ? 0 : 1;
    landRelief.value = surfaceDetail.value;
    const isWet = this.road.surfaceAt(s, 0) === "wet";
    this.spray.update(rearWheel, this.road.at(s).heading, speed, isWet, seconds);
    this.friction.update(rubs, seconds);
    this.paragliders.update(seconds);
    this.grillSmoke.update(camera, seconds);
    this.crossTraffic.update(camera);
    this.playground?.update(seconds);
    this.rain.update(camera, this.road.route.wetZone, s, seconds);
  }
}
