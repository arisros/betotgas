import * as THREE from "three";
import type { RouteSpec } from "../sim/road/route";
import type { Air } from "./air";
import { SKY_LAYER } from "./reflections";

const SKY_RADIUS = 300;
const RIDGE_SEGMENTS = 160;

const RIDGES = [
  { radius: 290, base: -40, height: 74, roughness: 1 },
  { radius: 270, base: -40, height: 52, roughness: 1.7 },
  { radius: 250, base: -50, height: 34, roughness: 2.6 },
] as const;

const MOUNTAIN_RADIUS = 296;
/** Radians from the summit to where the slope meets the horizon. */
const MOUNTAIN_REACH = 0.95;
const MOUNTAIN_SEGMENTS = 72;
const SKYLINE_SEGMENTS = 360;
/** The green that forest keeps through kilometres of air. */
const FOREST_FAR = 0x3f5a50;
/** How far up a silhouette the row that shades its slopes runs. */
const SLOPE_ROW = 0.55;
/** How much of its own colour a mountain has at its foot on a clear day, and in the valley below that. */
const FOOT_SHARE = 0.15;
const VALLEY_SHARE = 0.3;
/** A clear day has less of the sun's glow in the air, so the sky stays blue and the forest is not bleached. */
export const CLEAR_GLOW = 0.4;

/**
 * The glow of the sun with its sharpness, and the way to the sun. Plain objects, because three.js gives each
 * material a copy of its own classes, and these are shared by everything that is drawn.
 */
export const sunInAir = { sunGlowing: { x: 0, y: 0, z: 0, w: 1 }, sunWay: { x: 0, y: 1, z: 0 } };
const sunUniforms = { sunGlowing: { value: sunInAir.sunGlowing }, sunWay: { value: sunInAir.sunWay } };

export function setSunInAir({ glow, glowStrength, glowSharpness, sunDirection }: Air): void {
  const { r, g, b } = glow;
  Object.assign(sunInAir.sunGlowing, { x: r * glowStrength, y: g * glowStrength, z: b * glowStrength, w: glowSharpness });
  const { x, y, z } = sunDirection;
  Object.assign(sunInAir.sunWay, { x, y, z });
}

/** Light that the sun adds to the air in a direction. The sky, the ridges and the fog share it, so they meet without a seam. */
export const SUN_GLOW_GLSL = `
  uniform vec4 sunGlowing;
  uniform vec3 sunWay;
  vec3 sunGlow(vec3 direction) {
    return sunGlowing.rgb * pow(max(dot(direction, sunWay), 0.0), sunGlowing.w);
  }`;

const CLOUD_MAP_SIZE = 256;
/** Cells across the map and how much each one counts, from the body of a cloud to the curls on its edge. */
const CLOUD_OCTAVES = [[4, 0.46], [8, 0.25], [16, 0.14], [32, 0.08], [64, 0.045], [128, 0.025]] as const;
/** Map widths per second for the large and the small clouds. */
const LARGE_CLOUD_SPEED = 0.003;
const SMALL_CLOUD_SPEED = 0.005;

