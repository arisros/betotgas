import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { BENCH } from "../sim/road/rest-spots";
import { stallOn, type Lot } from "../sim/road/roadside";
import { bankAt, ribbon } from "./terrain";

/** Metres past the edge for bikes that the paving never sinks under the height a bike rides at. */
const RIDDEN_PAST = 1.2;
/** Metres between the painted lines of the parking places, and the ends of the lines from the centre line. */
const BAY = 1.4;
const LINE = { from: 5.4, to: 7.4, width: 0.1 };
/** Metres at each end of a place to rest over which its paving leaves the road. */
const FLARE = 5;
const FENCE = { height: 0.85, spacing: 2, thickness: 0.09, rails: [0.42, 0.78] };
/** Metres of fence left out to each side of the middle of a stall. */
const STALL_GAP = 3;

/** The paving and the parking places of every lot, drawn from code so they add nothing to the download. */
export function createLots(road: Road): THREE.Object3D[] {
  if (road.lots.length === 0) return [];
  const asphalt = new THREE.MeshLambertMaterial({ color: 0x55565a });
  const gravel = new THREE.MeshLambertMaterial({ color: 0x8b7f6b });
  const paint = new THREE.MeshLambertMaterial({ color: 0xd9d6c8, polygonOffset: true, polygonOffsetFactor: -2 });
  const lines: THREE.BufferGeometry[] = [];
  for (const lot of road.lots) {
    if (lot.kind === "shop") lines.push(...bayLines(road, lot));
  }
  const views = road.lots.filter(({ kind }) => kind === "view");
  const parts: THREE.Mesh[] = [
    ...road.lots.map((lot) => (lot.kind === "shop"
      ? new THREE.Mesh(shopPaving(road, lot), asphalt) : new THREE.Mesh(restPaving(road, lot), gravel))),
    ...lines.map((geometry) => new THREE.Mesh(geometry, paint)),
  ];
  if (views.length > 0) {
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a5a3a });
    for (const view of views) parts.push(new THREE.Mesh(mergeGeometries([...fence(road, view), ...bench(road, view)]), wood));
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
function fence(road: Road, lot: Lot): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const stall = stallOn(road.route, lot)?.s ?? Infinity;
  const count = Math.round((lot.end - lot.start - FLARE) / FENCE.spacing);
  const tops = Array.from({ length: count + 1 }, (_, index) => {
    const s = lot.start + FLARE / 2 + ((lot.end - lot.start - FLARE) * index) / count;
    const d = lot.side * (backAt(road, lot, s) - 0.15);
    const { x, y, z } = road.toWorld(s, d);
    return { s, top: new THREE.Vector3(x, y + lift(road, lot, s, d), z) };
  });
  const isBeforeStall = (s: number) => Math.abs(s - stall) < STALL_GAP;
  for (const { s, top: { x, y, z } } of tops) {
    if (isBeforeStall(s)) continue;
    parts.push(new THREE.BoxGeometry(FENCE.thickness, FENCE.height + 0.3, FENCE.thickness).translate(x, y + FENCE.height / 2 - 0.15, z));
  }
  tops.slice(1).forEach(({ s, top: to }, index) => {
    const { s: before, top: from } = tops[index]!;
    if (isBeforeStall(s) || isBeforeStall(before)) return;
    const middle = from.clone().add(to).multiplyScalar(0.5);
    for (const height of FENCE.rails) {
      const rail = new THREE.BoxGeometry(0.05, 0.1, from.distanceTo(to));
      const turn = new THREE.Matrix4().lookAt(from, to, THREE.Object3D.DEFAULT_UP).setPosition(middle.x, middle.y + height, middle.z);
      parts.push(rail.applyMatrix4(turn));
    }
  });
  return parts;
}

/** The long bench that looks out over the fence. */
function bench(road: Road, lot: Lot): THREE.BufferGeometry[] {
  const s = (lot.start + lot.end) / 2;
  const d = lot.side * (road.edgeAt(s, lot.side) + BENCH.behindEdge);
  const { x, y, z } = road.toWorld(s, d);
  const floor = y + lift(road, lot, s, d);
  const block = (width: number, height: number, length: number, top: number, along: number) =>
    new THREE.BoxGeometry(width, height, length).translate(0, top - height / 2, along).rotateY(-road.at(s).heading).translate(x, floor, z);
  return [
    block(BENCH.depth, 0.06, BENCH.length, BENCH.seat, 0),
    ...[-1, 0, 1].map((place) => block(BENCH.depth - 0.08, BENCH.seat, 0.08, BENCH.seat - 0.05, place * (BENCH.length / 2 - 0.3))),
  ];
}
