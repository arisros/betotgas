import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import type { Lot } from "../sim/road/roadside";
import { bankAt, ribbon } from "./terrain";

/** Metres past the edge for bikes that the paving never sinks under the height a bike rides at. */
const RIDDEN_PAST = 1.2;
/** Metres between the painted lines of the parking places, and the ends of the lines from the centre line. */
const BAY = 1.4;
const LINE = { from: 5.4, to: 7.4, width: 0.1 };
/** Metres at each end of a place to rest over which its paving leaves the road. */
const FLARE = 5;
const FENCE = { height: 0.85, spacing: 2, thickness: 0.09, rails: [0.42, 0.78] };
const SIGN = { middle: 2.1, size: 0.62, offset: 4.9 };

/** The paving and the parking places of every lot, drawn from code so they add nothing to the download. */
export function createLots(road: Road): THREE.Object3D[] {
  if (road.lots.length === 0) return [];
  const paving = new THREE.MeshLambertMaterial({ color: 0x55565a });
  const paint = new THREE.MeshLambertMaterial({ color: 0xd9d6c8, polygonOffset: true, polygonOffsetFactor: -2 });
  const pavings: THREE.BufferGeometry[] = [];
  const lines: THREE.BufferGeometry[] = [];
  for (const lot of road.lots) {
    pavings.push(lot.kind === "shop" ? shopPaving(road, lot) : restPaving(road, lot));
    if (lot.kind === "shop") lines.push(...bayLines(road, lot));
  }
  const views = road.lots.filter(({ kind }) => kind === "view");
  const parts: THREE.Mesh[] = [
    ...pavings.map((geometry) => new THREE.Mesh(geometry, paving)),
    ...lines.map((geometry) => new THREE.Mesh(geometry, paint)),
  ];
  if (views.length > 0) {
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a5a3a });
    for (const view of views) parts.push(new THREE.Mesh(fence(road, view), wood));
    parts.push(...parkingSigns(road, views));
  }
  for (const mesh of parts) mesh.receiveShadow = true;
  return parts;
}

/** The paving lies on the ground, and never under the height a bike rides at. */
const lift = (road: Road, { edge }: Lot, s: number, d: number) =>
  Math.max(bankAt(road, s, d) + 0.04, Math.abs(d) < edge + RIDDEN_PAST ? 0.015 : -Infinity);

function shopPaving(road: Road, lot: Lot): THREE.BufferGeometry {
  const { start, end, side, back } = lot;
  const across = [TARMAC_HALF_WIDTH - 0.15, 4.4, 5.5, 6.6, 7.8, 9, 10.5, 13, 18].filter((d) => d < back).concat(back).map((d) => ({ d: side * d, y: 0 }));
  // Faces point up when d rises from one point to the next.
  if (side < 0) across.reverse();
  return ribbon(road, across, start, end, 1.5, { height: (s, d) => lift(road, lot, s, d) });
}

function bayLines(road: Road, lot: Lot): THREE.BufferGeometry[] {
  const { start, end, side } = lot;
  const line = [LINE.from, LINE.to].map((d) => ({ d: side * d, y: 0.008 }));
  if (side < 0) line.reverse();
  return Array.from({ length: Math.floor((end - start - 4) / BAY) + 1 }, (_, index) => start + 2 + index * BAY)
    .map((s) => ribbon(road, line, s, s + LINE.width, LINE.width, { height: (at, d) => lift(road, lot, at, d) }));
}

/** Metres from the centre line to the far edge of the paving, which swings out of the road and back. */
function backAt(road: Road, { start, end, side, edge, back }: Lot, s: number): number {
  const share = THREE.MathUtils.smoothstep(Math.min(s - start, end - s), 0, FLARE);
  return TARMAC_HALF_WIDTH + (road.edgeAt(s, side) + back - edge - TARMAC_HALF_WIDTH) * share;
}

function restPaving(road: Road, lot: Lot): THREE.BufferGeometry {
  const { start, end, side } = lot;
  const near = TARMAC_HALF_WIDTH - 0.15;
  const across = Array.from({ length: 8 }, (_, index) => ({ d: (side * index) / 7, y: 0 }));
  if (side < 0) across.reverse();
  const offsetOf = (s: number, share: number) => Math.sign(share || side) * (near + (backAt(road, lot, s) - near) * Math.abs(share));
  const swung: Road = { ...road, toWorld: (s, share) => road.toWorld(s, offsetOf(s, share)) };
  return ribbon(swung, across, start, end, 1, { height: (s, share) => lift(road, lot, s, offsetOf(s, share)) });
}

/** A low wooden fence behind those who pose, so the drop has an edge and the view stays open. */
function fence(road: Road, lot: Lot): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = Math.round((lot.end - lot.start - FLARE) / FENCE.spacing);
  const tops = Array.from({ length: count + 1 }, (_, index) => {
    const s = lot.start + FLARE / 2 + ((lot.end - lot.start - FLARE) * index) / count;
    const d = lot.side * (backAt(road, lot, s) - 0.15);
    const { x, y, z } = road.toWorld(s, d);
    return new THREE.Vector3(x, y + lift(road, lot, s, d), z);
  });
  for (const { x, y, z } of tops) {
    parts.push(new THREE.BoxGeometry(FENCE.thickness, FENCE.height + 0.3, FENCE.thickness).translate(x, y + FENCE.height / 2 - 0.15, z));
  }
  tops.slice(1).forEach((to, index) => {
    const from = tops[index]!;
    const middle = from.clone().add(to).multiplyScalar(0.5);
    for (const height of FENCE.rails) {
      const rail = new THREE.BoxGeometry(0.05, 0.1, from.distanceTo(to));
      const turn = new THREE.Matrix4().lookAt(from, to, THREE.Object3D.DEFAULT_UP).setPosition(middle.x, middle.y + height, middle.z);
      parts.push(rail.applyMatrix4(turn));
    }
  });
  return mergeGeometries(parts);
}

/** The blue parking sign where a rider pulls off to a view. */
function parkingSigns(road: Road, lots: readonly Lot[]): THREE.Mesh[] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#f4f6f8";
  context.fillRect(0, 0, 128, 128);
  context.fillStyle = "#1457a8";
  context.fillRect(7, 7, 114, 114);
  context.fillStyle = "#f4f6f8";
  context.font = "800 104px 'Barlow Condensed', sans-serif";
  context.textAlign = "center";
  context.fillText("P", 64, 100);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const faces: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  for (const { start, side } of lots) {
    const { x, y, z } = road.toWorld(start, side * SIGN.offset);
    const placement = new THREE.Matrix4().makeRotationY(-road.at(start).heading).setPosition(x, y, z);
    faces.push(new THREE.PlaneGeometry(SIGN.size, SIGN.size).translate(0, SIGN.middle, 0.04).applyMatrix4(placement));
    posts.push(
      new THREE.BoxGeometry(SIGN.size, SIGN.size, 0.04).translate(0, SIGN.middle, 0).applyMatrix4(placement),
      new THREE.BoxGeometry(0.07, 2.4, 0.07).translate(0, 0.9, -0.05).applyMatrix4(placement),
    );
  }
  return [
    new THREE.Mesh(mergeGeometries(faces), new THREE.MeshLambertMaterial({ map })),
    new THREE.Mesh(mergeGeometries(posts), new THREE.MeshLambertMaterial({ color: 0x6d757a })),
  ];
}
