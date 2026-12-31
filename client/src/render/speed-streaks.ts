import * as THREE from "three";
import type { Quality } from "./graphics";
import { blurOf, type Blur } from "./motion-blur";

/** Metres per second at which the streaks start to show and are complete, about 60 and 85 km/h. */
const START_SPEED = 17;
const FULL_SPEED = 24;
export const STREAKS = 36;

const VERTEX = /* glsl */ `
// Radians around the point ahead, where it is on its way out, and a random share.
attribute vec3 streak;
uniform vec2 center;
uniform float aspect;
uniform float travel;
varying vec2 corner;
varying vec2 place;
varying float life;

void main() {
  float way = fract(streak.y + travel * (0.8 + 0.4 * streak.z));
  vec2 away = vec2(cos(streak.x), sin(streak.x));
  // Faster and longer on the way out, as things beside the road are.
  // By the width of the picture, so that an upright one has as many in view.
  float reach = aspect * (0.18 + way * (0.2 + 0.35 * way));
  float slim = clamp(aspect, 0.6, 1.0);
  float size = (0.08 + 0.22 * way) * slim;
  vec2 offset = away * (reach + position.x * size) + vec2(-away.y, away.x) * position.y * (0.007 + 0.006 * streak.z) * slim;
  place = center + offset / vec2(aspect, 1.0);
  corner = position.xy;
  life = way;
  gl_Position = vec4(place * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float strength;
varying vec2 corner;
varying vec2 place;
varying float life;

void main() {
  // Nothing over the road ahead in the middle, or over the dashboard below.
  float beside = smoothstep(0.18, 0.32, abs(place.x - 0.5));
  float above = smoothstep(0.36, 0.52, place.y);
  float shape = (1.0 - 4.0 * corner.y * corner.y) * sqrt(max(sin(corner.x * 3.14159), 0.0));
  float alpha = 0.75 * strength * beside * above * shape * smoothstep(0.0, 0.2, life);
  gl_FragColor = vec4(1.0, 0.98, 0.94, alpha);
}`;

/** How much of the streaks a camera at this velocity shows, from 0 to 1. `blur` gets the point they fly out of. */
export function streaksOf(velocity: THREE.Vector3, camera: THREE.PerspectiveCamera, blur: Blur): number {
  // The blur knows when the camera looks where it goes.
  if (blurOf(velocity, camera, blur).amount === 0) return 0;
  return THREE.MathUtils.smoothstep(velocity.length(), START_SPEED, FULL_SPEED);
}

/** Two triangles for each streak, spread over both sides of the picture and the same on every run. */
function streakGeometry(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const streaks = new Float32Array(STREAKS * 3);
  for (let i = 0; i < STREAKS; i++) {
    const share = (i * 0.618034) % 1;
    // From a little below level to well above it, on the right and on the left in turn.
    const angle = -0.6 + 1.3 * ((i * 0.414214) % 1);
    streaks.set([i % 2 ? Math.PI - angle : angle, share, (i * 0.732051) % 1], i * 3);
  }
  geometry.setAttribute("streak", new THREE.InstancedBufferAttribute(streaks, 3));
  geometry.instanceCount = STREAKS;
  return geometry;
}

/** Wind drawn past the sides of the picture at high speed, in one draw call. */
export class SpeedStreaks {
  private readonly blur: Blur = { center: new THREE.Vector2(), amount: 0 };
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      center: { value: this.blur.center }, aspect: { value: 1 }, travel: { value: 0 }, strength: { value: 0 },
    },
  });
  private readonly mesh = new THREE.Mesh(streakGeometry(), this.material);
  private readonly camera = new THREE.OrthographicCamera();
  private isOn = false;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mesh.frustumCulled = false;
  }

  /** A level that allows nothing over the view gets no streaks. */
  setQuality({ hasOverlay }: Quality): void {
    this.isOn = hasOverlay;
  }

  /** Makes the shader before the bike is fast enough to show any streak. */
  warmUp(): void {
    if (!this.isOn) return;
    this.material.uniforms.strength!.value = 0;
    this.renderer.autoClear = false;
    this.renderer.render(this.mesh, this.camera);
    this.renderer.autoClear = true;
  }

  /** Call after the scene is drawn. */
  draw(camera: THREE.PerspectiveCamera, velocity: THREE.Vector3, seconds: number): void {
    if (!this.isOn) return;
    const strength = streaksOf(velocity, camera, this.blur);
    if (strength === 0) return;
    const { uniforms } = this.material;
    uniforms.aspect!.value = camera.aspect;
    uniforms.strength!.value = strength;
    uniforms.travel!.value = (uniforms.travel!.value + seconds * velocity.length() / 18) % 5;
    this.renderer.autoClear = false;
    this.renderer.render(this.mesh, this.camera);
    this.renderer.autoClear = true;
  }
}
