import * as THREE from "three";
import { landslidesOf } from "../content/routes/hazards/landslides";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HOME } from "../content/homes";
import type { Models } from "../content/models";
import { BARRIER_OFFSET, FINISH_MARGIN, type Road } from "../sim/road/road";
import { lonelyStops, lotAt, places, STALL_OFFSET, stallOffsetAt, type PlaceKind } from "../sim/road/roadside";
import type { Building } from "../sim/road/route";
import { detailMaterial, markExtras } from "./density";
import { moveWind } from "./foliage";
import { createHomes, type Home } from "./homes";
import { bundGrass, PADDY_SOIL, paddyWater, plantRice, RICE_GREENS, type Planted } from "./paddy";
import { PADDY_FAR, PADDY_NEAR, paddiesOf } from "./paddy-land";
import { bankAt, bankHeight, type RoadsidePad } from "./terrain";

const SIGN_OFFSET = 5.6;
/** Out of the way of a bike that pulls onto a forecourt. */
const OPEN_SIGN_OFFSET = 6.4;
const SHARP_BEND = 0.011;

function chevronMaterial(): THREE.MeshLambertMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 128;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#e3a51c";
  context.fillRect(0, 0, 96, 128);
  context.fillStyle = "#1d1c1a";
  context.beginPath();
  for (const [x, y] of [[20, 14], [52, 14], [82, 64], [52, 114], [20, 114], [50, 64]] as const) context.lineTo(x, y);
  context.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 });
}

function createLandmarks(road: Road, models: Models): THREE.Group {
  const landmarks = new THREE.Group();
  const place = (model: THREE.Object3D, s: number, d: number, turn: number) => {
    const copy = model.clone(true);
    const { x, y, z } = road.toWorld(s, d);
    copy.position.set(x, y - 0.1, z);
    copy.rotation.y = turn - road.at(s).heading;
    landmarks.add(copy);
    return copy;
  };
  // A circuit has its own gantries and boards.
  if (road.route.circuit) return landmarks;
  place(models.gate, 28, 0, 0);
  place(models.arrivalGate, road.length - FINISH_MARGIN, 0, 0);
  for (const stop of lonelyStops(road.route)) {
    const { s, side, stall } = stop;
    const d = side * stallOffsetAt(road.lots, stop);
    if (stall) landmarks.add(mergeModels(road, [{ model: models.stalls.get(stall)!, s, d, y: -0.1, turn: facingRoad(side) }]));
    else place(models.warung, s, d, facingRoad(side));
  }
  for (let s = 60; s < road.length - 60; s++) {
    const isBend = (at: number) => Math.abs(road.at(at).curvature) >= SHARP_BEND;
    if (isBend(s) || !isBend(s + 1)) continue;
    const signAt = beforeLot(road, s - 24, -1);
    const isOpen = isForecourt(road, signAt, -1);
    const sign = place(models.curveSign, signAt, -(isOpen ? OPEN_SIGN_OFFSET : SIGN_OFFSET), 0);
    if (road.at(s + 1).curvature < 0) sign.scale.x = -1;
  }
  return landmarks;
}

/** A sign stands before a lot and not among the bikes that park on it. */
const beforeLot = (road: Road, s: number, side: number) => Math.min(s, (lotAt(road.lots, s, side)?.start ?? Infinity) - 1);

const isForecourt = (road: Road, s: number, side: number) =>
  road.openings(side).some(({ start, end }) => s > start && s < end);

function createChevrons(road: Road): THREE.Mesh[] {
  if (road.route.circuit) return [];
  const boards: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  for (let s = 40 - Math.floor((40 - road.start) / 11) * 11; s < road.end; s += 11) {
    const { curvature, heading } = road.at(s);
    if (Math.abs(curvature) < SHARP_BEND) continue;
    const bendSide = Math.sign(curvature);
    // A forecourt has no boards in it.
    if (isForecourt(road, s, -bendSide)) continue;
    const { x, y, z } = road.toWorld(s, -bendSide * SIGN_OFFSET);
    const board = new THREE.PlaneGeometry(0.62, 0.8);
    if (bendSide < 0) {
      const uv = board.getAttribute("uv");
      for (let index = 0; index < uv.count; index++) uv.setX(index, 1 - uv.getX(index));
    }
    boards.push(board.rotateY(-heading - bendSide * 0.35).translate(x, y + 1.55, z));
    posts.push(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6).translate(x, y + 0.65, z));
  }
  const steel = new THREE.MeshLambertMaterial({ color: 0x6d757a });
  return [new THREE.Mesh(mergeGeometries(boards), chevronMaterial()), new THREE.Mesh(mergeGeometries(posts), steel)];
}

