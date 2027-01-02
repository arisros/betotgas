import * as THREE from "three";

type Noise = (u: number, v: number) => number;

function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const eased = (past: number) => past ** 3 * (past * (6 * past - 15) + 10);

/** Gradient noise from about -1 to 1, which repeats sideways after `columns`. Plain noise shows its square grid on a slope this large. */
function noiseOf(columns: number, rows: number, random: () => number): Noise {
  const turns = Float32Array.from({ length: columns * (rows + 2) }, () => random() * Math.PI * 2);
  const [acrossOf, upOf] = [turns.map(Math.cos), turns.map(Math.sin)];
  return (u, v) => {
    const x = (((u % 1) + 1) % 1) * columns;
    const y = THREE.MathUtils.clamp(v, 0, 1) * rows;
    const [left, low] = [Math.floor(x), Math.floor(y)];
    const [pastX, pastY] = [x - left, y - low];
    const pullOf = (column: number, row: number) => {
      const corner = (low + row) * columns + ((left + column) % columns);
      return acrossOf[corner]! * (pastX - column) + upOf[corner]! * (pastY - row);
    };
    const [shareX, shareY] = [eased(pastX), eased(pastY)];
    const near = pullOf(0, 0) * (1 - shareX) + pullOf(1, 0) * shareX;
    const far = pullOf(0, 1) * (1 - shareX) + pullOf(1, 1) * shareX;
    return 1.5 * (near * (1 - shareY) + far * shareY);
  };
}

const COLUMNS = 256;
const ROWS = 72;
/** How often the picture repeats around the horizon. */
const SPUR_REPEATS = 7;
const EROSION_ROUNDS = 50;
const CARVING = 0.05;
const UPLIFT = 0.5;
const SOIL_CREEP = 0.09;

/** Noise around the whole horizon, from 0 to 1, with one bump for each cell. */
export function aroundHorizon(cells: number, seed: number): (share: number) => number {
  const bumps = Float32Array.from({ length: cells }, seededRandom(seed * 7919));
  return (share) => {
    const at = share * cells;
    const cell = Math.floor(at);
    const past = at - cell;
    return THREE.MathUtils.lerp(bumps[cell % cells]!, bumps[(cell + 1) % cells]!, past * past * (3 - 2 * past));
  };
}

/** Heights of a slope that rain has carved: water runs to the lowest neighbour, and where more of it gathers it cuts deeper. */
function erodedSlope(random: () => number): Float32Array {
  const count = COLUMNS * ROWS;
  const heights = Float32Array.from({ length: count }, (_, place) => 0.3 * Math.floor(place / COLUMNS) + 3 * random());
  const downhill = new Int32Array(count);
  const water = new Float32Array(count);
  const fromLowest = Uint32Array.from({ length: count }, (_, place) => place);
  for (let round = 0; round < EROSION_ROUNDS; round++) {
    for (let place = 0; place < count; place++) downhill[place] = lowestNeighbour(heights, place);
    fromLowest.sort((one, other) => heights[one]! - heights[other]!);
    water.fill(1);
    for (let rank = count - 1; rank >= 0; rank--) {
      const place = fromLowest[rank]!;
      const next = downhill[place]!;
      if (next !== place) water[next]! += water[place]!;
    }
    for (const place of fromLowest) {
      if (place < COLUMNS) continue;
      const next = downhill[place]!;
      const cut = next === place ? 0 : CARVING * Math.sqrt(water[place]!);
      heights[place] = (heights[place]! + UPLIFT + cut * heights[next]!) / (1 + cut);
    }
    const before = heights.slice();
    for (let place = COLUMNS; place < count - COLUMNS; place++) {
      const around = before[beside(place, -1)]! + before[beside(place, 1)]! + before[place - COLUMNS]! + before[place + COLUMNS]!;
      heights[place]! += SOIL_CREEP * (around - 4 * before[place]!);
    }
  }
  return heights;
}

