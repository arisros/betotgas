import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Models } from "../content/models";
import { TARMAC_HALF_WIDTH, type Plaza, type Road } from "../sim/road/road";
import { facingRoad, mergeModels, type Item } from "./props";
import { bankAt, fillPixels, noise, paintTexture, ribbon } from "./terrain";

const PAVING_EDGE = 12.6;
const PAVING_LIFT = 0.05;
const FENCE_OFFSET = 12.4;
const FENCE_HEIGHT = 1;
const BAY_WIDTH = 1.25;
const LETTER_HEIGHT = 1.9;
const LONGEST_NAME = 7.6;
const LETTER_LAYERS = 6;
const LETTER_GAP = 22;
const BIKE_COLORS = [0x2c3e57, 0xb9b4a6, 0x7a1f1c, 0x2f4a35, 0xc9871f, 0x23272b];

/** Interlocking concrete blocks, as on most parking areas. */
function pavingTexture(): THREE.CanvasTexture {
  return paintTexture(256, 256, [1.6, 1.6], (context) => fillPixels(context, (u, v) => {
    const row = Math.floor(v * 16);
    const along = (u * 8 + (row % 2) / 2) % 1;
    const across = (v * 16) % 1;
    const isJoint = along < 0.06 || across < 0.1;
    const block = 0.84 + 0.26 * noise(Math.floor(u * 8 + (row % 2) / 2) + 0.5, row + 0.5, 16);
    const light = 255 * block * (isJoint ? 0.62 : 0.92 + 0.12 * noise(u * 64, v * 64, 64));
    return [light, light * 0.96, light * 0.88];
  }));
}

function createPaving(road: Road, { start, end, side }: Plaza, material: THREE.Material): THREE.Mesh {
  const distances = [TARMAC_HALF_WIDTH - 0.02, 4.4, 5.8, 8, 10.4, PAVING_EDGE];
  const across = side > 0 ? distances : distances.map((distance) => -distance).reverse();
  const paving = new THREE.Mesh(
    ribbon(road, across.map((d) => ({ d, y: 0 })), start - 1, end + 1, 2, {
      height: (s, d) => (Math.abs(d) < 4 ? -0.01 : Math.max(bankAt(road, s, d), -0.12) + PAVING_LIFT),
      color: (s, d) => Array<number>(3).fill(0.82 + 0.25 * noise(s / 5, d / 4 + 9)),
    }),
    material,
  );
  paving.receiveShadow = true;
  return paving;
}

/** Turns a shape built around the origin, with its front towards +Z, to the road. */
function facing(road: Road, shape: THREE.Object3D, s: number, d: number, turn = 0): THREE.Object3D {
  const { x, y, z } = road.toWorld(s, d);
  shape.position.set(x, y - 0.12 + PAVING_LIFT, z);
  shape.rotation.y = facingRoad(Math.sign(d)) - road.at(s).heading + turn;
  return shape;
}

function box(width: number, height: number, depth: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(width, height, depth).translate(x, y, z);
}

function createFence(road: Road, { start, end, side }: Plaza): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const panels = Math.round((end - start) / 2);
  const panel = (end - start) / panels;
  for (let index = 0; index <= panels; index++) {
    const s = start + index * panel;
    const matrix = facing(road, new THREE.Object3D(), s, side * FENCE_OFFSET);
    matrix.updateMatrix();
    parts.push(box(0.12, FENCE_HEIGHT + 0.2, 0.12, 0, FENCE_HEIGHT / 2, 0).applyMatrix4(matrix.matrix));
    if (index === panels) continue;
    const middle = facing(road, new THREE.Object3D(), s + panel / 2, side * FENCE_OFFSET);
    middle.updateMatrix();
    for (const height of [0.45, 0.92]) parts.push(box(panel, 0.07, 0.07, 0, height, 0).applyMatrix4(middle.matrix));
  }
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: 0xe4ddca }));
}

/** Thick letters, made of cut-out layers. Any name works, without a font file for the 3D shapes. */
function createLetters(text: string): THREE.Group {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = "italic 800 220px 'Barlow Condensed', sans-serif";
  context.font = font;
  const widths = [...text].map((letter) => context.measureText(letter).width + LETTER_GAP);
  const width = Math.ceil(widths.reduce((sum, letter) => sum + letter, 0)) + 40;
  canvas.width = width;
  canvas.height = 200;
  context.font = font;
  context.fillStyle = "#fff";
  let left = 20;
  [...text].forEach((letter, index) => {
    context.fillText(letter, left, 180);
    left += widths[index]!;
  });
  const alphaMap = new THREE.CanvasTexture(canvas);
  alphaMap.anisotropy = 8;
  const height = Math.min(LETTER_HEIGHT, (LONGEST_NAME * 200) / width);
  const length = (height * width) / 200;
  const shape = new THREE.PlaneGeometry(length, height);
  const letters = new THREE.Group();
  const cutOut = { map: alphaMap, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide };
  const face = new THREE.MeshLambertMaterial({ ...cutOut, color: 0xffc21a, emissive: 0x6b4a00 });
  const edge = new THREE.MeshLambertMaterial({ ...cutOut, color: 0x9a2a1d });
  for (let layer = 0; layer < LETTER_LAYERS; layer++) {
    const plate = new THREE.Mesh(shape, layer === LETTER_LAYERS - 1 ? face : edge);
    plate.position.set(0, height / 2 + 0.38, layer * 0.028);
    letters.add(plate);
  }
  letters.add(new THREE.Mesh(box(length + 0.6, 0.45, 0.9, 0, 0.2, 0.15), new THREE.MeshLambertMaterial({ color: 0xcfc8b6 })));
  return letters;
}