const GUIDE_POST_SPACING = 10;
const GUIDE_POST_OFFSET = BARRIER_OFFSET + 0.75;
const GUIDE_POSTS_PER_MESH = 48;

function guidePostGeometry(): THREE.BufferGeometry {
  const part = (height: number, y: number, shade: number) => {
    const box = new THREE.BoxGeometry(0.2, height, 0.2).translate(0, y, 0);
    const colors = new Float32Array(box.getAttribute("position").count * 3).fill(shade);
    return box.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  };
  return mergeGeometries([part(0.75, 0.2, 0.85), part(0.22, 0.685, 0.03), part(0.16, 0.875, 0.85)]);
}

/** Posts in stretches of road. The denser picture has one more halfway between each two. */
function createGuidePosts(road: Road): THREE.InstancedMesh[] {
  if (!road.route.guidePosts) return [];
  const post = guidePostGeometry();
  const material = detailMaterial();
  const white = new THREE.Color(1, 1, 1);
  const halfway = GUIDE_POST_SPACING / 2;
  const places = { sparse: [] as THREE.Matrix4[], extra: [] as THREE.Matrix4[] };
  for (let index = 2, s = road.start + GUIDE_POST_SPACING; s < road.end; index++, s = road.start + index * halfway) {
    for (const side of [-1, 1]) {
      const isOnPad = road.pads.some((pad) => pad.side === side && Math.abs(pad.s - s) < PLANT_CLEARANCE);
      if (isOnPad || road.cliffShareAt(s, side) > 0 || isForecourt(road, s, side)) continue;
      const { x, y, z } = road.toWorld(s, side * GUIDE_POST_OFFSET);
      places[index % 2 ? "extra" : "sparse"].push(new THREE.Matrix4().makeRotationY(-road.at(s).heading).setPosition(x, y, z));
    }
  }
  const meshes: THREE.InstancedMesh[] = [];
  const chunks = Math.ceil(places.sparse.length / GUIDE_POSTS_PER_MESH);
  for (let chunk = 0; chunk < chunks; chunk++) {
    const [sparse, extra] = [places.sparse, places.extra].map((all) =>
      all.slice(Math.floor((chunk * all.length) / chunks), Math.floor(((chunk + 1) * all.length) / chunks)));
    const mesh = new THREE.InstancedMesh(post, material, sparse!.length + extra!.length);
    [...sparse!, ...extra!].forEach((matrix, index) => {
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, white);
    });
    markExtras(mesh, sparse!.length);
    meshes.push(mesh);
  }
  return meshes;
}

/** Plants stay this far from a stop along the road. */
const PLANT_CLEARANCE = 5;

const random = THREE.MathUtils.seededRandom;
const between = (low: number, high: number) => low + random() * (high - low);

interface Field {
  side: -1 | 1;
  from: number;
  to: number;
}

function fieldsOf(road: Road, run: RoadsidePad[]): (Field & { isUphill: boolean })[] {
  return ([-1, 1] as const).flatMap((side) => {
    const along = run.filter((stop) => stop.side === side).map(({ s }) => s);
    if (along.length === 0) return [];
    const from = Math.min(...along) - PLANT_CLEARANCE;
    const to = Math.max(...along) + PLANT_CLEARANCE;
    return [{ side, from, to, isUphill: road.cliffShareAt((from + to) / 2, side) > 0.5 && road.flatShareAt((from + to) / 2, side) < 0.5 }];
  });
}

interface EdgePoint {
  /** Metres from the centre of the road, on either side. */
  distance: number;
  y: number;
  color: THREE.Color;
}

