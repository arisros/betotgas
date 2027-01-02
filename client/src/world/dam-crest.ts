import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BARRIER_OFFSET, type Road } from "../sim/road/road";
import type { HillSign, Water } from "../sim/road/route";
import { noise, paintTexture, ribbon } from "./terrain";
import { waterLand } from "./water-land";

const WALL = BARRIER_OFFSET + 0.5;
const FENCE = BARRIER_OFFSET + 0.4;
const KERB_LENGTH = 1.2;
const FENCE_POST_SPACING = 2.5;
const FLOAT_SPACING = 3;
/** Metres from the road to the line of floats that keeps boats off the dam. */
const BOOM_OFFSET = 42;
const SIGN_WIDTH = 38;
const SIGN_HEIGHT = 3.4;

const BLUE = new THREE.Color(0x1f5fae);
const WHITE = new THREE.Color(0xd9dcd6);

function paint(geometry: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  const colors = Array.from({ length: plain.getAttribute("position").count }, () => color.toArray()).flat();
  plain.deleteAttribute("uv");
  return plain.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

/**
 * The top of a dam: a wall of rubble stone towards the water, and painted kerbs under a blue pipe fence
 * towards the drop. Floats and a gauge house stand on the water.
 */
export function createDamCrest(road: Road, { start, end, side, sign }: NonNullable<Water["dam"]>): THREE.Group {
  const group = new THREE.Group();
  const level = waterLand(road)!.level;

  const profile = [[-0.3, -0.2], [-0.25, 0.8], [0.05, 0.92], [0.35, 0.8], [0.6, -0.2]] as const;
  const stone = new THREE.MeshLambertMaterial({ map: rubbleTexture(), side: THREE.DoubleSide });
  const concrete = new THREE.MeshLambertMaterial({ color: 0x8f8d83, side: THREE.DoubleSide });
  for (const [from, to] of wallsOf(road, start, end, side)) {
    const wall = ribbon(road, profile.map(([d, y]) => ({ d: side * (WALL + d), y })), from, to, 0.8, {
      height: (s, d) => (noise(s * 1.3, d * 7) - 0.5) * 0.12,
    });
    const coping = ribbon(road, [{ d: side * (WALL - 0.05), y: 0.9 }, { d: side * (WALL + 0.45), y: 0.9 }], from, to, 2.5);
    group.add(new THREE.Mesh(wall, stone), new THREE.Mesh(coping, concrete));
  }

  const painted: THREE.BufferGeometry[] = [];
  const stand = (geometry: THREE.BufferGeometry, s: number, d: number, color: THREE.Color) => {
    const { x, y, z } = road.toWorld(s, d);
    painted.push(paint(geometry.rotateY(-road.at(s).heading).translate(x, y, z), color));
  };
  for (let s = start, index = 0; s < end; s += KERB_LENGTH, index++) {
    stand(new THREE.BoxGeometry(0.3, 0.32, KERB_LENGTH - 0.05).translate(0, 0.12, 0), s, -side * FENCE, index % 2 ? WHITE : BLUE);
  }
  for (let s = start; s <= end; s += FENCE_POST_SPACING) {
    stand(new THREE.BoxGeometry(0.07, 1.1, 0.07).translate(0, 0.55, 0), s, -side * (FENCE + 0.2), BLUE);
  }
  for (const y of [0.75, 1.08]) {
    const pipe = ribbon(road, [{ d: -side * (FENCE + 0.2), y }, { d: -side * (FENCE + 0.2), y: y + 0.07 }], start, end, 2.5);
    painted.push(paint(pipe, BLUE));
  }

  const float = new THREE.Color(0xd8682a);
  for (let s = start + 40; s < end - 40; s += FLOAT_SPACING) {
    const { x, z } = road.toWorld(s, side * (BOOM_OFFSET + 6 * Math.sin(s / 37)));
    painted.push(paint(new THREE.BoxGeometry(0.7, 0.45, 2.2).rotateY(-road.at(s).heading).translate(x, level + 0.1, z), float));
  }
  const house = road.toWorld(end - 15, side * 16);
  const block = (width: number, height: number, depth: number, y: number, color: THREE.Color) => {
    const box = new THREE.BoxGeometry(width, height, depth).rotateY(-road.at(end - 15).heading).translate(house.x, y, house.z);
    painted.push(paint(box, color));
  };
  const floor = road.at(end - 15).y;
  block(1.6, floor - level + 1, 1.6, (floor + level - 1) / 2, new THREE.Color(0x8d8c84));
  block(3, 2.6, 3, floor + 1.3, WHITE);
  block(3.1, 0.9, 3.1, floor + 1.5, new THREE.Color(0x26404a));
  block(3.6, 0.3, 3.6, floor + 2.75, BLUE);

  group.add(new THREE.Mesh(mergeGeometries(painted), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  if (sign) group.add(createHillSign(road, sign));
  return group;
}

/** The pieces of the wall, which opens where riders pull off to the view. */
function wallsOf(road: Road, start: number, end: number, side: number): [number, number][] {
  const lots = road.lots.filter((lot) => lot.side === side && lot.end > start && lot.start < end).sort((a, b) => a.start - b.start);
  const froms = [start, ...lots.map((lot) => lot.end)];
  return froms.map((from, index): [number, number] => [from, lots[index]?.start ?? end]).filter(([from, to]) => to > from);
}

/** Stones of uneven size set in pale mortar. */
export function rubbleTexture(): THREE.CanvasTexture {
  return paintTexture(256, 128, [2.4, 1.2], (context, random) => {
    context.fillStyle = "#8a877b";
    context.fillRect(0, 0, 256, 128);
    for (let row = 0; row < 4; row++) {
      for (let x = (row % 2) * -16; x < 256; ) {
        const width = 24 + random() * 30;
        const corner = () => random() * 8;
        const top = row * 32 + 2;
        const light = 18 + random() * 24;
        context.fillStyle = `hsl(${35 + random() * 20} ${6 + random() * 10}% ${light}%)`;
        for (const shift of [0, 256]) {
          context.beginPath();
          context.moveTo(x + shift + corner(), top + corner());
          context.lineTo(x + shift + width - corner(), top + corner());
          context.lineTo(x + shift + width - corner(), top + 29 - corner());
          context.lineTo(x + shift + corner(), top + 29 - corner());
          context.fill();
        }
        x += width;
      }
    }
  });
}

/** White letters on posts, turned towards a rider 80 m before them. */
function createHillSign(road: Road, { text, s, d, height }: HillSign): THREE.Group {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 96;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#f4f4ee";
  context.strokeStyle = "#2f4a2a";
  context.lineWidth = 12;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "900 76px Arial, Helvetica, sans-serif";
  context.strokeText(text, 512, 50, 1010);
  context.fillText(text, 512, 50, 1010);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const { x, y, z } = road.toWorld(s, d);
  const from = road.toWorld(s - 80, 0);
  const posts = Array.from({ length: 8 }, (_, index) =>
    new THREE.BoxGeometry(0.2, 4, 0.2).translate(((index - 3.5) * SIGN_WIDTH) / 8, -2, -0.15));
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(
      new THREE.PlaneGeometry(SIGN_WIDTH, SIGN_HEIGHT).translate(0, SIGN_HEIGHT / 2, 0),
      new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, emissive: 0x555550, emissiveMap: map, fog: false }),
    ),
    new THREE.Mesh(mergeGeometries(posts), new THREE.MeshLambertMaterial({ color: 0x5f6260 })),
  );
  group.position.set(x, y + height, z);
  group.rotation.y = Math.atan2(from.x - x, from.z - z);
  return group;
}
