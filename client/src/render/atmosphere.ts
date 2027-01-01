import * as THREE from "three";
import type { RouteSpec } from "../sim/road/route";
import { AIRS, type Air } from "./air";
import { Glow } from "./glow";
import type { Quality } from "./graphics";
import { Sky, sunGlowGlsl } from "./sky";

const FOG_SHARE_OF_DRAW_DISTANCE = 0.62;
const FOG_START = 14;

const MIST_START = 4;
const MIST_END = 85;
const SUNLIGHT_IN_MIST = 0.9;
/** The draw distance the sky was built for. */
const SKY_DRAW_DISTANCE = 340;

/** Metres of height over which the air gets about 2.7 times thinner. */
const AIR_THINS_OVER = 24;
/** Thin air must still hide the edge of the draw distance, so this stays above the fog's share of it. */
const THINNEST_AIR = 0.65;
const THICKEST_AIR = 2.5;

/** The colour of the air, then the height of the road. A plain object, because three.js gives each material a copy of its own classes. */
const air = { x: 0, y: 0, z: 0, w: 0 };
/** How much of the sun gets through the mist. */
const airSun = { x: 1, y: 0 };

/**
 * Gives the fog of every material a height and the colour of the sun.
 * It is worked out for each corner, and mixed in before tone mapping so it matches the sky.
 */
function replaceFog(ofRoute: Air): void {
  const { ShaderChunk, ShaderLib } = THREE;
  if (ShaderChunk.fog_fragment === "") return;
  for (const { uniforms } of Object.values(ShaderLib)) {
    if (uniforms.fogColor) Object.assign(uniforms, { air: { value: air }, airSun: { value: airSun } });
  }
  ShaderChunk.fog_pars_vertex = `
    #ifdef USE_FOG
      uniform float fogNear, fogFar;
      uniform vec4 air;
      uniform vec2 airSun;
      varying vec4 vFog;
      ${sunGlowGlsl(ofRoute)}
    #endif`;
  ShaderChunk.fog_vertex = `
    #ifdef USE_FOG
      vec3 fogRay = mvPosition.xyz * mat3(viewMatrix);
      float fogLength = length(fogRay);
      float fogClimb = fogRay.y / ${AIR_THINS_OVER.toFixed(1)};
      float fogThickness = exp((air.w - cameraPosition.y) / ${AIR_THINS_OVER.toFixed(1)})
        * (abs(fogClimb) < 0.01 ? 1.0 : (1.0 - exp(-fogClimb)) / fogClimb);
      fogThickness = clamp(fogThickness, ${THINNEST_AIR.toFixed(2)}, ${THICKEST_AIR.toFixed(2)});
      vFog.rgb = air.rgb + airSun.x * sunGlow(fogRay / fogLength);
      vFog.a = smoothstep(fogNear, fogFar, fogLength * fogThickness);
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
  private readonly sky: Sky;
  private readonly glow: Glow;
  private clearFogEnd: number;

  constructor(
    scene: THREE.Scene, { air = "dusk", mountain, skyline }: Pick<RouteSpec, "air" | "mountain" | "skyline">,
    reflectionsOf: (sky: THREE.Object3D) => THREE.Texture,
  ) {
    this.air = AIRS[air];
    const { haze, sunlight, sunStrength, fromSky, fromGround, skylight } = this.air;
    this.sun = new THREE.DirectionalLight(sunlight, sunStrength);
    this.fog = new THREE.Fog(haze, FOG_START);
    this.sky = new Sky(this.air, mountain, this.fog.color, skyline);
    this.clearFogEnd = this.fog.far;
    replaceFog(this.air);
    scene.environment = reflectionsOf(new Sky(this.air));
    scene.environmentIntensity = 0.55;
    scene.fog = this.fog;
    // A morning is brighter than a dusk, so its lamps show less.
    this.glow = new Glow(scene, air === "dusk" ? 1 : 0.5);
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.intensity = 0.8;
    scene.add(new THREE.HemisphereLight(fromSky, fromGround, skylight), this.sun, this.sun.target, this.sky);
  }

  setQuality({ shadowSize, shadowReach, drawDistance, hasGlow }: Quality): void {
    this.glow.setEnabled(hasGlow);
    this.clearFogEnd = drawDistance * FOG_SHARE_OF_DRAW_DISTANCE;
    this.sky.scale.setScalar(drawDistance / SKY_DRAW_DISTANCE);
    this.sun.castShadow = shadowSize > 0;
    // Only the fastest step has no shadows, so it also goes without clouds.
    this.sky.setClouds(this.sun.castShadow);
    if (!this.sun.castShadow) return;
    const { shadow } = this.sun;
    if (shadow.mapSize.x !== shadowSize) {
      shadow.mapSize.setScalar(shadowSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
    Object.assign(shadow.camera, {
      left: -shadowReach, right: shadowReach, top: shadowReach, bottom: -shadowReach, near: 1, far: 60,
    });
    shadow.camera.updateProjectionMatrix();
  }

  /** `mist` goes from 0 in clear air to 1. */
  update(camera: THREE.Vector3, bike: THREE.Vector3, mist: number): void {
    const { lerp } = THREE.MathUtils;
    this.fog.color.lerpColors(this.air.haze, this.air.mist, mist);
    this.fog.near = lerp(FOG_START, MIST_START, mist);
    this.fog.far = lerp(this.clearFogEnd, MIST_END, mist);
    this.sun.intensity = lerp(this.air.sunStrength, SUNLIGHT_IN_MIST, mist);
    const { r, g, b } = this.fog.color;
    Object.assign(air, { x: r, y: g, z: b, w: bike.y });
    airSun.x = 1 - mist;
    this.sky.update(mist, performance.now() / 1000);
    this.glow.setMist(mist);
    this.sky.position.copy(camera);
    this.sun.target.position.copy(bike);
    this.sun.position.copy(this.air.sunDirection).multiplyScalar(30).add(bike);
  }
}