function cloudMap(): THREE.DataTexture {
  const size = CLOUD_MAP_SIZE;
  const heights = new Float32Array(size * size);
  const ease = (share: number) => share * share * (3 - 2 * share);
  for (const [cells, weight] of CLOUD_OCTAVES) {
    const lattice = Float32Array.from({ length: cells * cells }, (_, cell) => {
      const value = Math.sin((cell % cells) * 127.1 + Math.floor(cell / cells) * 311.7 + cells * 74.7) * 43758.5453;
      return value - Math.floor(value);
    });
    const width = size / cells;
    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / width);
      const [above, below] = [row * cells, ((row + 1) % cells) * cells];
      const down = ease(y / width - row);
      for (let x = 0; x < size; x++) {
        const left = Math.floor(x / width);
        const right = (left + 1) % cells;
        const across = ease(x / width - left);
        const top = lattice[above + left]! * (1 - across) + lattice[above + right]! * across;
        const bottom = lattice[below + left]! * (1 - across) + lattice[below + right]! * across;
        heights[y * size + x]! += weight * (top * (1 - down) + bottom * down);
      }
    }
  }
  const map = new THREE.DataTexture(Uint8Array.from(heights, (height) => 255 * height), size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function createDome(air: Air, haze: THREE.Color): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      haze: { value: haze },
      mist: { value: 0 },
      weather: { value: 1 },
      ...sunUniforms,
      zenith: { value: air.zenith },
      clearZenith: { value: air.clear.zenith },
      thinCloud: { value: air.thinCloud },
      thickCloud: { value: air.thickCloud },
      clearThinCloud: { value: air.clear.thinCloud },
      clearThickCloud: { value: air.clear.thickCloud },
      sunDisc: { value: air.sunDisc },
      cloudiness: { value: air.cloudiness },
      hasClouds: { value: false },
      cloudMap: { value: null },
      cloudDrift: { value: new THREE.Vector2() },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 haze, zenith, clearZenith, thinCloud, thickCloud, clearThinCloud, clearThickCloud, sunDisc;
      uniform float mist, weather, cloudiness;
      uniform bool hasClouds;
      uniform sampler2D cloudMap;
      uniform vec2 cloudDrift;
      varying vec3 direction;
      ${SUN_GLOW_GLSL}
      float cloudAt(vec2 place) {
        return 0.65 * texture2D(cloudMap, place * 0.13 + vec2(cloudDrift.x, 0.0)).r
          + 0.35 * texture2D(cloudMap, place * 0.37 + vec2(cloudDrift.y, 0.4)).r;
      }
      void main() {
        vec3 view = normalize(direction);
        float facing = max(dot(view, sunWay), 0.0);
        vec3 sky = mix(clearZenith, zenith, weather);
        float height = smoothstep(mix(0.03, 0.06, weather), mix(0.48, 0.6, weather), view.y);
        float glow = mix(${CLEAR_GLOW.toFixed(2)}, 1.0, weather);
        vec3 color = mix(haze, sky, height) + glow * sunGlow(view);
        color += sunDisc * 0.13 * pow(facing, 90.0);
        color = mix(color, max(sunDisc, color), smoothstep(0.9985, 0.9991, facing));
        if (hasClouds) {
          vec2 place = view.xz / (max(view.y, 0.0) + 0.15);
          float thickness = cloudAt(place);
          // Fewer or more clouds than half a sky move the height at which the map becomes a cloud.
          float gap = (0.5 - cloudiness) * 0.6;
          float cover = smoothstep(mix(0.48, 0.46, weather) + gap, mix(0.57, 0.58, weather) + gap, thickness)
            * smoothstep(0.02, 0.2, view.y);
          // The side of a cloud that faces the sun is thin towards it, so it is lit.
          float towardsSun = cloudAt(place + normalize(sunWay.xz + 0.001) * 0.35);
          float shade = smoothstep(0.42 + 0.3 * gap, 0.64 + 0.3 * gap, thickness + 0.9 * (towardsSun - thickness));
          vec3 cloud = mix(mix(clearThinCloud, thinCloud, weather), mix(clearThickCloud, thickCloud, weather), shade);
          // Thin edges glow where the sun is behind them.
          cloud += sunDisc * 0.16 * (1.0 - shade) * pow(facing, 12.0);
          color = mix(color, cloud + 0.6 * sunGlow(view), mix(0.95, 0.85, weather) * cover);
        }
        color = mix(color, haze, mist);
        // Less than one step of colour, so that a smooth sky has no bands.
        color *= 1.0 + 0.012 * (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS + 20, 32, 16), material);
  dome.renderOrder = -10;
  return dome;
}

function ridgeHeight(turn: number, roughness: number): number {
  const wave = (frequency: number, shift: number) => Math.abs(Math.sin(turn * frequency * roughness + shift));
  return 0.35 + 0.35 * wave(1.5, 0.4) + 0.2 * wave(4, 1.1) + 0.12 * wave(11, 2.2) + 0.05 * wave(31, 0.7);
}

