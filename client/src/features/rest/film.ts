import * as THREE from "three";
import type { Game } from "../../game/game";
import type { RestPlace, RestSpot } from "../../sim/road/rest-spots";
import { VIEW_HALF_LENGTH } from "../../sim/road/roadside";

/** Metres above the ground of the faces of a group. */
const FACES = 1.2;
const PICTURE = { distance: 4.6, margin: 1, farthest: 9, fov: 50, widest: 78, height: 2.3 };
const LOWEST = 0.6;
/** Metres down for each metre ahead that a gliding camera looks. */
const GLIDE_PITCH = 0.16;
/** Metres along the road from a large building within which it would stand before a camera that looks back. */
const BUILDING_NEAR = 24;

const eye = new THREE.Vector3();
const target = new THREE.Vector3();
const group = new THREE.Vector3();
const sight = new THREE.Vector3();
const ahead = new THREE.Vector3();
const toSight = new THREE.Vector3();
const across = new THREE.Vector3();

/** From 0 for a sight below the group to 1 for one that towers over it. */
let loom = 0;
/** 1 or -1, the side to the right or left of the group that has no stall on it. */
let open = 1;

const ease = (share: number) => THREE.MathUtils.smootherstep(share, 0, 1);

function shoot({ stage, ...game }: Pick<Game, "stage" | "groundHeight">, fov: number, clear = LOWEST): void {
  const { camera } = stage;
  eye.y = Math.max(eye.y, game.groundHeight(eye.x, eye.z) + clear);
  camera.position.copy(eye);
  // An upright screen sees little to the sides, so it looks wider.
  camera.fov = camera.aspect < 1 ? Math.min(fov * 1.3, PICTURE.widest) : fov;
  camera.updateProjectionMatrix();
  camera.lookAt(target);
}

const lens = (game: Game) => ({ stage: game.stage, groundHeight: (x: number, z: number) => game.groundHeight(x, z) });

/** Sets where the group is, what it looks at, and the level directions towards that and to the right of it. */
function aim({ road }: Game, spot: RestSpot, places: readonly RestPlace[]): number {
  const along = places.map(({ s }) => s);
  const [from, to] = [Math.min(...along), Math.max(...along)];
  const middle = road.toWorld((from + to) / 2, places.reduce((sum, { d }) => sum + d, 0) / places.length);
  group.set(middle.x, middle.y, middle.z);
  const seen = road.toWorld(spot.sight.s, spot.sight.d);
  sight.set(seen.x, road.at(spot.s).y + spot.sight.height, seen.z);
  const stall = road.route.stops.find(({ s, side }) => side === spot.side && Math.abs(s - spot.s) < VIEW_HALF_LENGTH);
  open = stall && (stall.s - spot.s) * spot.side < 0 ? -1 : 1;
  loom = THREE.MathUtils.clamp(spot.sight.height / 8, 0, 1);
  ahead.copy(sight).sub(group).setY(0).normalize();
  across.set(-ahead.z, 0, ahead.x);
  return to - from;
}

const from = (start: THREE.Vector3, forward: number, right: number, up: number, out = eye) =>
  out.copy(start).addScaledVector(ahead, forward).addScaledVector(across, right).setY(start.y + up);

/** One slow move of the camera. The share goes from 0 to 1 while it lasts. */
interface Shot {
  seconds: number;
  /** Needs open land past the fence. */
  isFromOutside?: boolean;
  film(game: Game, share: number, halfWidth: number): void;
}