/** A surface along the road. The outline has the same number of points everywhere and runs away from the road. */
function sweep(
  road: Road, { side, from, to }: Field, spacing: number, outline: (s: number) => EdgePoint[],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const steps = Math.max(Math.ceil((to - from) / spacing), 1);
  for (let step = 0; step <= steps; step++) {
    const s = from + ((to - from) * step) / steps;
    const points = outline(s);
    let across = 0;
    points.forEach(({ distance, y, color }, index) => {
      const world = road.toWorld(s, side * distance);
      const previous = points[index - 1];
      if (previous) across += Math.hypot(distance - previous.distance, y - previous.y);
      positions.push(world.x, world.y + y, world.z);
      uvs.push(across, s);
      colors.push(color.r, color.g, color.b);
      if (step === steps || index + 1 === points.length) return;
      const near = step * points.length + index;
      const far = near + points.length;
      if (side > 0) indices.push(near, near + 1, far, near + 1, far + 1, far);
      else indices.push(near, far, near + 1, near + 1, far, far + 1);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A box that stands across the road direction, such as the dyke between two paddies. */
function wallAcross(
  road: Road, side: number, s: number, [near, far]: [number, number], [bottom, top]: [number, number], color: THREE.Color,
): THREE.BufferGeometry {
  const { x, y, z } = road.toWorld(s, (side * (near + far)) / 2);
  const wall = new THREE.BoxGeometry(far - near, top - bottom, 0.36)
    .rotateY(-road.at(s).heading)
    .translate(x, y + (top + bottom) / 2, z);
  const colors = Array.from({ length: wall.getAttribute("position").count }, () => [color.r, color.g, color.b]).flat();
  return wall.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

/** Small light and dark leaves, to be coloured by the surface below. */
function leafMaterial(): THREE.MeshLambertMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#8c8c8c";
  context.fillRect(0, 0, 256, 256);
  for (let leaf = 0; leaf < 2600; leaf++) {
    const shade = between(70, 255);
    context.fillStyle = `rgb(${shade} ${shade} ${shade * 0.86})`;
    context.beginPath();
    context.ellipse(random() * 256, random() * 256, between(4, 8), between(1.6, 3), random() * Math.PI, 0, Math.PI * 2);
    context.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.setScalar(0.7);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshLambertMaterial({ map, vertexColors: true });
}

export interface Item {
  model: THREE.Object3D;
  s: number;
  d: number;
  y: number;
  turn: number;
  /** Replaces the colour of the material `wall`. */
  wall?: number;
  /** Replaces the colour of the material `paint`. */
  paint?: number;
}

/** Model files hold small whole numbers, which cannot be moved far from the origin. */
function inFloats(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.Float32BufferAttribute {
  const numbers = Array.from({ length: attribute.count * 3 }, (_, index) => attribute.getComponent(Math.floor(index / 3), index % 3));
  return new THREE.Float32BufferAttribute(numbers, 3);
}

/** Many models in one mesh, so a whole place costs one draw call. */
export function mergeModels(road: Road, items: Item[]): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const { model, s, d, y, turn, wall, paint } of items) {
    const replaced: Record<string, number | undefined> = { wall, paint };
    const world = road.toWorld(s, d);
    const placement = new THREE.Matrix4()
      .makeRotationY(turn - road.at(s).heading)
      .setPosition(world.x, world.y + y, world.z);
    model.updateMatrixWorld(true);
    model.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const { name, color } = node.material as THREE.MeshStandardMaterial;
      const tint = replaced[name] === undefined ? color : new THREE.Color(replaced[name]);
      const source: THREE.BufferGeometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
      const part = new THREE.BufferGeometry();
      part.setAttribute("position", inFloats(source.getAttribute("position")));
      part.setAttribute("normal", inFloats(source.getAttribute("normal")));
      const colors = Array.from({ length: source.getAttribute("position").count }, () => [tint.r, tint.g, tint.b]).flat();
      part.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      parts.push(part.applyMatrix4(node.matrixWorld).applyMatrix4(placement));
    });
  }
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
}

export const facingRoad = (side: number) => (side < 0 ? Math.PI / 2 : -Math.PI / 2);

const LONGSOR_SIGN = { width: 1.5, height: 1.1, offset: 5.7, middle: 1.7 };
/** Metres before a close cliff that its warning stands. */
export const LONGSOR_SIGN_LEAD = 35;

/** "Awas Longsor" before every close cliff. The boards share one material, so they cost two draw calls. */
function createLandslideSigns(road: Road): THREE.Mesh[] {
  const landslides = landslidesOf(road.route.id);
  if (landslides.length === 0) return [];
  const { width, height, offset, middle } = LONGSOR_SIGN;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 188;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#e9b514";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = context.fillStyle = "#17150f";
  context.lineWidth = 9;
  context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  context.textAlign = "center";
  context.font = "800 62px 'Barlow Condensed', sans-serif";
  context.fillText("AWAS", canvas.width / 2, 78, 220);
  context.fillText("LONGSOR", canvas.width / 2, 146, 220);
  const faces: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  for (const { start } of landslides) {
    const at = Math.max(beforeLot(road, start - LONGSOR_SIGN_LEAD, -1), 0);
    const { x, y, z } = road.toWorld(at, -offset);
    const placement = new THREE.Matrix4().makeRotationY(0.12 - road.at(at).heading).setPosition(x, y, z);
    faces.push(new THREE.PlaneGeometry(width, height).translate(0, middle, 0.05).applyMatrix4(placement));
    posts.push(new THREE.BoxGeometry(width + 0.06, height + 0.06, 0.06).translate(0, middle, 0).applyMatrix4(placement));
    posts.push(new THREE.BoxGeometry(0.09, middle, 0.09).translate(0, middle / 2, -0.06).applyMatrix4(placement));
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return [
    new THREE.Mesh(
      mergeGeometries(faces), new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 }),
    ),
    new THREE.Mesh(mergeGeometries(posts), new THREE.MeshLambertMaterial({ color: 0x6d757a })),
  ];
}

const NAME_SIGN = { width: 2.3, height: 0.62, offset: 6.3, middle: 2.3, pixels: 128 };
/** Metres before a landmark, so a rider reads the name first. */
const NAME_SIGN_LEAD = 25;

/** The name of every landmark on a brown board. All boards share one texture, so they cost two draw calls. */
function createNameSigns(road: Road): THREE.Mesh[] {
  const { landmarks = [] } = road.route;
  if (landmarks.length === 0) return [];
  const { width, height, offset, middle, pixels } = NAME_SIGN;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = pixels * landmarks.length;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#5b3218";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = context.fillStyle = "#f4efe2";
  context.lineWidth = 6;
  context.textAlign = "center";
  context.font = "800 74px 'Barlow Condensed', sans-serif";
  const faces: THREE.BufferGeometry[] = [];
  const frames: THREE.BufferGeometry[] = [];
  landmarks.forEach(({ s, name }, index) => {
    const top = index * pixels;
    context.strokeRect(9, top + 9, canvas.width - 18, pixels - 18);
    context.fillText(name, canvas.width / 2, top + 88, 460);
    const at = Math.max(beforeLot(road, s - NAME_SIGN_LEAD, -1), 0);
    const { x, y, z } = road.toWorld(at, -offset);
    const placement = new THREE.Matrix4().makeRotationY(0.2 - road.at(at).heading).setPosition(x, y, z);
    const face = new THREE.PlaneGeometry(width, height).translate(0, middle, 0.05);
    const uv = face.getAttribute("uv");
    for (let corner = 0; corner < uv.count; corner++) uv.setY(corner, 1 - (index + 1 - uv.getY(corner)) / landmarks.length);
    faces.push(face.applyMatrix4(placement));
    for (const part of [
      new THREE.BoxGeometry(width + 0.08, height + 0.08, 0.06).translate(0, middle, 0),
      new THREE.BoxGeometry(0.08, 3.4, 0.08).translate(-0.8, 0.9, -0.06),
      new THREE.BoxGeometry(0.08, 3.4, 0.08).translate(0.8, 0.9, -0.06),
    ]) frames.push(part.applyMatrix4(placement));
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return [
    new THREE.Mesh(
      mergeGeometries(faces), new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 }),
    ),
    new THREE.Mesh(mergeGeometries(frames), new THREE.MeshLambertMaterial({ color: 0x6d757a })),
  ];
}

/** A painted board on two posts, outside the bend before the place, where a rider already looks. */
function createBoard(road: Road, run: RoadsidePad[], title: string, line: string): THREE.Group {
  const fields = fieldsOf(road, run);
  const outside = road.at(run[0]!.s - 20).curvature < 0 ? 1 : -1;
  const { side, from } = fields.find((field) => field.side === outside) ?? fields[0]!;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 224;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#1f4a38";
  context.fillRect(0, 0, 512, 224);
  context.strokeStyle = "#f0e6cc";
  context.lineWidth = 6;
  context.strokeRect(14, 14, 484, 196);
  context.textAlign = "center";
  context.fillStyle = "#f5c542";
  context.font = "italic 800 92px 'Barlow Condensed', sans-serif";
  context.fillText(title, 256, 112, 450);
  context.fillStyle = "#f0e6cc";
  context.font = "italic 800 46px 'Barlow Condensed', sans-serif";
  context.fillText(line, 256, 176, 450);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const wood = new THREE.MeshLambertMaterial({ color: 0x4b3a2a });
  const face = new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 });
  const board = new THREE.Group();
  board.add(
    new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.92).translate(0, 2.45, 0.05), face),
    new THREE.Mesh(
      mergeGeometries([
        new THREE.BoxGeometry(2.2, 1.02, 0.06).translate(0, 2.45, 0),
        new THREE.BoxGeometry(0.1, 3.2, 0.1).translate(-0.8, 1.35, -0.06),
        new THREE.BoxGeometry(0.1, 3.2, 0.1).translate(0.8, 1.35, -0.06),
      ]),
      wood,
    ),
  );
  const { x, y, z } = road.toWorld(from, side * 6.2);
  board.position.set(x, y - 0.12, z);
  board.rotation.y = -road.at(from).heading - side * 0.25;
  return board;
}

