import * as THREE from "three";
import type { RouteSpec } from "../sim/road/route";
import { copyOfAir, mixAirs, skyAt, type Air } from "./air";
import { Glow } from "./glow";
import type { Quality } from "./graphics";
import { addGroundingToShaders, Grounding } from "./grounding";
import { CLEAR_GLOW, cloudPhoto, setSunInAir, Sky, SUN_GLOW_GLSL, sunInAir } from "./sky";

/** Where the haze of rain ends, as a share of the draw distance, and where it starts. */
const RAIN_FOG_SHARE = 0.62;
const RAIN_FOG_START = 14;
/** A clear day only hazes the far end, and just enough to hide what appears at the draw distance. */
const CLEAR_FOG_SHARE = 0.95;
const CLEAR_FOG_START = 100;
/** The part of the draw distance that stays nearly clear when that is short. */
const CLEAR_START_SHARE = 0.4;

const MIST_START = 4;
const MIST_END = 85;
const SUNLIGHT_IN_MIST = 0.9;
/** Metres towards the sun from which things still cast a shadow. */
const SUN_DISTANCE = 45;
const ORIGIN = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** The draw distance the sky was built for. */
const SKY_DRAW_DISTANCE = 340;

/** Metres of height over which the air gets about 2.7 times thinner. */
const AIR_THINS_OVER = 24;
/** Thin air must still hide the edge of the draw distance, so this stays above the fog's share of it. */
const THINNEST_AIR = 0.65;
const THICKEST_AIR = 2.5;
/** A clear day has much the same air at every height. */
const THINNEST_CLEAR_AIR = 0.95;
const THICKEST_CLEAR_AIR = 1.15;
/** Mist or rain at this strength or more looks the same as it would without the clear view. */
const FULL_WEATHER = 0.5;

/** The colour of the air, then the height of the road. A plain object, because three.js gives each material a copy of its own classes. */
const air = { x: 0, y: 0, z: 0, w: 0 };
/** How much of the sun's glow is in the air, then how far the weather is from a clear day. */
const airSun = { x: 1, y: 0 };

/**
 * Gives the fog of every material a height and the colour of the sun.
 * It is worked out for each corner, and mixed in before tone mapping so it matches the sky.
 */
function replaceFog(): void {
  const { ShaderChunk, ShaderLib } = THREE;
  if (ShaderChunk.fog_fragment === "") return;
  for (const { uniforms } of Object.values(ShaderLib)) {
    if (uniforms.fogColor) {
      Object.assign(uniforms, { air: { value: air }, airSun: { value: airSun } });
      for (const [name, value] of Object.entries(sunInAir)) uniforms[name] = { value };
    }
  }
  ShaderChunk.fog_pars_vertex = `
    #ifdef USE_FOG
      uniform float fogNear, fogFar;
      uniform vec4 air;
      uniform vec2 airSun;
      varying vec4 vFog;
      ${SUN_GLOW_GLSL}
    #endif`;
  ShaderChunk.fog_vertex = `
    #ifdef USE_FOG
      vec3 fogRay = mvPosition.xyz * mat3(viewMatrix);
      float fogLength = length(fogRay);
      float fogClimb = fogRay.y / ${AIR_THINS_OVER.toFixed(1)};
      float fogThickness = exp((air.w - cameraPosition.y) / ${AIR_THINS_OVER.toFixed(1)})
        * (abs(fogClimb) < 0.01 ? 1.0 : (1.0 - exp(-fogClimb)) / fogClimb);
      fogThickness = clamp(fogThickness,
        mix(${THINNEST_CLEAR_AIR.toFixed(2)}, ${THINNEST_AIR.toFixed(2)}, airSun.y),
        mix(${THICKEST_CLEAR_AIR.toFixed(2)}, ${THICKEST_AIR.toFixed(2)}, airSun.y));
      vFog.rgb = air.rgb + airSun.x * sunGlow(fogRay / fogLength);
      vFog.a = smoothstep(fogNear, fogFar, fogLength * fogThickness);
      // A clear day has a thin veil in the distance, and haze lying in the valleys below the road.
      float clearDay = 1.0 - airSun.y;
      float valley = smoothstep(3.0, 22.0, air.w - cameraPosition.y - fogRay.y) * smoothstep(25.0, 110.0, fogLength);
      vFog.rgb = mix(vFog.rgb, vec3(1.0), 0.18 * clearDay * valley);
      vFog.a = max(vFog.a, clearDay * max(0.2 * smoothstep(30.0, 150.0, fogLength), 0.7 * valley));
    #endif`;
  ShaderChunk.fog_pars_fragment = `
    #ifdef USE_FOG
      varying vec4 vFog;
    #endif`;
  ShaderChunk.opaque_fragment += `
    #ifdef USE_FOG
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vFog.rgb, vFog.a);
    #endif`;
  ShaderChunk.fog_fragment = "";
}

