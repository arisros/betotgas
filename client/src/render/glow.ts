import * as THREE from "three";
import { REFLECTED_LAYER } from "./reflections";

/**
 * What an object puts in `userData.glow` to bloom. It glows while it and everything above it is visible. Other
 * areas write the same fields without importing this, and an InstancedMesh glows once for each instance.
 */
export interface GlowSpec {
  /** Six numbers a lamp, in the object's frame: its place, then the way it faces, or zeros to shine all ways. */
  points: readonly number[];
  color: number;
  /** Metres across and high, times the scale of the object. */
  width: number;
  height: number;
  strength?: number;
  /** For a lamp that is switched by something other than `visible`. */
  isLit?: () => boolean;
  /** Metres from the camera beyond which it is left out. */
  reach?: number;
  /** Never moves, so lamps that do come first when there are too many. */
  isStill?: boolean;
}

export const MOST_GLOWS = 512;
const FLOATS = 11;
const REACH = 170;
const FRAMES_BETWEEN_LOOKS = 30;
/** The opacity of the rain when it pours. */
const FULL_RAIN = 0.45;

const GLOW_IN_CLEAR_AIR = 0.45;
const GLOW_FROM_WEATHER = 0.55;
const GROWTH_FROM_WEATHER = 0.6;

const vertexShader = `
  attribute vec3 center;
  attribute vec3 tint;
  attribute vec2 size;
  attribute vec3 facing;
  uniform float amount, grow, fadeFrom;
  varying vec2 vCorner;
  varying vec3 vTint;

  void main() {
    vec4 place = viewMatrix * vec4(center, 1.0);
    float distance = length(place.xyz);
    float seen = dot(facing, facing) < 0.5 ? 1.0 : smoothstep(0.0, 0.6, dot(facing, normalize(cameraPosition - center)));
    seen *= (1.0 - smoothstep(fadeFrom, fadeFrom * 2.0, distance)) * smoothstep(0.4, 1.6, distance);
    vCorner = position.xy * 2.0;
    vTint = tint * amount * seen;
    // Drawn a little towards the eye, so the lamp's own housing does not cut the halo in half.
    float nearer = max(1.0 - 0.35 / max(distance, 0.001), 0.5);
    place.xyz *= nearer;
    place.xy += position.xy * size * grow * nearer;
    gl_Position = seen > 0.003 ? projectionMatrix * place : vec4(0.0, 0.0, 2.0, 1.0);
  }`;