const SHOTS: readonly Shot[] = [
  // Rises behind the riders until the whole view opens up over their heads.
  {
    seconds: 11,
    film(game, share, halfWidth) {
      const rise = ease(share);
      from(group, -4.6 - halfWidth * 0.8 - rise * 3.2, 1.6 - 2.2 * share, 1.6 + rise * (2.9 - 2.3 * loom));
      from(group, 16, 0, 0, target).lerp(sight, 0.35 + 0.4 * loom).y = Math.max(target.y, eye.y - 6.5);
      shoot(lens(game), 52);
    },
  },
  // Glides along just past the fence, over the rice or the slope, and turns to what they came to see.
  {
    seconds: 11,
    film(game, share) {
      const glide = ease(share);
      from(group, 1 + 1.5 * share, open * (15 - 19 * glide), 2.9);
      from(eye, 20, open * (6 * glide - 14), 0, target);
      toSight.copy(sight).sub(eye).setY(0).normalize();
      target.addScaledVector(toSight, 24 * glide);
      const level = Math.hypot(target.x - eye.x, target.z - eye.z);
      const rise = (sight.y - eye.y) / Math.hypot(sight.x - eye.x, sight.z - eye.z);
      target.y = eye.y + level * THREE.MathUtils.lerp(-GLIDE_PITCH, rise, loom * glide);
      shoot(lens(game), 56, 2.2);
    },
  },
  // Looks back at the group from above the land before them.
  {
    seconds: 9,
    isFromOutside: true,
    film(game, share, halfWidth) {
      from(group, 8 + halfWidth * 1.3 - 1.6 * share, 3.4 - 5 * share, 1.9 + 0.5 * share);
      from(group, 0, 0, FACES, target);
      shoot(lens(game), 46, 1.4);
    },
  },
  // Close beside them, with their faces against the view.
  {
    seconds: 9,
    film(game, share, halfWidth) {
      from(group, -1.5 + 0.9 * share, halfWidth + 2.7, 1.45);
      from(group, 3.2 + 2 * share, -halfWidth * 0.5, 1, target);
      shoot(lens(game), 50);
    },
  },
];

/** Films those who take in the view, from a new side every few seconds. */
export function filmView(game: Game, spot: RestSpot, places: readonly RestPlace[], seconds: number): void {
  const halfWidth = aim(game, spot, places) / 2;
  const isBuilt = game.road.route.buildings?.some(({ s, d, plot }) => !plot && d * spot.side > 0 && Math.abs(s - spot.s) < BUILDING_NEAR);
  const shots = SHOTS.filter(({ isFromOutside }) => !isFromOutside || !isBuilt);
  let left = seconds % shots.reduce((sum, shot) => sum + shot.seconds, 0);
  for (const shot of shots) {
    if (left < shot.seconds) return shot.film(game, left / shot.seconds, halfWidth);
    left -= shot.seconds;
  }
}

/** A rider who stretches beside the bike, with the view before the camera. */
export function filmStretch(game: Game, spot: RestSpot, rider: THREE.Vector3, seconds: number): void {
  aim(game, spot, spot.places.slice(0, 1));
  const swing = spot.side * (0.75 - Math.min(seconds * 0.05, 1.1));
  from(rider, -Math.cos(swing) * 3.4, Math.sin(swing) * 3.4, 1.5);
  from(rider, 1.5, 0, 1, target);
  shoot(lens(game), 54);
}

/** One rider who chooses a pose, above the buttons and near enough to see the fingers. */
export function filmPose(game: Game, spot: RestSpot, rider: RestPlace, seconds: number): void {
  aim(game, spot, [rider]);
  from(group, -3 - 0.4 * loom, 0.35 * Math.sin(seconds * 0.4), 1.4 - 0.7 * loom);
  from(group, 0, 0, 0.6 + 0.15 * loom, target);
  shoot(lens(game), 50);
}

/** Everyone posing in the lower half of the picture, and what they came to see above them. */
export function filmGroup(game: Game, spot: RestSpot, places: readonly RestPlace[], seconds: number): void {
  const halfWidth = aim(game, spot, places) / 2 + PICTURE.margin;
  const { aspect } = game.stage.camera;
  const halfView = Math.tan(THREE.MathUtils.degToRad(PICTURE.fov / 2)) * aspect;
  const distance = THREE.MathUtils.clamp(halfWidth / halfView + 1, PICTURE.distance, PICTURE.farthest);
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / (distance - 0.8) / aspect));
  from(group, -distance, 0.25 * Math.sin(seconds * 0.3), PICTURE.height - loom);
  from(group, 0, 0, FACES + 0.15 + 0.9 * loom, target);
  const { camera } = game.stage;
  shoot(lens(game), PICTURE.fov);
  camera.fov = THREE.MathUtils.clamp(fov, PICTURE.fov, PICTURE.widest);
  camera.updateProjectionMatrix();
}