/** Sky, fog and light. */
export class Atmosphere {
  private readonly air: Air;
  private readonly sun: THREE.DirectionalLight;
  private readonly fog: THREE.Fog;
  private readonly skylight: THREE.HemisphereLight;
  private readonly sky: Sky;
  private readonly glow: Glow;
  readonly grounding: Grounding;
  private drawDistance = SKY_DRAW_DISTANCE;
  private readonly shadowTurn = new THREE.Matrix4();
  private readonly shadowMiddle = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly route: Pick<RouteSpec, "air" | "skies" | "mountain" | "skyline">,
    reflectionsOf: (sky: THREE.Object3D) => THREE.Texture,
  ) {
    const { air: usual = "dusk", mountain, skyline } = route;
    this.air = copyOfAir(usual);
    const { haze, sunlight, sunStrength, fromSky, fromGround, skylight } = this.air;
    this.sun = new THREE.DirectionalLight(sunlight, sunStrength);
    this.skylight = new THREE.HemisphereLight(fromSky, fromGround, skylight);
    this.fog = new THREE.Fog(haze, RAIN_FOG_START);
    this.sky = new Sky(this.air, mountain, this.fog.color, skyline);
    setSunInAir(this.air);
    replaceFog();
    addGroundingToShaders();
    // Drawn once for the usual sky. Later skies only dim it, because a new one would stop the picture for a moment.
    scene.environment = reflectionsOf(new Sky(copyOfAir(usual)));
    // Once more when the clouds are here, so that paint and water mirror them too.
    void cloudPhoto().then((map) => {
      const clouded = new Sky(copyOfAir(usual));
      clouded.showClouds(map);
      const bare = scene.environment;
      scene.environment = reflectionsOf(clouded);
      bare?.dispose();
    }, () => {});
    scene.fog = this.fog;
    this.glow = new Glow(scene);
    this.grounding = new Grounding(scene);
    const gatherGlow = scene.onBeforeRender;
    scene.onBeforeRender = (...picture) => {
      gatherGlow.apply(scene, picture);
      this.grounding.gather(picture[2]);
    };
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.skylight, this.sun, this.sun.target, this.sky);
  }

  setQuality({ shadowSize, shadowReach, drawDistance, hasGlow, hasGrounding }: Quality): void {
    this.glow.setEnabled(hasGlow);
    this.grounding.setOn(hasGrounding);
    this.drawDistance = drawDistance;
    this.sky.scale.setScalar(drawDistance / SKY_DRAW_DISTANCE);
    this.sun.castShadow = shadowSize > 0;
    // Only the fastest step has no shadows, so it also goes without clouds.
    this.sky.setClouds(this.sun.castShadow);
    if (!this.sun.castShadow) {
      this.grounding.setShadowReach(0);
      return;
    }
    const { shadow } = this.sun;
    if (shadow.mapSize.x !== shadowSize) {
      shadow.mapSize.setScalar(shadowSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
    Object.assign(shadow.camera, {
      left: -shadowReach, right: shadowReach, top: shadowReach, bottom: -shadowReach, near: 1, far: SUN_DISTANCE * 2,
    });
    shadow.camera.updateProjectionMatrix();
    this.grounding.setShadowReach(shadowReach);
  }

  /** The place nearest to the bike where the shadow map covers the same squares of road, so the edges of shadows do not crawl. */
  private middleOfShadows(bike: THREE.Vector3): THREE.Vector3 {
    const { shadow } = this.sun;
    const texel = (shadow.camera.right - shadow.camera.left) / shadow.mapSize.x;
    this.shadowTurn.lookAt(this.air.sunDirection, ORIGIN, UP);
    const middle = this.shadowMiddle.copy(bike).applyMatrix4(this.shadowTurn.transpose());
    middle.set(Math.round(middle.x / texel) * texel, Math.round(middle.y / texel) * texel, middle.z);
    return middle.applyMatrix4(this.shadowTurn.transpose());
  }

  /** Lights the scene with the sky over this place on the road. */
  private changeSky(s: number): void {
    const { air, sun, skylight } = this;
    mixAirs(air, skyAt(this.route, s));
    setSunInAir(air);
    sun.color.copy(air.sunlight);
    sun.shadow.intensity = air.shadows;
    skylight.color.copy(air.fromSky);
    skylight.groundColor.copy(air.fromGround);
    skylight.intensity = air.skylight;
    this.scene.environmentIntensity = air.reflections;
    this.glow.dim = air.dim;
  }

  /** `mist` goes from 0 in clear air to 1, and `s` is the place on the road. */
  update(camera: THREE.Vector3, bike: THREE.Vector3, mist: number, s = 0): void {
    this.changeSky(s);
    const { lerp } = THREE.MathUtils;
    const { fog, drawDistance } = this;
    const { haze, clear } = this.air;
    const weather = Math.min(Math.max(mist, this.glow.wetness) / FULL_WEATHER, 1);
    // First the air of rain and mist, then as much of the clear day as the weather leaves.
    fog.color.lerpColors(haze, this.air.mist, mist).lerp(clear.distance, 1 - weather);
    const clearStart = Math.min(CLEAR_FOG_START, drawDistance * CLEAR_START_SHARE);
    fog.near = lerp(clearStart, lerp(RAIN_FOG_START, MIST_START, mist), weather);
    fog.far = lerp(drawDistance * CLEAR_FOG_SHARE, lerp(drawDistance * RAIN_FOG_SHARE, MIST_END, mist), weather);
    this.sun.intensity = lerp(this.air.sunStrength, SUNLIGHT_IN_MIST, mist);
    this.grounding.setSunlit(this.sun.castShadow ? this.air.shadows * (1 - weather) : 0);
    const { r, g, b } = this.fog.color;
    Object.assign(air, { x: r, y: g, z: b, w: bike.y });
    Object.assign(airSun, { x: (1 - mist) * lerp(CLEAR_GLOW, 1, weather), y: weather });
    this.sky.update(mist, performance.now() / 1000, weather);
    this.glow.setMist(mist);
    this.sky.position.copy(camera);
    const middle = this.middleOfShadows(bike);
    this.sun.target.position.copy(middle);
    this.sun.position.copy(this.air.sunDirection).multiplyScalar(SUN_DISTANCE).add(middle);
  }
}