const fragmentShader = `
  varying vec2 vCorner;
  varying vec3 vTint;

  void main() {
    float fall = max(1.0 - length(vCorner), 0.0);
    if (fall <= 0.0) discard;
    gl_FragColor = vec4(vTint * fall * fall, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** A soft bloom round everything that gives light, all of it in one draw call and without a texture. */
export class Glow {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly data = new Float32Array(MOST_GLOWS * FLOATS);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, FLOATS);
  private sources: THREE.Object3D[] = [];
  private rain: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> | null = null;
  private framesUntilLook = 0;
  private thingsSeen = -1;
  private count = 0;
  private mist = 0;
  private rainStrength = 0;
  private isOn = true;
  private readonly matrix = new THREE.Matrix4();
  private readonly instance = new THREE.Matrix4();
  private readonly place = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly tint = new THREE.Color();

  /** `dim` is from 0 in bright daylight to 1 at dusk. */
  constructor(private readonly scene: THREE.Scene, private readonly dim: number) {
    const geometry = new THREE.InstancedBufferGeometry();
    const corners = new THREE.PlaneGeometry(1, 1);
    geometry.index = corners.index;
    geometry.setAttribute("position", corners.getAttribute("position"));
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    for (const [name, size, offset] of [["center", 3, 0], ["tint", 3, 3], ["size", 2, 6], ["facing", 3, 8]] as const) {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
    }
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { amount: { value: 0 }, grow: { value: 1 }, fadeFrom: { value: REACH } },
    }));
    this.mesh.name = "glow";
    this.mesh.layers.enable(REFLECTED_LAYER);
    this.mesh.frustumCulled = false;
    // The last moment before the scene is sorted and uploaded, when every lamp has its place for this picture.
    scene.onBeforeRender = (_renderer, _scene, camera) => this.gather(camera);
    scene.add(this.mesh);
  }

  /** How many halos the last picture had. */
  get shown(): number {
    return this.count;
  }

  /** How hard it rained in the last picture, from 0 to 1. */
  get wetness(): number {
    return this.rainStrength;
  }

  setEnabled(isOn: boolean): void {
    this.isOn = isOn;
    this.mesh.visible = isOn;
  }

  /** `mist` goes from 0 in clear air to 1. */
  setMist(mist: number): void {
    this.mist = mist;
  }

  gather(camera: THREE.Camera): void {
    // The air needs to know about rain even when nothing glows.
    this.look();
    const { rain, scene, mesh } = this;
    this.rainStrength = rain && this.isShown(rain) ? Math.min(rain.material.opacity / FULL_RAIN, 1) : 0;
    if (!this.isOn) return;
    const weather = Math.min(Math.max(this.mist, this.rainStrength), 1);
    const { amount, grow, fadeFrom } = mesh.material.uniforms;
    amount!.value = this.dim * GLOW_IN_CLEAR_AIR * (1 - weather) + GLOW_FROM_WEATHER * weather + 0.1;
    grow!.value = 1 + GROWTH_FROM_WEATHER * weather;
    // Mist spreads a light rather than hiding it, so a halo reaches a little past the fog.
    fadeFrom!.value = scene.fog instanceof THREE.Fog ? scene.fog.far * 0.9 : REACH;

    this.count = 0;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    for (const source of this.sources) {
      const spec = source.userData.glow as GlowSpec;
      if (!this.isShown(source) || spec.isLit?.() === false) continue;
      if (source instanceof THREE.InstancedMesh) {
        for (let index = 0; index < source.count; index++) {
          source.getMatrixAt(index, this.instance);
          this.add(spec, this.matrix.multiplyMatrices(source.matrixWorld, this.instance));
        }
      } else this.add(spec, source.matrixWorld);
    }
    mesh.geometry.instanceCount = this.count;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, Math.max(this.count, 1) * FLOATS);
    this.buffer.needsUpdate = true;
  }

  private add(spec: GlowSpec, matrix: THREE.Matrix4): void {
    const { points, color, width, height, strength = 1, reach = REACH } = spec;
    const { data, place, way, eye } = this;
    const scale = Math.hypot(matrix.elements[0]!, matrix.elements[1]!, matrix.elements[2]!);
    this.tint.setHex(color).multiplyScalar(strength);
    for (let point = 0; point < points.length && this.count < MOST_GLOWS; point += 6) {
      place.set(points[point]!, points[point + 1]!, points[point + 2]!).applyMatrix4(matrix);
      if (place.distanceToSquared(eye) > reach * reach) continue;
      way.set(points[point + 3]!, points[point + 4]!, points[point + 5]!);
      if (way.lengthSq() > 0) way.transformDirection(matrix);
      const at = this.count++ * FLOATS;
      place.toArray(data, at);
      this.tint.toArray(data, at + 3);
      data[at + 6] = width * scale;
      data[at + 7] = height * scale;
      way.toArray(data, at + 8);
    }
  }

  /** Finds what glows. Traffic and friends arrive during a ride, so it looks again now and then. */
  private look(): void {
    const things = this.scene.children.length;
    if (things === this.thingsSeen && this.framesUntilLook-- > 0) return;
    this.thingsSeen = things;
    this.framesUntilLook = FRAMES_BETWEEN_LOOKS;
    const moving: THREE.Object3D[] = [];
    const still: THREE.Object3D[] = [];
    this.rain = null;
    this.scene.traverse((object) => {
      const spec = object.userData.glow as GlowSpec | undefined;
      if (spec) (spec.isStill ? still : moving).push(object);
      if (object.userData.isRain) this.rain = object as THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
    });
    this.sources = moving.concat(still);
  }

  private isShown(object: THREE.Object3D): boolean {
    for (let at: THREE.Object3D | null = object; at; at = at.parent) {
      if (!at.visible) return false;
      if (at === this.scene) return true;
    }
    return false;
  }
}
