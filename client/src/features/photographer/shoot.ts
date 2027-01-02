import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import type { Game } from "../../game/game";
import { printPhoto } from "../../game/print-photo";
import type { PhotographerFigure } from "./figure";
import { frameBike, frameFall } from "./framing";

const camera = new PerspectiveCamera(40, 1, 0.5, 340);
const target = new Vector3();

/** Draws the scene once from the lens and copies it off the canvas before the normal frame covers it. */
export function takePhoto({ stage, bike, ride, road }: Game, figure: PhotographerFigure, caption: string): Promise<Blob | null> {
  const { renderer, scene } = stage;
  const canvas = renderer.domElement;
  const aspect = canvas.width > canvas.height ? 3 / 2 : 4 / 5;
  const width = Math.min(canvas.width, canvas.height * aspect);
  const height = width / aspect;

  camera.aspect = canvas.width / canvas.height;
  const rider = bike.fallenRider;
  target.copy(bike.root.position).setY(bike.root.position.y + (rider ? 0.5 : 0.95));
  if (rider) frameFall(camera, road, { s: ride.s, d: ride.d, middle: target }, rider, aspect);
  else frameBike(camera, figure.lens, target, aspect);
  // The print is cut out of the middle of the canvas.
  const halfView = Math.tan(MathUtils.degToRad(camera.fov / 2));
  camera.fov = MathUtils.radToDeg(2 * Math.atan((halfView * canvas.height) / height));
  camera.updateProjectionMatrix();

  const wasFromCockpit = bike.rearView !== null;
  const { autoUpdate } = renderer.shadowMap;
  bike.showFromCockpit(false);
  figure.root.visible = false;
  renderer.shadowMap.autoUpdate = false;
  renderer.render(scene, camera);
  renderer.shadowMap.autoUpdate = autoUpdate;
  figure.root.visible = true;
  bike.showFromCockpit(wasFromCockpit);

  return printPhoto(canvas, width, height, caption);
}
