import { chances, cloudOf, drawBytes, type Cloud } from "../content/noise";

// Without three.js, so the worker that draws these stays a small download.

export const PICTURE_SIZE = 512;
/** Metres that one picture of the ground covers, and one of the forest. */
export const LAND_TILE = 4;
export const CANOPY_TILE = 72;
export const STEEPEST_LAND = 2.5;
export const STEEPEST_CANOPY = 2;
/** Crowns along each side of the forest. */
const CROWNS = 17;
const SIZE = PICTURE_SIZE;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const lerp = (from: number, to: number, share: number) => (1 - share) * from + share * to;
function smoothstep(value: number, low: number, high: number): number {
  if (value <= low) return 0;
  if (value >= high) return 1;
  const share = (value - low) / (high - low);
  return share * share * (3 - 2 * share);
}

interface Spot {
  /** To the middle of the nearest stone, in cells. */
  distance: number;
  /** How much further the second nearest one is, so 0 on the line between two stones. */
  toEdge: number;
  acrossMiddle: number;
  alongMiddle: number;
  stone: number;
}

/** Loose stones that fill a repeating square, one for each cell. */
function stonesOf(columns: number, rows: number, chance: () => number): (u: number, v: number) => Spot {
  const middles = Float32Array.from({ length: columns * rows * 2 }, () => 0.1 + 0.8 * chance());
  // One answer for every call, because a picture asks a million times.
  const found: Spot = { distance: 0, toEdge: 0, acrossMiddle: 0, alongMiddle: 0, stone: 0 };
  return (u, v) => {
    const x = u * columns;
    const y = v * rows;
    const left = Math.floor(x);
    const low = Math.floor(y);
    let nearest = 99;
    let second = 99;
    for (let row = low - 1; row <= low + 1; row++) {
      const firstOfRow = ((row + rows) % rows) * columns;
      for (let column = left - 1; column <= left + 1; column++) {
        const stone = firstOfRow + ((column + columns) % columns);
        const across = x - column - middles[stone * 2]!;
        const along = y - row - middles[stone * 2 + 1]!;
        const squared = across * across + along * along;
        if (squared < nearest) {
          second = nearest;
          nearest = squared;
          found.acrossMiddle = across;
          found.alongMiddle = along;
          found.stone = stone;
        } else if (squared < second) second = squared;
      }
    }
    found.distance = Math.sqrt(nearest);
    found.toEdge = Math.sqrt(second) - found.distance;
    return found;
  };
}

