import * as THREE from "three";
import type { RouteSpec } from "../sim/road/route";
import type { Air } from "./air";
import cloudsUrl from "./clouds.webp?url";
import { aroundHorizon, RELIEF_GLSL, reliefUniforms } from "./mountain-relief";
import { SKY_LAYER } from "./reflections";

const SKY_RADIUS = 300;
const RIDGE_SEGMENTS = 900;
/** Metres up a mountain that one picture of its slopes covers. */
const TALLEST = 62;

/** `strength` is how clearly the slopes show through the air before them. */
const RIDGES = [
  { radius: 290, base: -40, height: 74, roughness: 1, strength: 0.5 },
  { radius: 270, base: -40, height: 52, roughness: 1.3, strength: 0.8 },
  { radius: 250, base: -50, height: 34, roughness: 1.7, strength: 1 },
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
    float facing = max(dot(direction, sunWay), 0.0);
    // A wide faint warmth round the tight glow, so the whole sun side of the air is lit.
    return sunGlowing.rgb * (pow(facing, sunGlowing.w) + 0.22 * facing * facing);
  }`;

/** Where the sun stands in the photographed sky, as a share of a full turn. The clouds are lit from there. */
const PHOTO_SUN_TURN = 0.6;
/** Turns per second that the clouds drift. */
const CLOUD_SPEED = 0.0002;

let clouds: Promise<THREE.Texture> | undefined;

/**
 * The shapes and the light of photographed skies, without their colours, so that every time of day tints them.
 * Three bands, each from straight up to the horizon: the cover and the light of scattered clouds, then an overcast.
 */
export function cloudPhoto(): Promise<THREE.Texture> {
  return (clouds ??= new THREE.TextureLoader().loadAsync(cloudsUrl).then((map) => {
    map.format = THREE.RedFormat;
    map.flipY = false;
    map.wrapS = THREE.RepeatWrapping;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    return map;
  }));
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
      cloudTurn: { value: 0 },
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
      uniform float cloudTurn;
      varying vec3 direction;
      ${SUN_GLOW_GLSL}
      // The part of a band from 0, the horizon, to 1, straight up.
      float photo(float band, float turn, float rise) {
        return texture2D(cloudMap, vec2(turn, (band + 1.0 - clamp(rise, 0.004, 0.996)) / 3.0)).r;
      }
      void main() {
        vec3 view = normalize(direction);
        float facing = max(dot(view, sunWay), 0.0);
        vec3 sky = mix(clearZenith, zenith, weather);
        float height = smoothstep(mix(0.03, 0.06, weather), mix(0.48, 0.6, weather), view.y);
        float glow = mix(${CLEAR_GLOW.toFixed(2)}, 1.0, weather);
        vec3 color = mix(haze, sky, height) + glow * sunGlow(view);
        color += sunDisc * (0.13 * pow(facing, 90.0) + 0.035 * pow(facing, 14.0));
        color = mix(color, max(sunDisc, color), smoothstep(0.9985, 0.9991, facing));
        if (hasClouds) {
          float turn = (atan(view.x, view.z) - atan(sunWay.x, sunWay.z)) / 6.2831853 + ${PHOTO_SUN_TURN.toFixed(2)} + cloudTurn;
          float rise = asin(clamp(view.y, 0.0, 1.0)) / 1.5707963;
          float closed = max(weather, smoothstep(0.65, 1.0, cloudiness));
          // Less than half a sky of cloud leaves only the thickest parts, and more lets the thin ones in.
          float gap = (0.5 - cloudiness) * 0.6;
          float scattered = smoothstep(0.3 + gap, 0.75 + gap, photo(0.0, turn, rise));
          float overcast = photo(2.0, turn, rise);
          float cover = mix(scattered, 0.75 + 0.25 * overcast, closed) * smoothstep(0.02, 0.16, view.y);
          float shade = mix(1.0 - photo(1.0, turn, rise), clamp((0.8 - overcast) * 1.7, 0.0, 1.0), closed);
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

/** Broad mountains with sharper summits on them, and a crest of trees. */
function ridgeLine(roughness: number, seed: number): (share: number) => number {
  const [broad, summits, shoulders, knolls, trees] = [7, 17, 41, 97, 420].map((cells, index) =>
    aroundHorizon(Math.round(cells * roughness), seed * 10 + index)) as [Wave, Wave, Wave, Wave, Wave];
  return (share) => {
    const summit = (1 - Math.abs(2 * summits(share) - 1)) ** 1.4;
    const mass = broad(share);
    return 0.28 + 0.42 * mass + (0.16 + 0.2 * mass) * summit + 0.1 * shoulders(share) + 0.045 * knolls(share) + 0.014 * trees(share);
  };
}

type Wave = (share: number) => number;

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
  weather: { value: number }, strength: number, bankTop: number,
) {
  const positions: number[] = [];
  const shares: number[] = [];
  const places: number[] = [];
  const indices: number[] = [];
  peaks.forEach(([turn, peak], segment) => {
    const x = Math.sin(turn) * radius;
    const z = Math.cos(turn) * radius;
    [base, 2, 2 + (peak - 2) * SLOPE_ROW, peak].forEach((y, row) => {
      positions.push(x, y, z);
      shares.push(...ROWS[row]!);
      // Metres, and not a share of each peak, so the slopes do not stretch under a high one.
      places.push(turn / (Math.PI * 2), (y - 2) / TALLEST);
    });
    if (segment === peaks.length - 1) return;
    for (const row of [0, 1, 2]) {
      const corner = segment * 4 + row;
      indices.push(corner, corner + 1, corner + 4, corner + 1, corner + 5, corner + 4);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("shares", new THREE.Float32BufferAttribute(shares, 2));
  geometry.setAttribute("place", new THREE.Float32BufferAttribute(places, 2));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    fog: false, side: THREE.DoubleSide, depthWrite: false,
    uniforms: {
      ...sunUniforms, weather, seen: { value: 1 }, bankTop: { value: bankTop }, ...reliefUniforms(strength, radius * 0.37),
      haze: { value: air.haze }, distanceColor: { value: air.clear.distance }, top: { value: top }, clearTop: { value: clearTop },
    },
    vertexShader: `
      attribute vec2 shares, place;
      uniform vec3 haze, distanceColor, top, clearTop;
      uniform float weather;
      varying vec3 color, glow;
      varying vec2 vPlace;
      ${SUN_GLOW_GLSL}
      void main() {
        vPlace = place;
        color = mix(mix(distanceColor, clearTop, shares.y), mix(haze, top, shares.x), weather);
        glow = mix(${CLEAR_GLOW.toFixed(2)}, 1.0, weather) * sunGlow(normalize(position));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 haze, distanceColor, sunWay;
      uniform float seen, weather, bankTop;
      varying vec3 color, glow;
      varying vec2 vPlace;
      ${RELIEF_GLSL}
      void main() {
        vec3 air = mix(distanceColor, haze, weather);
        // Haze lies in the valley before each row, and stands out against the foot of the one behind.
        float bank = (1.0 - smoothstep(bankTop * 0.35, bankTop, vPlace.y)) * (1.0 - weather);
        vec3 lifted = mix(air, vec3(1.0), 0.16) + glow * 0.35;
        gl_FragColor = vec4(mix(asMountain(color, air, vPlace, weather), lifted, 0.65 * bank) + glow, seen);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(geometry, material);
}

function createRidge(air: Air, index: number, weather: { value: number }) {
  const { radius, base, height, roughness, strength } = RIDGES[index]!;
  const line = ridgeLine(roughness, index + 1);
  const peaks = Array.from({ length: RIDGE_SEGMENTS + 1 }, (_, segment) => {
    const share = segment / RIDGE_SEGMENTS;
    return [share * Math.PI * 2, height * air.ridgeHeight * line(share)] as const;
  });
  // The haze has to reach over the row in front, or nobody sees it.
  const inFront = RIDGES[index + 1]?.height ?? height / 2;
  const ridge = createSilhouette(
    air, radius, base, air.ridges[index]!, air.clear.ridges[index]!, peaks, weather, strength,
    (0.8 * inFront * air.ridgeHeight) / TALLEST,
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
  const mountain = createSilhouette(air, MOUNTAIN_RADIUS, -40, air.mountain, air.clear.mountain, peaks, weather, 0.7, 0.8);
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
  const hills = createSilhouette(air, MOUNTAIN_RADIUS, -40, color, air.clear.forest, peaks, weather, 1, 0.3);
  hills.renderOrder = -5;
  return hills;
}

/** Follows the camera, so the horizon never gets closer. */
export class Sky extends THREE.Group {
  private readonly dome: ReturnType<typeof createDome>;
  private readonly ridges: ReturnType<typeof createSilhouette>[];
  private wantsClouds = false;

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

  /** The clouds show up as soon as their picture is here. */
  setClouds(hasClouds: boolean): void {
    this.wantsClouds = hasClouds;
    this.dome.material.uniforms.hasClouds!.value = false;
    if (!hasClouds) return;
    // Without the picture the sky stays bare, which is no reason to stop the ride.
    void cloudPhoto().then((map) => {
      if (this.wantsClouds) this.showClouds(map);
    }, () => {});
  }

  showClouds(map: THREE.Texture): void {
    const { uniforms } = this.dome.material;
    uniforms.cloudMap!.value = map;
    uniforms.hasClouds!.value = true;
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
    uniforms.cloudTurn!.value = (seconds * CLOUD_SPEED) % 1;
    for (const { material } of this.ridges) {
      const isFading = mist > 0;
      if (material.transparent !== isFading) material.needsUpdate = true;
      material.transparent = isFading;
      material.uniforms.seen!.value = 1 - mist;
    }
  }
}