const BUND = new THREE.Color(0x7f9546);
const SOIL = new THREE.Color(0x7d6946);

/** Stairs up a hill. Above a valley they stay level, since a stop there ends at a steep drop. */
const HILL_TERRACES = { levels: 5, rise: 0.5, back: 15.8 };
const VALLEY_TERRACES = { levels: 4, rise: 0, back: 13 };

/** Rice in shallow water, with a few paddies that were only just planted. */
function createRiceTerraces(road: Road, run: RoadsidePad[], models: Models): THREE.Object3D[] {
  const earth: THREE.BufferGeometry[] = [];
  const water: THREE.BufferGeometry[] = [];
  const huts: Item[] = [];
  const tufts: Planted[] = [];
  const edges: THREE.Vector3[] = [];
  const placement = new THREE.Object3D();

  for (const field of fieldsOf(road, run)) {
    const { side, from, to, isUphill } = field;
    const { levels: levelCount, rise, back } = isUphill ? HILL_TERRACES : VALLEY_TERRACES;
    const levels = Array.from({ length: levelCount }, (_, level) => level);
    const surface = (level: number) => 0.12 + level * rise;
    const edge = (level: number, s: number) =>
      level === levelCount ? back : 6.2 + level * 1.7 + 0.3 * Math.sin(s / 6 + level * 1.9);
    earth.push(sweep(road, field, 1.8, (s) => levels.flatMap((level) => {
      const near = edge(level, s);
      return [
        { distance: near, y: level ? surface(level - 1) - 0.05 : -0.4, color: PADDY_SOIL },
        { distance: near + 0.1, y: surface(level) + 0.14, color: BUND },
        { distance: near + 0.36, y: surface(level) + 0.14, color: BUND },
        { distance: near + 0.44, y: surface(level) - 0.05, color: SOIL },
      ];
    }).concat({ distance: back, y: surface(levelCount - 1) - 0.05, color: SOIL })));

    const hutStop = (from + to) / 2;
    if (isUphill) huts.push({ model: models.hut, s: hutStop, d: side * 10.5, y: surface(2) - 0.35, turn: facingRoad(side) });
    for (const level of levels) {
      const y = surface(level);
      for (let s = from; s < to; s += 0.24) {
        // On top of the bund and down its face.
        const isOnTop = random() < 0.6;
        const place = road.toWorld(s, side * (edge(level, s) + (isOnTop ? between(0.08, 0.4) : between(0, 0.06))));
        edges.push(new THREE.Vector3(place.x, place.y + y + (isOnTop ? 0.1 : between(-0.3, 0)), place.z));
      }
      water.push(sweep(road, field, 1.8, (s) => [
        { distance: edge(level, s) + 0.4, y, color: BUND },
        { distance: edge(level + 1, s) + 0.05, y, color: BUND },
      ]));
      for (const end of [from, to]) earth.push(wallAcross(road, side, end, [edge(level, end), back], [-0.4, y + 0.14], BUND));

      let start = from;
      while (start < to) {
        const end = to - start < 14 ? to : start + between(8, 13);
        if (end < to) {
          const width: [number, number] = [edge(level, end) + 0.2, edge(level + 1, end) + 0.05];
          earth.push(wallAcross(road, side, end, width, [y - 0.1, y + 0.14], BUND));
        }
        const isFlooded = random() < 0.3;
        const color = RICE_GREENS[Math.floor(random() * RICE_GREENS.length)]!;
        for (let s = start + 0.45; s < end - 0.3; s += isFlooded ? 0.8 : 0.42) {
          const last = Math.min(edge(level + 1, s) - 0.1, back - 0.8);
          for (let distance = edge(level, s) + 0.62; distance < last; distance += 0.38) {
            if (isUphill &&Math.abs(s - hutStop) < 1.5 && Math.abs(distance - 10.5) < 1.4) continue;
            const world = road.toWorld(s + between(-0.07, 0.07), side * (distance + between(-0.05, 0.05)));
            placement.position.set(world.x, world.y + y - 0.03, world.z);
            placement.rotation.y = random() * Math.PI * 2;
            placement.scale.setScalar(isFlooded ? between(0.32, 0.42) : between(0.66, 0.84));
            placement.updateMatrix();
            tufts.push({ matrix: placement.matrix.clone(), color: color.clone().multiplyScalar(between(0.85, 1.1)) });
          }
        }
        start = end;
      }
    }
  }
  const pond = new THREE.Mesh(mergeGeometries(water), paddyWater());
  pond.onBeforeRender = moveWind;
  return [
    new THREE.Mesh(mergeGeometries(earth), leafMaterial()), pond, plantRice(tufts), bundGrass(edges, random),
    ...(huts.length ? [mergeModels(road, huts)] : []),
  ];
}

