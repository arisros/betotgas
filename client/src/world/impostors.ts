import * as THREE from "three";

/** RGBA pixels with the top row first. */
export interface Picture {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** Samples across and down for each pixel of the picture, which give a leaf a soft edge. */
const SAMPLES = 2;

const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toSrgb = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const LINEAR = Float32Array.from({ length: 256 }, (_, value) => toLinear(value / 255));
const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

/**
 * A side view of a plant along z, drawn in software from its own triangles and leaves, so that no picture is
 * downloaded and the graphics card is not asked. `box` is the part of the x and y plane that fills the picture.
 */
export function drawSideView(geometry: THREE.BufferGeometry, leaves: Picture, box: THREE.Box2, size: number, alphaCut: number): Picture {
  const across = size * SAMPLES;
  const depth = new Float32Array(across * across).fill(-Infinity);
  const colors = new Float32Array(across * across * 3);
  const { position, uv, color, thin } = geometry.attributes as Record<string, THREE.BufferAttribute>;
  const width = box.max.x - box.min.x;
  const height = box.max.y - box.min.y;
  const texel = (u: number, v: number) =>
    (Math.floor(clamp(1 - v) * (leaves.height - 1)) * leaves.width + Math.floor(clamp(u) * (leaves.width - 1))) * 4;
  for (let first = 0; first < position!.count; first += 3) {
    const x = [0, 1, 2].map((corner) => ((position!.getX(first + corner) - box.min.x) / width) * across);
    const y = [0, 1, 2].map((corner) => ((box.max.y - position!.getY(first + corner)) / height) * across);
    const area = (x[1]! - x[0]!) * (y[2]! - y[0]!) - (x[2]! - x[0]!) * (y[1]! - y[0]!);
    // Seen edge on.
    if (Math.abs(area) < 1e-6) continue;
    for (let row = Math.max(Math.floor(Math.min(...y)), 0); row < Math.min(Math.ceil(Math.max(...y)), across); row++) {
      for (let column = Math.max(Math.floor(Math.min(...x)), 0); column < Math.min(Math.ceil(Math.max(...x)), across); column++) {
        const px = column + 0.5;
        const py = row + 0.5;
        const b = ((px - x[0]!) * (y[2]! - y[0]!) - (x[2]! - x[0]!) * (py - y[0]!)) / area;
        const c = ((x[1]! - x[0]!) * (py - y[0]!) - (px - x[0]!) * (y[1]! - y[0]!)) / area;
        const a = 1 - b - c;
        if (a < 0 || b < 0 || c < 0) continue;
        const mix = (attribute: THREE.BufferAttribute, channel: number) =>
          a * attribute.getComponent(first, channel) + b * attribute.getComponent(first + 1, channel) + c * attribute.getComponent(first + 2, channel);
        const at = row * across + column;
        const z = mix(position!, 2);
        if (z <= depth[at]!) continue;
        const isLeaf = thin!.getX(first) > 0.5;
        const u = mix(uv!, 0);
        const v = mix(uv!, 1);
        const found = texel(u, isLeaf ? v : v * 2.3);
        if (isLeaf && leaves.data[found + 3]! < alphaCut * 255) continue;
        depth[at] = z;
        // Bark is shaded the way the leaf shader does it.
        const grain = 0.3 + 1.6 * LINEAR[leaves.data[found + 1]!]!;
        for (let channel = 0; channel < 3; channel++) {
          colors[at * 3 + channel] = (isLeaf ? LINEAR[leaves.data[found + channel]!]! : grain) * mix(color!, channel);
        }
      }
    }
  }
  const data = new Uint8ClampedArray(size * size * 4);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const sum = [0, 0, 0];
      let covered = 0;
      for (let sample = 0; sample < SAMPLES * SAMPLES; sample++) {
        const at = (row * SAMPLES + Math.floor(sample / SAMPLES)) * across + column * SAMPLES + (sample % SAMPLES);
        if (depth[at] === -Infinity) continue;
        covered++;
        for (let channel = 0; channel < 3; channel++) sum[channel]! += colors[at * 3 + channel]!;
      }
      const pixel = (row * size + column) * 4;
      for (let channel = 0; channel < 3; channel++) data[pixel + channel] = 255 * toSrgb(clamp(sum[channel]! / Math.max(covered, 1)));
      data[pixel + 3] = (255 * covered) / (SAMPLES * SAMPLES);
    }
  }
  return { data, width: size, height: size };
}
