import * as THREE from "three";
import type { Models } from "../content/models";
import type { Road } from "../sim/road/road";
import { clearOfRoad, forkView } from "./fork-view";
import { plantRoadside } from "./planting";
import { facingRoad, mergeModels } from "./props";
import { STALL_OFFSET } from "../sim/road/roadside";
import { createVillage } from "./village";
import { weathered } from "./weathered";
import { createRoadSurface, type Terrain } from "./terrain";

/** Metres before the fork leaves where its signboard stands, and how far left of the centre line. */
const BOARD_LEAD = 52;
const BOARD_OFFSET = 5.6;
const BOARD = { width: 2.6, height: 1.25, middle: 2.2, pixels: 128 };
/** Metres down the fork where riders are told to mind their brakes. */
const WARNING_AT = 420;

/** A signboard over the road side: the first line large, the others below it. */
function board(road: Road, s: number, d: number, lines: readonly string[], color: string, ink: string): THREE.Group {
  const { width, height, middle, pixels } = BOARD;
  const canvas = document.createElement("canvas");
  canvas.width = width * pixels;
  canvas.height = height * pixels;
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = ink;
  context.lineWidth = 6;
  context.strokeRect(9, 9, canvas.width - 18, canvas.height - 18);
  context.fillStyle = ink;
  context.textAlign = "center";
  context.textBaseline = "middle";
  lines.forEach((line, index) => {
    context.font = `700 ${index === 0 ? 52 : 30}px sans-serif`;
    context.fillText(line, canvas.width / 2, index === 0 ? 55 : 66 + index * 38, canvas.width - 30);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const group = new THREE.Group();
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height), new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.22 }),
  );
  face.position.y = middle;
  const steel = new THREE.MeshLambertMaterial({ color: 0x5d646b });
  for (const x of [-width / 2 + 0.2, width / 2 - 0.2]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, middle, 0.09), steel);
    post.position.set(x, middle / 2, -0.07);
    group.add(post);
  }
  group.add(face);
  const place = road.toWorld(s, d);
  group.position.set(place.x, place.y - 0.1, place.z);
  group.rotation.y = -road.at(s).heading;
  return group;
}

/**
 * The second way of a road: its tarmac, what grows and stands beside it, and the boards that lead into it. They come
 * apart, so that `Scenery` can leave out the far end of the fork by itself.
 */
export function createFork(road: Road, terrain: Terrain, models: Models): THREE.Object3D[] {
  const view = forkView(road);
  const { fork } = road.route;
  if (!view || !fork) return [];
  const clearance = clearOfRoad(road);
  const parts: THREE.Object3D[] = [createRoadSurface(view, { clearance, hasCentreLine: false }), plantRoadside(view, terrain, clearance)];
  for (const { s, side, stall } of view.route.stops) {
    const model = (stall && models.stalls.get(stall)) || models.warung;
    parts.push(mergeModels(view, [{ model, s, d: side * STALL_OFFSET, y: -0.1, turn: facingRoad(side) }]));
  }
  parts.push(...createVillage(view, terrain, road).map(weathered));
  const arrow = fork.side < 0 ? "◀" : "▶";
  parts.push(
    board(road, fork.at - BOARD_LEAD, fork.side * BOARD_OFFSET, [
      `${arrow} SONGGORITI`, `lewat ${fork.name} · sempit & curam`,
    ], "#1f6b43", "#f4f1e6"),
    board(view, WARNING_AT, -BOARD_OFFSET + 1.2, ["TURUNAN CURAM", "Rem jangan ditahan terus"], "#e3a51c", "#1d1c1a"),
  );
  return parts;
}