const PADDY_LEVELS = 5;
const PADDY_WIDTH = (PADDY_FAR - PADDY_NEAR) / PADDY_LEVELS;
/** Metres a level stands above the one before it, on land that is flat. */
const PADDY_RISE = 0.22;
/** Only the levels beside the road have single plants. Further out the colour of the plot is enough. */
const PADDY_PLANTED_LEVELS = 2;

/** Terraces that follow the land: stepping down into a valley, and gently up across flat ground. */
function createPaddies(road: Road): THREE.Object3D[] {
  const paddies = paddiesOf(road);
  if (paddies.length === 0) return [];
  const earth: THREE.BufferGeometry[] = [];
  const water: THREE.BufferGeometry[] = [];
  const tufts: Planted[] = [];
  const edges: THREE.Vector3[] = [];
  const placement = new THREE.Object3D();

  for (const field of paddies) {
    const { side, from, to } = field;
    const edge = (level: number, s: number) =>
      PADDY_NEAR + level * PADDY_WIDTH + (level && level < PADDY_LEVELS ? 0.8 * Math.sin(s / 9 + level * 1.7) : 0);
    const ground = (s: number, distance: number) => bankAt(road, s, side * distance);
    const surface = (level: number, s: number) =>
      ground(s, edge(level, s)) + 0.14 + level * PADDY_RISE * road.flatShareAt(s, side);
    earth.push(sweep(road, field, 3, (s) => Array.from({ length: PADDY_LEVELS + 1 }, (_, level) => {
      const near = edge(level, s);
      const inner = level ? surface(level - 1, s) : ground(s, near) - 0.3;
      const outer = level < PADDY_LEVELS ? surface(level, s) : ground(s, near + 0.5) - 0.4;
      const top = Math.max(inner, outer) + 0.14;
      return [
        { distance: near, y: inner - 0.05, color: SOIL },
        { distance: near + 0.1, y: top, color: BUND },
        { distance: near + 0.36, y: top, color: BUND },
        { distance: near + 0.44, y: outer - 0.05, color: SOIL },
      ];
    }).flat()));

    for (let level = 0; level < PADDY_LEVELS; level++) {
      for (let s = from; level <= PADDY_PLANTED_LEVELS && s < to; s += 0.3) {
        const place = road.toWorld(s, side * (edge(level, s) + between(0.05, 0.42)));
        const top = Math.max(level ? surface(level - 1, s) : ground(s, edge(level, s)) - 0.3, surface(level, s)) + 0.1;
        edges.push(new THREE.Vector3(place.x, place.y + top, place.z));
      }
      let start = from;
      while (start < to) {
        const end = to - start < 20 ? to : start + between(10, 17);
        const plot = { side, from: start, to: end };
        const isFlooded = random() < 0.28;
        const color = RICE_GREENS[Math.floor(random() * RICE_GREENS.length)]!;
        (isFlooded ? water : earth).push(sweep(road, plot, 3, (s) => [
          { distance: edge(level, s) + 0.4, y: surface(level, s), color },
          { distance: edge(level + 1, s) + 0.05, y: surface(level, s), color },
        ]));
        if (end < to) {
          const y = surface(level, end);
          earth.push(wallAcross(road, side, end, [edge(level, end) + 0.2, edge(level + 1, end) + 0.05], [y - 0.4, y + 0.14], BUND));
        }
        if (level < PADDY_PLANTED_LEVELS) {
          for (let s = start + 0.5; s < end - 0.4; s += isFlooded ? 1.7 : 0.85) {
            const last = edge(level + 1, s) - 0.2;
            for (let distance = edge(level, s) + 0.7; distance < last; distance += isFlooded ? 1.1 : 0.65) {
              const at = s + between(-0.15, 0.15);
              const world = road.toWorld(at, side * (distance + between(-0.1, 0.1)));
              placement.position.set(world.x, world.y + surface(level, at) - 0.03, world.z);
              placement.rotation.y = random() * Math.PI * 2;
              placement.scale.setScalar(isFlooded ? between(0.38, 0.5) : between(0.8, 1.05));
              placement.updateMatrix();
              tufts.push({ matrix: placement.matrix.clone(), color: color.clone().multiplyScalar(between(0.95, 1.25)) });
            }
          }
        }
        start = end;
      }
    }
    for (const end of [from, to]) {
      for (let level = 0; level < PADDY_LEVELS; level++) {
        const y = surface(level, end);
        const low = Math.min(ground(end, edge(level, end)), ground(end, edge(level + 1, end)));
        earth.push(wallAcross(road, side, end, [edge(level, end), edge(level + 1, end)], [low - 0.4, y + 0.14], BUND));
      }
    }
  }
  const pond = new THREE.Mesh(mergeGeometries(water), paddyWater());
  pond.onBeforeRender = moveWind;
  return [new THREE.Mesh(mergeGeometries(earth), leafMaterial()), pond, plantRice(tufts), bundGrass(edges, random)];
}

