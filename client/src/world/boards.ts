import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Road } from "../sim/road/road";

/** Board and posts of one sign, in metres. */
export interface Board {
  width: number;
  height: number;
  /** Height of its middle above the road. */
  middle: number;
  /** Metres from its middle to each post. */
  posts: readonly number[];
}

/** Where a sign stands. The turn is towards the riders, in radians. */
export interface BoardPlace {
  s: number;
  d: number;
  turn: number;
  /** Which of the pictures it shows. */
  picture: number;
}

const SINK = 0.8;

/** Signs of one kind. They share one texture with the pictures below each other, so they cost two draw calls. */
export function createBoards(
  road: Road, { width, height, middle, posts }: Board, places: readonly BoardPlace[], frame: number,
  [pixelWidth, pixelHeight, count]: readonly [width: number, height: number, count: number],
  paint: (context: CanvasRenderingContext2D, picture: number) => void,
): THREE.Mesh[] {
  if (places.length === 0) return [];
  const canvas = document.createElement("canvas");
  canvas.width = pixelWidth;
  canvas.height = pixelHeight * count;
  const context = canvas.getContext("2d")!;
  context.textAlign = "center";
  for (let picture = 0; picture < count; picture++) {
    context.setTransform(1, 0, 0, 1, 0, picture * pixelHeight);
    paint(context, picture);
  }
  const frames: THREE.BufferGeometry[] = [];
  const faces = places.map(({ s, d, turn, picture }) => {
    const { x, y, z } = road.toWorld(s, d);
    const placement = new THREE.Matrix4().makeRotationY(turn - road.at(s).heading).setPosition(x, y, z);
    const post = middle + height / 2 + SINK;
    for (const part of [
      new THREE.BoxGeometry(width + 0.08, height + 0.08, 0.06).translate(0, middle, 0),
      ...posts.map((across) => new THREE.BoxGeometry(0.09, post, 0.09).translate(across, post / 2 - SINK, -0.06)),
    ]) frames.push(part.applyMatrix4(placement));
    const face = new THREE.PlaneGeometry(width, height).translate(0, middle, 0.05);
    const uv = face.getAttribute("uv");
    for (let corner = 0; corner < uv.count; corner++) uv.setY(corner, 1 - (picture + 1 - uv.getY(corner)) / count);
    return face.applyMatrix4(placement);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return [
    new THREE.Mesh(
      mergeGeometries(faces), new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 }),
    ),
    new THREE.Mesh(mergeGeometries(frames), new THREE.MeshLambertMaterial({ color: frame })),
  ];
}