/** Shares of the two colours of a mountain in each row, in rain and on a clear day. From the valley to the top. */
const ROWS = [
  [0, VALLEY_SHARE], [0, FOOT_SHARE], [SLOPE_ROW, 0.75 + 0.25 * FOOT_SHARE], [1, 1],
] as const;

/**
 * A silhouette that fades into the haze at its foot. `peaks` has the direction and the height of each point along
 * the top. The shader mixes the colours of the sky it stands under.
 */
function createSilhouette(
  air: Air, radius: number, base: number, top: THREE.Color, clearTop: THREE.Color, peaks: readonly (readonly [number, number])[],
  weather: { value: number },
) {
  const positions: number[] = [];
  const shares: number[] = [];
  const indices: number[] = [];
  peaks.forEach(([turn, peak], segment) => {
    const x = Math.sin(turn) * radius;
    const z = Math.cos(turn) * radius;
    // Spurs and gullies, lighter and darker, so a slope of forest is not one flat colour.
    const spur = 1 + 0.16 * Math.sin(turn * 29) * Math.sin(turn * 11 + radius);
    [base, 2, 2 + (peak - 2) * SLOPE_ROW, peak].forEach((y, row) => {
      positions.push(x, y, z);
      shares.push(...ROWS[row]!, row === 2 ? spur : 1);
    });
    if (segment === peaks.length - 1) return;
    for (const row of [0, 1, 2]) {
      const corner = segment * 4 + row;
      indices.push(corner, corner + 1, corner + 4, corner + 1, corner + 5, corner + 4);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("shares", new THREE.Float32BufferAttribute(shares, 3));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    fog: false, side: THREE.DoubleSide, depthWrite: false,
    uniforms: {
      ...sunUniforms, weather, seen: { value: 1 },
      haze: { value: air.haze }, distanceColor: { value: air.clear.distance }, top: { value: top }, clearTop: { value: clearTop },
    },
    vertexShader: `
      attribute vec3 shares;
      uniform vec3 haze, distanceColor, top, clearTop;
      uniform float weather;
      varying vec3 color;
      ${SUN_GLOW_GLSL}
      void main() {
        vec3 clear = mix(distanceColor, clearTop, shares.y) * shares.z;
        color = mix(clear, mix(haze, top, shares.x), weather)
          + mix(${CLEAR_GLOW.toFixed(2)}, 1.0, weather) * sunGlow(normalize(position));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float seen;
      varying vec3 color;
      void main() {
        gl_FragColor = vec4(color, seen);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(geometry, material);
}

function createRidge(air: Air, index: number, weather: { value: number }) {
  const { radius, base, height, roughness } = RIDGES[index]!;
  const peaks = Array.from({ length: RIDGE_SEGMENTS + 1 }, (_, segment) => {
    const seamless = Math.min(segment, RIDGE_SEGMENTS - segment) / RIDGE_SEGMENTS;
    const peak = height * air.ridgeHeight * ridgeHeight(seamless * Math.PI * 2 + index, roughness);
    return [(segment / RIDGE_SEGMENTS) * Math.PI * 2, peak] as const;
  });
  const ridge = createSilhouette(
    air, radius, base, air.ridges[index]!, air.clear.ridges[index]!, peaks, weather,
  );
  ridge.renderOrder = -8 + index;
  return ridge;
}

/** An old volcano: long slopes that get steeper towards a broad, uneven top. */
function createMountain(air: Air, { bearing, rise }: NonNullable<RouteSpec["mountain"]>, weather: { value: number }) {
  const height = Math.tan(rise) * MOUNTAIN_RADIUS;
  const peaks = Array.from({ length: MOUNTAIN_SEGMENTS + 1 }, (_, segment) => {
    const across = (segment / MOUNTAIN_SEGMENTS) * 2 - 1;
    const slope = Math.min(1 - Math.abs(across), 0.88) / 0.88;
    const gullies = 0.022 * Math.sin(across * 23 + 1) + 0.012 * Math.sin(across * 61);
    const shoulder = 0.05 * Math.exp(-(((across - 0.16) / 0.05) ** 2));
    const share = slope ** 1.6 * (1 - 0.06 * Math.max(across, 0)) + (gullies - shoulder) * slope;
    return [Math.PI - bearing - across * MOUNTAIN_REACH, 2 + height * share] as const;
  });
  const mountain = createSilhouette(air, MOUNTAIN_RADIUS, -40, air.mountain, air.clear.mountain, peaks, weather);
  mountain.renderOrder = -9;
  return mountain;
}

/** The measured hills of a place, dark with forest, in front of the rows of haze. */
function createSkyline(air: Air, rises: NonNullable<RouteSpec["skyline"]>, weather: { value: number }) {
  const peaks = Array.from({ length: SKYLINE_SEGMENTS + 1 }, (_, segment) => {
    const at = ((segment % SKYLINE_SEGMENTS) / SKYLINE_SEGMENTS) * rises.length;
    const index = Math.floor(at);
    const rise = THREE.MathUtils.lerp(rises[index]!, rises[(index + 1) % rises.length]!, at - index);
    const trees = 0.5 * Math.sin(segment * 2.1) + 0.3 * Math.sin(segment * 5.3);
    return [Math.PI - (segment / SKYLINE_SEGMENTS) * Math.PI * 2, 2 + Math.tan(rise) * MOUNTAIN_RADIUS + trees] as const;
  });
  const color = air.ridges[2].clone().lerp(new THREE.Color(FOREST_FAR), 0.6);
  const hills = createSilhouette(air, MOUNTAIN_RADIUS, -40, color, air.clear.forest, peaks, weather);
  hills.renderOrder = -5;
  return hills;
}

/** Follows the camera, so the horizon never gets closer. */
export class Sky extends THREE.Group {
  private readonly dome: ReturnType<typeof createDome>;
  private readonly ridges: ReturnType<typeof createSilhouette>[];
  /** It reads the colours of `air` and `haze` every frame, so they can change. */
  constructor(private readonly air: Air, mountain?: RouteSpec["mountain"], haze = air.haze, skyline?: RouteSpec["skyline"]) {
    super();
    this.dome = createDome(air, haze);
    const weather = this.dome.material.uniforms.weather as { value: number };
    const far = skyline ? [createSkyline(air, skyline, weather)] : mountain ? [createMountain(air, mountain, weather)] : [];
    this.ridges = [...far, ...RIDGES.map((_, index) => createRidge(air, index, weather))];
    this.add(this.dome, ...this.ridges);
    // The mountains turn see-through in mist, which is another shader.
    for (const ridge of this.ridges) ridge.userData.canFade = true;
    this.traverse((node) => {
      node.frustumCulled = false;
      node.layers.enable(SKY_LAYER);
    });
    // The reflection pass moves it to its own camera for one drawing.
    this.userData.followsCamera = true;
  }

  setClouds(hasClouds: boolean): void {
    const { uniforms } = this.dome.material;
    uniforms.hasClouds!.value = hasClouds;
    if (hasClouds) uniforms.cloudMap!.value ??= cloudMap();
  }

  /**
   * Mist goes from 0, clear, to 1, where the mountains, the clouds and the sun are gone. Weather goes from 0, a
   * clear day, to 1, mist or rain.
   */
  update(mist: number, seconds: number, weather: number): void {
    const { uniforms } = this.dome.material;
    uniforms.mist!.value = mist;
    uniforms.weather!.value = weather;
    uniforms.cloudiness!.value = this.air.cloudiness;
    uniforms.cloudDrift!.value.set((seconds * LARGE_CLOUD_SPEED) % 1, (seconds * SMALL_CLOUD_SPEED) % 1);
    for (const { material } of this.ridges) {
      const isFading = mist > 0;
      if (material.transparent !== isFading) material.needsUpdate = true;
      material.transparent = isFading;
      material.uniforms.seen!.value = 1 - mist;
    }
  }
}