const TEA_COLORS = [0x5f8a34, 0x6c963a, 0x547d30].map((hex) => new THREE.Color(hex));
const TEA_SHADE = new THREE.Color(0x24381a);
const TEA_ROW_SPACING = 1.45;

/** Clipped hedges in long rows, on a slope above the road and on flat land below it. */
function createTeaField(road: Road, run: RoadsidePad[], models: Models): THREE.Object3D[] {
  const field: THREE.BufferGeometry[] = [];
  const huts: Item[] = [];
  for (const { side, from, to, isUphill } of fieldsOf(road, run)) {
    const ground = (s: number, distance: number) => {
      const bank = bankHeight(road.route.stops, s, side * distance, road.cliffShareAt(s, side), road.flatShareAt(s, side));
      const slope = isUphill ? 0.42 * Math.max(distance - 6.4, 0) - 0.1 : bank;
      return Math.max(slope, bank);
    };
    if (isUphill) {
      field.push(sweep(road, { side, from, to }, 2, (s) => [6.2, 8, 10, 12, 14, 16].map((distance) => (
        { distance, y: ground(s, distance) + (distance < 7 ? -0.2 : 0.02), color: SOIL }
      ))));
      for (const end of [from, to]) field.push(wallAcross(road, side, end, [9, 15], [-0.4, 1.2], SOIL));
    }
    const path = between(from + 14, to - 14);
    if (isUphill) huts.push({ model: models.hut, s: path, d: side * 9.6, y: ground(path, 9.6) - 0.3, turn: facingRoad(side) });
    const gap = isUphill ? 2 : 0.7;
    for (let row = 0; row < 6; row++) {
      const middle = 6.95 + row * TEA_ROW_SPACING;
      for (const [start, end] of [[from + between(0, 0.8), path - gap], [path + gap, to - between(0, 0.8)]] as const) {
        const color = TEA_COLORS[Math.floor(random() * TEA_COLORS.length)]!;
        field.push(sweep(road, { side, from: start, to: end }, 0.9, (s) => {
          const share = Math.sqrt(THREE.MathUtils.clamp(Math.min(s - start, end - s) / 0.9, 0, 1));
          const center = middle + 0.22 * Math.sin(s / 7 + row * 0.5);
          return [[-0.56, 0], [-0.6, 0.45], [-0.34, 0.76], [0.3, 0.78], [0.58, 0.45], [0.55, 0]].map(([across, height]) => ({
            distance: center + across! * (0.6 + 0.4 * share) + between(-0.05, 0.05),
            y: ground(s, center) - 0.12 + height! * share + (height ? between(-0.05, 0.05) : 0),
            color: height ? color : TEA_SHADE,
          }));
        }));
      }
    }
  }
  return [new THREE.Mesh(mergeGeometries(field), leafMaterial()), ...(huts.length ? [mergeModels(road, huts)] : [])];
}