const wrapped = (heights: Float32Array) => (x: number, y: number) =>
  heights[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;

/** Slopes in red and green, height in blue and `tint` in alpha. `height` is in metres, and `deepest` is its range. */
function drawLand(height: Cloud, tint: Cloud, deepest: number): Uint8Array<ArrayBuffer> {
  const heights = new Float32Array(SIZE * SIZE);
  for (let index = 0; index < heights.length; index++) heights[index] = height((index % SIZE) / SIZE, Math.floor(index / SIZE) / SIZE);
  const at = wrapped(heights);
  const apart = (2 * LAND_TILE) / SIZE;
  const packed = (slope: number) => 0.5 + clamp(slope / STEEPEST_LAND, -1, 1) / 2;
  return drawBytes((u, v) => {
    const [x, y] = [Math.round(u * SIZE), Math.round(v * SIZE)];
    return [
      packed((at(x - 1, y) - at(x + 1, y)) / apart), packed((at(x, y - 1) - at(x, y + 1)) / apart),
      clamp(at(x, y) / deepest, 0, 1), tint(u, v),
    ];
  }, SIZE);
}

/** Beds of rock broken into blocks, with earth washed down over them. u runs up the slope and v along the road. */
function drawCliff(): Uint8Array<ArrayBuffer> {
  const chance = chances(71);
  const beds = 7;
  const bedDepths = Array.from({ length: beds }, chance);
  const [bend, earth, runs, lumps, jags, grit] = [3, 5, 4, 19, 47, 150].map((cells) => cloudOf(cells, chance)) as
    [Cloud, Cloud, Cloud, Cloud, Cloud, Cloud];
  /** Flat faces that lean every way. Only the height tells them apart, so they do not look like laid stones. */
  const facesOf = (columns: number, rows: number, lean: number) => {
    const faces = stonesOf(columns, rows, chance);
    const tilts = Array.from({ length: columns * rows * 3 }, () => chance() - 0.5);
    return (u: number, v: number) => {
      const { acrossMiddle, alongMiddle, stone, toEdge } = faces(u, v);
      const face = tilts[stone * 3]! + lean * (tilts[stone * 3 + 1]! * acrossMiddle + tilts[stone * 3 + 2]! * alongMiddle);
      return { face, toEdge };
    };
  };
  const [large, middle, small] = [facesOf(8, 4, 2.6), facesOf(19, 11, 2.2), facesOf(44, 30, 2)];
  /** Rain washes earth down the slope, so it lies in long runs. */
  const earthAt = (u: number, v: number) =>
    smoothstep(earth(u, v) * 0.42 + runs(u, v * 5) * 0.28 + lumps(u, v) * 0.2 + jags(u, v) * 0.1, 0.42, 0.62);

  return drawLand((u, v) => {
    const jag = jags(u, v);
    const lump = lumps(u, v);
    const grain = grit(u, v);
    const jagU = jag * 0.03 + lumps(v, u) * 0.06;
    const jagV = jags(v, u) * 0.03 + lump * 0.06;
    const climbed = u * beds + bend(u, v) * 1.6 + lump * 0.3 + jag * 0.12;
    const bed = Math.floor(climbed);
    const ledge = lerp(bedDepths[bed % beds]!, bedDepths[(bed + 1) % beds]!, smoothstep(climbed - bed, 0.75, 1)) * 0.07;
    const big = large(u + jagU, v + jagV);
    const crack = smoothstep(big.toEdge, 0, 0.1);
    const rock = 0.1 + ledge + big.face * 0.1 + middle(u + jagU, v + jagV).face * 0.05 + small(u, v).face * 0.014
      + 0.025 * crack + 0.02 * jag + 0.008 * grain;
    const soil = 0.12 + 0.045 * lump + 0.02 * jag + 0.014 * grain;
    return lerp(rock, soil + (rock - 0.14) * 0.3, earthAt(u, v));
  }, (u, v) => clamp(earthAt(u, v) * 0.8 + 0.2 * grit(u, v), 0, 1), 0.25);
}

/** Crumbled earth with pebbles and dead blades in it. */
function drawSoil(): Uint8Array<ArrayBuffer> {
  const chance = chances(83);
  const [wide, clods, crumbs, grit] = [5, 21, 60, 170].map((cells) => cloudOf(cells, chance)) as [Cloud, Cloud, Cloud, Cloud];
  const pebbles = stonesOf(52, 52, chance);
  const sizes = Array.from({ length: 52 * 52 }, () => Math.max(chance() * 1.3 - 0.95, 0));
  const pebbleAt = (u: number, v: number) => {
    const { distance, stone } = pebbles(u, v);
    const size = sizes[stone]!;
    return size > 0.05 ? Math.sqrt(Math.max(1 - (distance / size) ** 2, 0)) * size : 0;
  };
  const blades = new Float32Array(SIZE * SIZE);
  for (let blade = 0; blade < 2600; blade++) {
    const [startX, startY, angle] = [chance() * SIZE, chance() * SIZE, chance() * Math.PI];
    const length = 6 + chance() * 16;
    for (let along = 0; along < length; along += 0.5) {
      const x = Math.floor(startX + Math.cos(angle) * along) & (SIZE - 1);
      const y = Math.floor(startY + Math.sin(angle) * along) & (SIZE - 1);
      blades[y * SIZE + x] = 1;
    }
  }
  const bladeAt = (u: number, v: number) => blades[Math.round(v * SIZE) * SIZE + Math.round(u * SIZE)]!;

  return drawLand(
    (u, v) => 0.05 * clods(u, v) + 0.022 * crumbs(u, v) + 0.006 * grit(u, v) + 0.07 * pebbleAt(u, v) + 0.006 * bladeAt(u, v),
    (u, v) => (pebbleAt(u, v) > 0.03 ? 1 : 0.62 * smoothstep(wide(u, v) * 0.5 + crumbs(u, v) * 0.35 + grit(u, v) * 0.15 + bladeAt(u, v) * 0.2, 0.3, 0.72)),
    0.1,
  );
}

/** Forest from above: slopes in red and green, height in blue, and how soon a crown grows in alpha. */
function drawCanopy(): Uint8Array<ArrayBuffer> {
  const chance = chances(59);
  const [clumps, leaves, glades] = [61, 140, 5].map((cells) => cloudOf(cells, chance)) as [Cloud, Cloud, Cloud];
  const crowns = stonesOf(CROWNS, CROWNS, chance);
  const sizes = Float32Array.from({ length: CROWNS * CROWNS }, chance);
  const heights = new Float32Array(SIZE * SIZE);
  const ranks = new Float32Array(SIZE * SIZE);
  for (let index = 0; index < heights.length; index++) {
    const u = (index % SIZE) / SIZE;
    const v = Math.floor(index / SIZE) / SIZE;
    const clump = clumps(u, v);
    const { distance, stone } = crowns(u + 0.022 * clump, v + 0.022 * clumps(v, u));
    const size = 0.55 + 0.4 * sizes[stone]!;
    const dome = Math.sqrt(Math.max(1 - (distance / size) ** 2, 0));
    heights[index] = dome * (0.35 + 0.65 * sizes[stone]!) * 0.52 + 0.32 * clump + 0.16 * leaves(u, v);
    ranks[index] = 0.55 * sizes[(stone * 7) % sizes.length]! + 0.45 * glades(u, v);
  }
  const at = wrapped(heights);
  const metres = 3.2 / ((2 * CANOPY_TILE) / SIZE);
  const packed = (slope: number) => 0.5 + clamp((slope * metres) / STEEPEST_CANOPY, -1, 1) / 2;
  return drawBytes((u, v) => {
    const [x, y] = [Math.round(u * SIZE), Math.round(v * SIZE)];
    return [packed(at(x - 1, y) - at(x + 1, y)), packed(at(x, y - 1) - at(x, y + 1)), at(x, y), ranks[y * SIZE + x]!];
  }, SIZE);
}

export const DRAW_PICTURE = { cliff: drawCliff, soil: drawSoil, canopy: drawCanopy };
export type LandPicture = keyof typeof DRAW_PICTURE;
export const LAND_PICTURES = Object.keys(DRAW_PICTURE) as LandPicture[];
