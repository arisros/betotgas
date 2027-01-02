import * as THREE from "three";
import type { Game } from "../../game/game";
import type { RestPlace, RestSpot } from "../../sim/road/rest-spots";

/** Metres above the ground that a group is looked at, low enough to keep their feet above the buttons. */
const LOOK = 0.95;
const ALONE = { distance: 3.9, fov: 46 };
/** Metres beside the outermost rider, and the farthest a camera stands without being on the tarmac. */
const MARGIN = 0.9;
const FARTHEST = 6.6;
const WIDEST = 82;
const LOWEST = 0.5;

const look = new THREE.Vector3();

function place({ stage, groundHeight }: Pick<Game, "stage"> & { groundHeight: (x: number, z: number) => number }, turn: number, distance: number, height: number, fov: number): void {
  const { camera } = stage;
  camera.position.set(look.x - Math.sin(turn) * distance, look.y + height, look.z + Math.cos(turn) * distance);
  camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + LOWEST);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.lookAt(look);
}

const seen = (game: Game) => ({ stage: game.stage, groundHeight: (x: number, z: number) => game.groundHeight(x, z) });

/** A slow turn around a rider who stretches or walks, from the side of the road. */
export function filmWalker(game: Game, spot: RestSpot, rider: THREE.Vector3, seconds: number): void {
  const heading = game.road.at(spot.s).heading;
  const turn = heading + spot.outlook + spot.side * (0.95 - Math.min(seconds * 0.07, 1.2));
  const isUpright = game.stage.camera.aspect < 1;
  look.copy(rider).y += 0.95;
  place(seen(game), turn, 3, 0.3, isUpright ? 66 : 52);
}

/** Everyone who sits or poses, with what they came to see behind them. */
export function filmGroup(game: Game, spot: RestSpot, places: readonly RestPlace[], seconds: number): void {
  const { road, stage } = game;
  const along = places.map(({ s }) => s);
  const [from, to] = [Math.min(...along), Math.max(...along)];
  const middle = { s: (from + to) / 2, d: places.reduce((sum, { d }) => sum + d, 0) / places.length };
  const { x, y, z } = road.toWorld(middle.s, middle.d);
  look.set(x, y + LOOK, z);
  const halfWidth = (to - from) / 2 + MARGIN;
  const halfAlone = Math.tan(THREE.MathUtils.degToRad(ALONE.fov / 2)) * stage.camera.aspect;
  const distance = Math.min(Math.max(halfWidth / halfAlone + (places.length > 1 ? 1 : 0), ALONE.distance), FARTHEST);
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / (distance - 0.5) / stage.camera.aspect));
  const turn = road.at(spot.s).heading + spot.outlook + 0.07 * Math.sin(seconds * 0.16);
  place(seen(game), turn, distance, 0.65, THREE.MathUtils.clamp(fov, ALONE.fov, WIDEST));
}