/** Houses on both sides, a guard post, a warung and the washing between them. */
function createVillage(road: Road, run: RoadsidePad[], models: Models): THREE.Object3D[] {
  const items: Item[] = [];
  const homes: Home[] = [];
  run.forEach(({ s, side }, index) => {
    const spot = { s, y: -0.1, turn: facingRoad(side) };
    if (index === 1) items.push({ ...spot, model: models.guardPost, d: side * 8.2 });
    else if (index === 4) items.push({ ...spot, model: models.warung, d: side * STALL_OFFSET });
    else homes.push({ s, d: side * between(10.6, 11), height: -0.1, turn: 0 });
    const hasNeighbour = run.some((stop) => stop.side === side && stop.s > s);
    if (!hasNeighbour || index % 3 === 1) return;
    items.push({ ...spot, model: models.clothesline, s: s + 5.5, d: side * between(9, 10.5) });
  });
  return [mergeModels(road, items), ...createHomes(road, homes)];
}

type CreatePlace = (road: Road, run: RoadsidePad[], models: Models) => THREE.Object3D[];

const PLACES: Record<PlaceKind, { create: CreatePlace; title: string; line: string }> = {
  rice: { create: createRiceTerraces, title: "SAWAH ABAH", line: "Awas nyemplung, airnya dingin" },
  tea: { create: createTeaField, title: "KEBUN TEH", line: "Pelan aja, hirup dulu wanginya" },
  village: { create: createVillage, title: "KAMPUNG KOPI", line: "Pelan ya, banyak ayam nyebrang" },
};

