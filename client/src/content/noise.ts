/** The same numbers from 0 to 1 on every phone. */
export function chances(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

export type Cloud = (u: number, v: number) => number;

/** Repeating noise without the weave that `tileNoise` shows on a large plain surface. For u and v from 0 up. */
export function cloudOf(cells: number, chance: () => number): Cloud {
  const corners = Float32Array.from({ length: cells * cells }, chance);
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const left = Math.floor(x);
    const low = Math.floor(y);
    const pastX = x - left;
    const pastY = y - low;
    const shareX = pastX * pastX * (3 - 2 * pastX);
    const shareY = pastY * pastY * (3 - 2 * pastY);
    const column = left % cells;
    const nextColumn = (left + 1) % cells;
    const row = (low % cells) * cells;
    const nextRow = ((low + 1) % cells) * cells;
    const near = corners[row + column]! * (1 - shareX) + corners[row + nextColumn]! * shareX;
    const far = corners[nextRow + column]! * (1 - shareX) + corners[nextRow + nextColumn]! * shareX;
    return near * (1 - shareY) + far * shareY;
  };
}

export type Pixel = (u: number, v: number) => readonly [number, number, number, number?];

/** The bytes of a square picture, drawn from a function that gives red, green, blue and alpha from 0 to 1. */
export function drawBytes(pixel: Pixel, size: number): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a = 1] = pixel(x / size, y / size);
      data.set([r * 255, g * 255, b * 255, a * 255], (y * size + x) * 4);
    }
  }
  return data;
}
