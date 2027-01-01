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
/** The weather changes a little before the mountains are painted again. */
const REPAINT_STEP = 0.02;

const glsl = (values: THREE.Vector3 | THREE.Color) => `vec3(${values.toArray().map((value) => value.toFixed(5)).join(", ")})`;

/** Light that the sun adds to the air in a direction. The sky, the ridges and the fog share it, so they meet without a seam. */
export const sunGlowGlsl = ({ glow, glowStrength, glowSharpness, sunDirection }: Air) => `
  vec3 sunGlow(vec3 direction) {
    return ${glsl(glow)} * ${glowStrength.toFixed(3)} * pow(max(dot(direction, ${glsl(sunDirection)}), 0.0), ${glowSharpness.toFixed(1)});
  }`;

function addSunGlow({ glow, glowStrength, glowSharpness, sunDirection }: Air, color: THREE.Color, direction: THREE.Vector3): THREE.Color {
  const strength = glowStrength * Math.max(direction.dot(sunDirection), 0) ** glowSharpness;
  return color.add(glow.clone().multiplyScalar(strength));
}

const CLOUD_MAP_SIZE = 128;
/** Map widths per second for the large and the small clouds. */
const LARGE_CLOUD_SPEED = 0.003;
const SMALL_CLOUD_SPEED = 0.005;