/** The place some columns to the side. The slope goes around, so its last column meets its first. */
function beside(place: number, columns: number): number {
  const column = place % COLUMNS;
  return place - column + ((column + columns + COLUMNS) % COLUMNS);
}

function lowestNeighbour(heights: Float32Array, place: number): number {
  let lowest = place;
  let steepest = 0;
  for (let up = -1; up <= 1; up++) {
    const row = place + up * COLUMNS;
    if (place < COLUMNS || row >= heights.length) continue;
    for (let across = -1; across <= 1; across++) {
      const next = beside(row, across);
      const drop = (heights[place]! - heights[next]!) / (up !== 0 && across !== 0 ? Math.SQRT2 : 1);
      if (drop <= steepest) continue;
      steepest = drop;
      lowest = next;
    }
  }
  return lowest;
}

let picture: THREE.DataTexture | undefined;

const STEEPEST = 2.6;
const DEEPEST_VALLEY = 5;

/** Spurs and gullies that run down a mountain: the slope sideways, how far a place stands out of its valley and wide patches. */
function reliefPicture(): THREE.DataTexture {
  if (picture) return picture;
  const random = seededRandom(17);
  const heights = erodedSlope(random);
  const patches = noiseOf(5, 4, random);
  const data = new Uint8Array(COLUMNS * ROWS * 4);
  const asByte = (share: number) => 255 * THREE.MathUtils.clamp(0.5 + 0.5 * share, 0, 1);
  for (let place = 0; place < COLUMNS * ROWS; place++) {
    const climb = (heights[beside(place, 1)]! - heights[beside(place, -1)]!) / 2;
    const around = [-9, -6, -3, 3, 6, 9].reduce((sum, columns) => sum + heights[beside(place, columns)]!, 0) / 6;
    data[place * 4] = asByte(climb / STEEPEST);
    data[place * 4 + 1] = asByte((heights[place]! - around) / DEEPEST_VALLEY);
    data[place * 4 + 2] = asByte(patches((place % COLUMNS) / COLUMNS, Math.floor(place / COLUMNS) / ROWS));
    data[place * 4 + 3] = 255;
  }
  picture = new THREE.DataTexture(data, COLUMNS, ROWS);
  picture.wrapS = THREE.RepeatWrapping;
  // The noise repeats sideways only.
  picture.wrapT = THREE.MirroredRepeatWrapping;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.needsUpdate = true;
  return picture;
}

export const reliefUniforms = (strength: number, shift: number) => ({
  relief: { value: reliefPicture() }, reliefStrength: { value: strength }, reliefShift: { value: shift },
});

/** `place` runs around the horizon from 0 to 1 and up the mountain from 0 to 1. It needs `sunWay`. */
export const RELIEF_GLSL = /* glsl */ `
  uniform sampler2D relief;
  uniform float reliefStrength, reliefShift;
  vec3 asMountain(vec3 color, vec3 air, vec2 place, float weather) {
    vec4 spur = texture2D(relief, vec2(place.x * ${SPUR_REPEATS.toFixed(1)} + reliefShift, place.y * 0.9));
    float turn = place.x * 6.2831853;
    vec3 outwards = vec3(sin(turn), 0.0, cos(turn));
    vec3 sideways = vec3(cos(turn), 0.0, -sin(turn));
    vec3 facing = normalize(-outwards + vec3(0.0, 0.9, 0.0) - sideways * (spur.r * 2.0 - 1.0) * 2.0);
    float lit = max(dot(facing, sunWay), 0.0);
    float shade = mix(0.82, 1.14, lit) * mix(0.88, 1.08, spur.g);
    // Sunlit forest is greener than the blue of the air before it.
    vec3 forest = color * shade + vec3(0.030, 0.042, 0.0) * lit * 0.5 * reliefStrength;
    vec3 shaded = mix(color, forest, reliefStrength * mix(1.0, 0.45, weather));
    float veil = 1.0 - smoothstep(0.0, 0.25 + 0.5 * spur.b, place.y);
    return mix(shaded, air, 0.94 * veil);
  }
`;
