import * as THREE from "three";
import { chances, cloudOf, drawData, type Cloud } from "../content/surfaces";

/** 1 while the ground and the cliffs have relief. A uniform, so turning it off compiles no shader during a ride. */
export const landRelief = { value: 1 };

const SIZE = 512;
/** Metres that one picture covers. */
const TILE = 4;
const STEEPEST = 2.5;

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
export function stonesOf(columns: number, rows: number, chance: () => number): (u: number, v: number) => Spot {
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

const { smoothstep, lerp } = THREE.MathUtils;

/** Slopes in red and green, height in blue and `tint` in alpha. `height` is in metres, and \`deepest\` is its range. */
function drawLand(height: Cloud, tint: Cloud, deepest: number): THREE.DataTexture {
  const heights = new Float32Array(SIZE * SIZE);
  for (let index = 0; index < heights.length; index++) heights[index] = height((index % SIZE) / SIZE, Math.floor(index / SIZE) / SIZE);
  const at = (x: number, y: number) => heights[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  const apart = (2 * TILE) / SIZE;
  const packed = (slope: number) => 0.5 + THREE.MathUtils.clamp(slope / STEEPEST, -1, 1) / 2;
  const texture = drawData((u, v) => {
    const [x, y] = [Math.round(u * SIZE), Math.round(v * SIZE)];
    return [
      packed((at(x - 1, y) - at(x + 1, y)) / apart), packed((at(x, y - 1) - at(x, y + 1)) / apart),
      THREE.MathUtils.clamp(at(x, y) / deepest, 0, 1), tint(u, v),
    ];
  }, SIZE);
  texture.repeat.setScalar(1 / TILE);
  texture.anisotropy = 8;
  return texture;
}

/** Beds of rock broken into blocks, with earth washed down over them. u runs up the slope and v along the road. */
function drawCliff(): THREE.DataTexture {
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
  }, (u, v) => THREE.MathUtils.clamp(earthAt(u, v) * 0.8 + 0.2 * grit(u, v), 0, 1), 0.25);
}

/** Crumbled earth with pebbles and dead blades in it. */
function drawSoil(): THREE.DataTexture {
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

let pictures: { cliff: THREE.DataTexture; soil: THREE.DataTexture } | undefined;
export const landPictures = () => (pictures ??= { cliff: drawCliff(), soil: drawSoil() });

/** Goes in place of the chunk that reads the picture of the ground. Colours are linear. */
const COLOUR = /* glsl */ `
  vec4 landAt = vec4(0.5);
  if (landRelief > 0.5) {
    vec4 cliffAt = texture2D(normalMap, vNormalMapUv);
    vec4 soilAt = texture2D(soilLand, vNormalMapUv);
    vec4 wide = texture2D(normalMap, vNormalMapUv.yx * 0.137 + 0.31);

    vec3 stone = mix(vec3(0.118, 0.088, 0.060), vec3(0.190, 0.160, 0.122), smoothstep(0.3, 0.75, wide.b));
    vec3 cliff = mix(stone, vec3(0.160, 0.086, 0.043), cliffAt.a * 0.9);
    cliff *= 0.3 + 1.0 * smoothstep(0.15, 0.85, cliffAt.b);
    cliff = mix(cliff, vec3(0.062, 0.078, 0.024), 0.75 * smoothstep(0.5, 0.85, wide.a * 0.65 + cliffAt.b * 0.45));

    vec3 soil = mix(vec3(0.088, 0.060, 0.034), vec3(0.082, 0.092, 0.029), smoothstep(0.12, 0.5, soilAt.a));
    soil = mix(soil, vec3(0.125, 0.108, 0.085), smoothstep(0.75, 0.95, soilAt.a));
    // Away from the road the grass closes, and meets the meadow of the hills.
    soil = mix(soil, vec3(0.092, 0.122, 0.031), 0.85 * smoothstep(6.0, 15.0, vRoadGap + (wide.a - 0.5) * 6.0));
    float sandy = (1.0 - smoothstep(0.0, 0.9, vRoadGap + (wide.a - 0.5) * 0.9 - soilAt.b * 0.25));
    soil = mix(soil, vec3(0.165, 0.138, 0.102) + 0.06 * smoothstep(0.7, 0.95, soilAt.a), sandy * 0.8);
    soil *= 0.45 + 0.95 * smoothstep(0.0, 0.7, soilAt.b);

    float rocky = smoothstep(0.3, 0.62, vRockShare + (cliffAt.b - 0.5) * 0.7);
    landAt = mix(soilAt, cliffAt, rocky);
    diffuseColor.rgb *= mix(soil, cliff, rocky);
  } else {
    diffuseColor.rgb *= mix(texture2D(map, vMapUv).rgb, texture2D(cliffMap, vMapUv).rgb, vRockShare);
  }
`;

const RELIEF = /* glsl */ `
  if (landRelief > 0.5) normal = normalize(tbn * vec3((landAt.xy * 2.0 - 1.0) * ${STEEPEST.toFixed(1)}, 1.0));
`;

/**
 * Earth on gentle ground and broken rock on steep ground, in one draw call. The geometry says in `rockShare` how
 * steep it is and in `roadGap` how many metres away the tarmac ends. `flat` is what shows without relief.
 */
export function landMaterial(flat: { ground: THREE.Texture; cliff: THREE.Texture }): THREE.MeshLambertMaterial {
  const { cliff, soil } = landPictures();
  const material = new THREE.MeshLambertMaterial({ map: flat.ground, normalMap: cliff, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { landRelief, cliffMap: { value: flat.cliff }, soilLand: { value: soil } });
    const varyings = "varying float vRockShare;\nvarying float vRoadGap;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float rockShare;\nattribute float roadGap;\n${varyings}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRockShare = rockShare;\nvRoadGap = roadGap;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float landRelief;\nuniform sampler2D cliffMap;\nuniform sampler2D soilLand;\n${varyings}`)
      .replace("#include <map_fragment>", COLOUR)
      .replace("#include <normal_fragment_maps>", RELIEF);
  };
  return material;
}
