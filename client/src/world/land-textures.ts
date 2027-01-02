import * as THREE from "three";
import { dataTexture } from "../content/surfaces";
import { DRAW_PICTURE, LAND_PICTURES, LAND_TILE, PICTURE_SIZE, type LandPicture } from "./land-pictures";

/** Level ground of a middling height, until the real picture is there. */
const PLAIN = 128;

function emptyTexture(name: LandPicture): THREE.DataTexture {
  const texture = dataTexture(new Uint8Array(PICTURE_SIZE ** 2 * 4).fill(PLAIN), PICTURE_SIZE);
  texture.anisotropy = 8;
  if (name !== "canopy") texture.repeat.setScalar(1 / LAND_TILE);
  return texture;
}

export const landTextures = Object.fromEntries(LAND_PICTURES.map((name) => [name, emptyTexture(name)])) as
  Record<LandPicture, THREE.DataTexture>;
const missing = new Set(LAND_PICTURES);

function show(name: LandPicture, bytes: Uint8Array): void {
  const texture = landTextures[name];
  texture.image.data!.set(bytes);
  texture.needsUpdate = true;
  missing.delete(name);
}

const drawHere = () => missing.forEach((name) => show(name, DRAW_PICTURE[name]()));

/** They take a second or more on a phone, so a worker draws them while the models download. */
function drawInWorker(): void {
  const worker = new Worker(new URL("./land-pictures.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }: MessageEvent<{ name: LandPicture; bytes: Uint8Array }>) => {
    show(data.name, data.bytes);
    if (missing.size === 0) worker.terminate();
  };
  worker.onerror = () => {
    worker.terminate();
    drawHere();
  };
}

// Tests have no workers, and need no pictures.
if (typeof Worker !== "undefined") drawInWorker();