function createPlaces(road: Road, models: Models): THREE.Object3D[] {
  return places(road.route).flatMap(({ run, kind }, index) => {
    const { create, title, line } = PLACES[kind];
    random(index + 1);
    return [...create(road, run, models), createBoard(road, run, title, line)];
  });
}

/** A dark stone wall with the name of the building, turned to the riders who come towards it. */
function createNameWall(road: Road, { s, d }: Building, [name, place]: readonly [string, string]): THREE.Group {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 224;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#23302b";
  context.fillRect(0, 0, 1024, 224);
  context.fillStyle = "#f1eee4";
  context.textAlign = "center";
  context.font = "700 112px Georgia, 'Times New Roman', serif";
  context.fillText(name, 512, 126, 960);
  context.font = "400 46px Georgia, 'Times New Roman', serif";
  context.fillText(place, 512, 192, 960);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const side = Math.sign(d);
  const at = s - 12;
  const distance = side * 12.5;
  const { x, y, z } = road.toWorld(at, distance);
  const wall = new THREE.Group();
  wall.add(
    new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.58).translate(0, 1.15, 0.26), new THREE.MeshLambertMaterial({ map })),
    new THREE.Mesh(
      mergeGeometries([
        new THREE.BoxGeometry(7.6, 3.4, 0.5).translate(0, 0.35, 0),
        new THREE.BoxGeometry(0.8, 3.8, 0.8).translate(-4.1, 0.4, 0),
        new THREE.BoxGeometry(0.8, 3.8, 0.8).translate(4.1, 0.4, 0),
      ]),
      new THREE.MeshLambertMaterial({ color: 0x8a7f6c }),
    ),
  );
  wall.position.set(x, y + bankAt(road, at, distance), z);
  wall.rotation.y = -road.at(at).heading - side * 0.75;
  return wall;
}

/** Names of the shop models. Their pictures are lost in a merge, and each stands on a route many times. */
const SHOP = "toko_";

/** A copy that draws from the same buffers as every other, and is left out when it is out of sight. */
function createShop(road: Road, { model, s, d, y, turn }: Item): THREE.Object3D {
  const shop = model.clone();
  const world = road.toWorld(s, d);
  shop.position.set(world.x, world.y + y, world.z);
  shop.rotation.y = turn - road.at(s).heading;
  return shop;
}

function createBuildings(road: Road, models: Models): THREE.Object3D[] {
  const buildings = road.route.buildings ?? [];
  const modelled = buildings.filter(({ model }) => model !== HOME).flatMap((building) => {
    const { model, s, d, turn, height, sign } = building;
    const item = { model: models.buildings.get(model)!, s, d, y: height, turn: facingRoad(Math.sign(d)) + turn };
    const drawn: THREE.Object3D[] = [model.startsWith(SHOP) ? createShop(road, item) : mergeModels(road, [item])];
    if (sign) drawn.push(createNameWall(road, building, sign));
    return drawn;
  });
  return [...modelled, ...createHomes(road, buildings.filter(({ model }) => model === HOME))];
}

export function createProps(road: Road, models: Models): THREE.Group {
  const props = new THREE.Group();
  props.add(
    createLandmarks(road, models), ...createChevrons(road), ...createGuidePosts(road), ...createPlaces(road, models), ...createPaddies(road),
    ...createBuildings(road, models), ...createNameSigns(road),
    ...createLandslideSigns(road),
  );
  return props;
}