/** A cloth banner between two bamboo poles. */
function createBanner(title: string, line: string): THREE.Group {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 224;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#b3271e";
  context.fillRect(0, 0, 1024, 224);
  context.fillStyle = "#ffc21a";
  context.fillRect(0, 196, 1024, 28);
  context.textAlign = "center";
  context.fillStyle = "#fff6dc";
  context.font = "italic 800 120px 'Barlow Condensed', sans-serif";
  context.fillText(title, 512, 112, 960);
  context.font = "600 56px 'Barlow Condensed', sans-serif";
  context.fillText(line, 512, 176, 960);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const banner = new THREE.Group();
  const poles = [-3.1, 3.1].map((x) => new THREE.CylinderGeometry(0.05, 0.07, 4, 7).translate(x, 1.9, 0));
  banner.add(
    new THREE.Mesh(new THREE.PlaneGeometry(6, 1.31).translate(0, 3, 0), new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide })),
    new THREE.Mesh(mergeGeometries(poles), new THREE.MeshLambertMaterial({ color: 0xa88a4a })),
  );
  return banner;
}

function createBenches(road: Road, places: readonly number[], d: number): THREE.Mesh {
  const parts = places.flatMap((s) => {
    const place = facing(road, new THREE.Object3D(), s, d);
    place.updateMatrix();
    return [box(1.7, 0.07, 0.42, 0, 0.46, 0), box(0.1, 0.44, 0.36, -0.65, 0.22, 0), box(0.1, 0.44, 0.36, 0.65, 0.22, 0)]
      .map((part) => part.applyMatrix4(place.matrix));
  });
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: 0x8a6a45 }));
}

function createParking(road: Road, models: Models, from: number, d: number, count: number): THREE.Object3D[] {
  const { parkedBikes } = models;
  const bikes: Item[] = Array.from({ length: count }, (_, index) => ({
    model: parkedBikes[index % parkedBikes.length]!, s: from + (index + 0.5) * BAY_WIDTH, d, y: -0.07,
    turn: facingRoad(Math.sign(d)) + Math.sin(index * 5) * 0.09, paint: BIKE_COLORS[index % BIKE_COLORS.length],
  }));
  const lines = Array.from({ length: count + 1 }, (_, index) => ribbon(
    road, [{ d: d - 1.15, y: 0 }, { d: d + 1.15, y: 0 }], from + index * BAY_WIDTH - 0.04, from + index * BAY_WIDTH + 0.04, 0.08,
    { height: () => -0.05 },
  ));
  const paint = new THREE.MeshLambertMaterial({ color: 0xeeeade, polygonOffset: true, polygonOffsetFactor: -2 });
  return [mergeModels(road, bikes), new THREE.Mesh(mergeGeometries(lines), paint)];
}

/** Where riders meet before the ride. */
function createStart(road: Road, models: Models): THREE.Object3D[] {
  const { start, side } = road.plazas.start;
  return [
    mergeModels(road, [
      { model: models.warung, s: start + 6, d: side * 9.6, y: -0.1, turn: facingRoad(side) },
      { model: models.hut, s: start + 14, d: side * 10.6, y: 0.45, turn: facingRoad(side) },
    ]),
    ...createParking(road, models, start + 19, side * 9.4, 7),
    facing(road, createBanner("TITIK KUMPUL", road.route.name.toUpperCase()), start + 33, side * 10.8),
  ];
}

/** Where riders rest after the ride, and look back over the land. */
function createFinish(road: Road, models: Models): THREE.Object3D[] {
  const { start, side } = road.plazas.finish;
  return [
    facing(road, createLetters(road.route.name.toUpperCase()), start + 21, side * 11.2),
    mergeModels(road, [
      { model: models.warung, s: start + 5.5, d: side * 9.6, y: -0.1, turn: facingRoad(side) },
      { model: models.hut, s: start + 47, d: side * 10.4, y: 0.45, turn: facingRoad(side) },
    ]),
    ...createParking(road, models, start + 9.5, side * 9.4, 5),
    createBenches(road, [start + 34, start + 39], side * 10.6),
  ];
}

export function createPlazas(road: Road, models: Models): THREE.Group {
  const group = new THREE.Group();
  const paving = new THREE.MeshLambertMaterial({ map: pavingTexture(), vertexColors: true, color: 0xb8b0a2 });
  const { start, finish } = road.plazas;
  for (const plaza of [start, finish]) group.add(createPaving(road, plaza, paving), createFence(road, plaza));
  group.add(...createStart(road, models), ...createFinish(road, models));
  group.traverse((node) => {
    if (node instanceof THREE.Mesh) node.receiveShadow = true;
  });
  return group;
}