function cloudMap(): THREE.DataTexture {
  const random = (x: number, y: number, seed: number) => {
    const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const ease = (share: number) => share * share * (3 - 2 * share);
  const { lerp } = THREE.MathUtils;
  const noise = (x: number, y: number, cells: number) => {
    const [column, row] = [Math.floor(x * cells), Math.floor(y * cells)];
    const across = ease(x * cells - column);
    const corner = (right: number, down: number) => random((column + right) % cells, (row + down) % cells, cells);
    return lerp(lerp(corner(0, 0), corner(1, 0), across), lerp(corner(0, 1), corner(1, 1), across), ease(y * cells - row));
  };
  const pixels = Uint8Array.from({ length: CLOUD_MAP_SIZE ** 2 }, (_, pixel) => {
    const [x, y] = [(pixel % CLOUD_MAP_SIZE) / CLOUD_MAP_SIZE, Math.floor(pixel / CLOUD_MAP_SIZE) / CLOUD_MAP_SIZE];
    return 255 * (0.5 * noise(x, y, 4) + 0.27 * noise(x, y, 8) + 0.15 * noise(x, y, 16) + 0.08 * noise(x, y, 32));
  });
  const map = new THREE.DataTexture(pixels, CLOUD_MAP_SIZE, CLOUD_MAP_SIZE, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function createDome(air: Air, haze: THREE.Color):THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      haze: { value: haze },
      mist: { value: 0 },
      weather: { value: 1 },
      zenith: { value: air.zenith },
      sunDirection: { value: air.sunDirection },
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
      uniform vec3 haze, zenith, sunDirection;
      uniform float mist, weather;
      uniform bool hasClouds;
      uniform sampler2D cloudMap;
      uniform vec2 cloudDrift;
      varying vec3 direction;
      ${sunGlowGlsl(air)}
      void main() {
        vec3 view = normalize(direction);
        float facing = max(dot(view, sunDirection), 0.0);
        vec3 sky = mix(${glsl(air.clear.zenith)}, zenith, weather);
        float height = smoothstep(mix(0.03, 0.06, weather), mix(0.48, 0.6, weather), view.y);
        float glow = mix(${CLEAR_GLOW.toFixed(2)}, 1.0, weather);
        vec3 color = mix(haze, sky, height) + glow * sunGlow(view);
        color += vec3(1.0, 0.7, 0.35) * 0.6 * pow(facing, 90.0);
        color = mix(color, vec3(5.0, 3.6, 1.9), smoothstep(0.9985, 0.9991, facing));
        if (hasClouds) {
          vec2 place = view.xz / (max(view.y, 0.0) + 0.15);
          float thickness = 0.65 * texture2D(cloudMap, place * 0.13 + vec2(cloudDrift.x, 0.0)).r
            + 0.35 * texture2D(cloudMap, place * 0.37 + vec2(cloudDrift.y, 0.4)).r;
          float cover = smoothstep(mix(0.49, 0.46, weather), mix(0.55, 0.58, weather), thickness) * smoothstep(0.05, 0.2, view.y);
          vec3 cloud = mix(
            mix(${glsl(air.clear.thinCloud)}, ${glsl(air.thinCloud)}, weather),
            mix(${glsl(air.clear.thickCloud)}, ${glsl(air.thickCloud)}, weather),
            smoothstep(0.5, 0.68, thickness));
          color = mix(color, cloud + 0.6 * sunGlow(view), mix(0.95, 0.85, weather) * cover);
        }
        color = mix(color, haze, mist);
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

/**
 * A silhouette that fades into the haze at its foot. `peaks` has the direction and the height of each point along
 * the top. It keeps its colours for rain and for a clear day, and `paint` mixes them.
 */
function createSilhouette(
  air: Air, radius: number, base: number, top: THREE.Color, clearTop: THREE.Color,
  peaks: readonly (readonly [number, number])[],
) {
  const positions: number[] = [];
  const hazy: number[] = [];
  const clear: number[] = [];
  const indices: number[] = [];
  const clearFoot = air.clear.distance.clone().lerp(clearTop, FOOT_SHARE);
  const clearValley = air.clear.distance.clone().lerp(clearTop, VALLEY_SHARE);
  peaks.forEach(([turn, peak], segment) => {
    const x = Math.sin(turn) * radius;
    const z = Math.cos(turn) * radius;
    const slope = 2 + (peak - 2) * SLOPE_ROW;
    positions.push(x, base, z, x, 2, z, x, slope, z, x, peak, z);
    // Spurs and gullies, lighter and darker, so a slope of forest is not one flat colour.
    const spur = 1 + 0.16 * Math.sin(turn * 29) * Math.sin(turn * 11 + radius);
    const rows = [
      [base, air.haze, clearValley],
      [2, air.haze, clearFoot],
      [slope, air.haze.clone().lerp(top, SLOPE_ROW), clearFoot.clone().lerp(clearTop, 0.75).multiplyScalar(spur)],
      [peak, top, clearTop],
    ] as const;
    for (const [y, inRain, onClearDay] of rows) {
      const direction = new THREE.Vector3(x, y, z).normalize();
      hazy.push(...addSunGlow(air, inRain.clone(), direction).toArray());
      clear.push(...onClearDay.clone().lerp(addSunGlow(air, onClearDay.clone(), direction), CLEAR_GLOW).toArray());
    }
    if (segment === peaks.length - 1) return;
    for (const row of [0, 1, 2]) {
      const corner = segment * 4 + row;
      indices.push(corner, corner + 1, corner + 4, corner + 1, corner + 5, corner + 4);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(hazy, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, depthWrite: false }),
  );
  const paint = (weather: number) => {
    const colors = geometry.getAttribute("color") as THREE.BufferAttribute;
    for (let at = 0; at < hazy.length; at++) {
      (colors.array as Float32Array)[at] = THREE.MathUtils.lerp(clear[at]!, hazy[at]!, weather);
    }
    colors.needsUpdate = true;
  };
  return Object.assign(mesh, { paint });
}

function createRidge(air: Air, index: number) {
  const { radius, base, height, roughness } = RIDGES[index]!;
  const peaks = Array.from({ length: RIDGE_SEGMENTS + 1 }, (_, segment) => {
    const seamless = Math.min(segment, RIDGE_SEGMENTS - segment) / RIDGE_SEGMENTS;
    const peak = height * air.ridgeHeight * ridgeHeight(seamless * Math.PI * 2 + index, roughness);
    return [(segment / RIDGE_SEGMENTS) * Math.PI * 2, peak] as const;
  });
  const ridge = createSilhouette(
    air, radius, base, new THREE.Color(air.ridges[index]), new THREE.Color(air.clear.ridges[index]), peaks,
  );
  ridge.renderOrder = -8 + index;
  return ridge;
}

/** An old volcano: long slopes that get steeper towards a broad, uneven top. */
function createMountain(air: Air, { bearing, rise }: NonNullable<RouteSpec["mountain"]>) {
  const height = Math.tan(rise) * MOUNTAIN_RADIUS;
  const peaks = Array.from({ length: MOUNTAIN_SEGMENTS + 1 }, (_, segment) => {
    const across = (segment / MOUNTAIN_SEGMENTS) * 2 - 1;
    const slope = Math.min(1 - Math.abs(across), 0.88) / 0.88;
    const gullies = 0.022 * Math.sin(across * 23 + 1) + 0.012 * Math.sin(across * 61);
    const shoulder = 0.05 * Math.exp(-(((across - 0.16) / 0.05) ** 2));
    const share = slope ** 1.6 * (1 - 0.06 * Math.max(across, 0)) + (gullies - shoulder) * slope;
    return [Math.PI - bearing - across * MOUNTAIN_REACH, 2 + height * share] as const;
  });
  const mountain = createSilhouette(air, MOUNTAIN_RADIUS, -40, air.mountain, air.clear.mountain, peaks);
  mountain.renderOrder = -9;
  return mountain;
}

/** The measured hills of a place, dark with forest, in front of the rows of haze. */
function createSkyline(air: Air, rises: NonNullable<RouteSpec["skyline"]>) {
  const peaks = Array.from({ length: SKYLINE_SEGMENTS + 1 }, (_, segment) => {
    const at = ((segment % SKYLINE_SEGMENTS) / SKYLINE_SEGMENTS) * rises.length;
    const index = Math.floor(at);
    const rise = THREE.MathUtils.lerp(rises[index]!, rises[(index + 1) % rises.length]!, at - index);
    const trees = 0.5 * Math.sin(segment * 2.1) + 0.3 * Math.sin(segment * 5.3);
    return [Math.PI - (segment / SKYLINE_SEGMENTS) * Math.PI * 2, 2 + Math.tan(rise) * MOUNTAIN_RADIUS + trees] as const;
  });
  const color = new THREE.Color(air.ridges[2]).lerp(new THREE.Color(FOREST_FAR), 0.6);
  const hills = createSilhouette(air, MOUNTAIN_RADIUS, -40, color, air.clear.forest, peaks);
  hills.renderOrder = -5;
  return hills;
}

/** Follows the camera, so the horizon never gets closer. */
export class Sky extends THREE.Group {
  private readonly dome: ReturnType<typeof createDome>;
  private readonly ridges: ReturnType<typeof createSilhouette>[];
  /** The weather the mountains are painted for. A new sky is painted for rain. */
  private painted = 1;

  /** The dome reads `haze` every frame, so it can change colour. */
  constructor(air: Air, mountain?: RouteSpec["mountain"], haze = air.haze, skyline?: RouteSpec["skyline"]) {
    super();
    this.dome = createDome(air, haze);
    const far = skyline ? [createSkyline(air, skyline)] : mountain ? [createMountain(air, mountain)] : [];
    this.ridges = [...far, ...RIDGES.map((_, index) => createRidge(air, index))];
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
    const isAtAnEnd = weather === 0 || weather === 1;
    if (Math.abs(weather - this.painted) > (isAtAnEnd ? 0 : REPAINT_STEP)) {
      this.painted = weather;
      for (const ridge of this.ridges) ridge.paint(weather);
    }
    uniforms.cloudDrift!.value.set((seconds * LARGE_CLOUD_SPEED) % 1, (seconds * SMALL_CLOUD_SPEED) % 1);
    for (const { material } of this.ridges) {
      const isFading = mist > 0;
      if (material.transparent !== isFading) material.needsUpdate = true;
      material.transparent = isFading;
      material.opacity = 1 - mist;
    }
  }
}
