import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { Quality } from "./graphics";

const SHARP_LAYER = 4;
/** Metres per second at which the blur starts and at which it is complete. */
const START_SPEED = 14;
const FULL_SPEED = 30;
/** Faster than any bike, so the camera has jumped to another place. */
const JUMP_SPEED = 80;
/** What riders set on a helmet camera. */
const SHUTTER_SECONDS = 1 / 120;
/** Typical metres from the camera's path to what fills the edges: the road is nearer and the hills are further. */
const EDGE_DISTANCE = 5;
/** How fast the blur follows the camera, per second. */
const FOLLOW_RATE = 6;

const VERTEX = /* glsl */ `
varying vec2 place;
void main() {
  place = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
#define SAMPLES 8
uniform sampler2D picture;
uniform sampler2D sharp;
uniform vec2 center;
uniform float aspect;
uniform float amount;
varying vec2 place;

void main() {
  vec4 own = texture2D(picture, place);
  float ownSharp = texture2D(sharp, place).r;
  vec2 away = place - center;
  // Near things are far from the centre and pass faster, so the blur grows with the square of the distance.
  vec2 smear = away * min(length(away * vec2(aspect, 1.0)) * amount, 0.06);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 sum = own.rgb * 0.01;
  float weight = 0.01;
  for (int i = 0; i < SAMPLES; i++) {
    vec2 at = place + smear * ((float(i) + jitter) / float(SAMPLES) - 0.5);
    float share = 1.0 - texture2D(sharp, at).r;
    sum += texture2D(picture, at).rgb * share;
    weight += share;
  }
  gl_FragColor = vec4(mix(sum / weight, own.rgb, ownSharp), 1.0);
}`;

export interface Blur {
  /** The point the camera moves towards, from 0 to 1 across and up the screen. */
  center: THREE.Vector2;
  /** 0 for none. */
  amount: number;
}

const ahead = new THREE.Vector3();
const direction = new THREE.Vector3();

/** The blur of a camera that moves at this velocity, in metres per second. */
export function blurOf(velocity: THREE.Vector3, camera: THREE.PerspectiveCamera, blur: Blur): Blur {
  const speed = velocity.length();
  blur.amount = 0;
  if (speed <= START_SPEED) return blur;
  camera.getWorldDirection(ahead);
  const forward = direction.copy(velocity).divideScalar(speed).dot(ahead);
  // A camera that looks sideways has no point to blur around.
  const share = THREE.MathUtils.smoothstep(speed, START_SPEED, FULL_SPEED) * THREE.MathUtils.smoothstep(Math.abs(forward), 0.7, 0.9);
  if (share === 0) return blur;
  const point = direction.multiplyScalar(Math.sign(forward)).add(camera.position).project(camera);
  blur.center.set((point.x + 1) / 2, (point.y + 1) / 2);
  const viewHeight = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom;
  blur.amount = share * speed * SHUTTER_SECONDS * viewHeight / EDGE_DISTANCE;
  return blur;
}

/** Smears what passes the camera at speed. It costs nothing below the speed where it starts. */
export class MotionBlur {
  /** The camera's smoothed velocity in metres per second, also kept while the blur is off. */
  readonly velocity = new THREE.Vector3();
  private readonly move = new THREE.Vector3();
  private readonly lastPosition = new THREE.Vector3();
  private readonly size = new THREE.Vector2();
  private readonly blur: Blur = { center: new THREE.Vector2(), amount: 0 };
  private readonly mask = new THREE.WebGLRenderTarget(1, 1);
  private readonly maskScene = new THREE.Scene();
  private picture = new THREE.FramebufferTexture(1, 1);
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: {
      picture: { value: null }, sharp: { value: this.mask.texture }, center: { value: this.blur.center },
      aspect: { value: 1 }, amount: { value: 0 },
    },
  });
  private readonly quad = new FullScreenQuad(this.material);
  private isOn = false;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.maskScene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false });
    this.maskScene.matrixWorldAutoUpdate = false;
  }

  setQuality({ hasMotionBlur }: Quality): void {
    this.isOn = hasMotionBlur;
  }

  /** Call after the scene is drawn. What is in `sharp` moves with the camera and stays clear. */
  draw(camera: THREE.PerspectiveCamera, sharp: THREE.Object3D, seconds: number): void {
    this.follow(camera.position, seconds);
    if (!this.isOn) return;
    const { amount } = blurOf(this.velocity, camera, this.blur);
    if (amount === 0) return;
    this.smear(camera, sharp);
  }

  /** Makes what the blur needs before the bike is fast enough for it. */
  warmUp(camera: THREE.PerspectiveCamera, sharp: THREE.Object3D): void {
    if (!this.isOn) return;
    this.blur.amount = 0;
    this.smear(camera, sharp);
  }

  private smear(camera: THREE.PerspectiveCamera, sharp: THREE.Object3D): void {
    const { renderer, material, quad } = this;
    this.fit();
    renderer.copyFramebufferToTexture(this.picture);
    this.drawMask(camera, sharp);
    material.uniforms.picture!.value = this.picture;
    material.uniforms.aspect!.value = camera.aspect;
    material.uniforms.amount!.value = this.blur.amount;
    renderer.autoClear = false;
    quad.render(renderer);
    renderer.autoClear = true;
  }

  private follow(position: THREE.Vector3, seconds: number): void {
    this.move.subVectors(position, this.lastPosition);
    this.lastPosition.copy(position);
    if (seconds <= 0) return;
    this.move.divideScalar(seconds);
    if (this.move.length() > JUMP_SPEED) this.velocity.set(0, 0, 0);
    else this.velocity.lerp(this.move, 1 - Math.exp(-FOLLOW_RATE * seconds));
  }

  private fit(): void {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    if (this.picture.image.width === x && this.picture.image.height === y) return;
    this.picture.dispose();
    this.picture = new THREE.FramebufferTexture(x, y);
    this.picture.magFilter = this.picture.minFilter = THREE.LinearFilter;
    this.mask.setSize(Math.ceil(x / 2), Math.ceil(y / 2));
  }

  private drawMask(camera: THREE.PerspectiveCamera, sharp: THREE.Object3D): void {
    const { renderer, maskScene } = this;
    sharp.traverse((part) => {
      if (part instanceof THREE.Mesh && !(part.material as THREE.Material).transparent) part.layers.enable(SHARP_LAYER);
    });
    // Drawn from here without leaving the real scene.
    maskScene.children = [sharp];
    const seen = camera.layers.mask;
    camera.layers.set(SHARP_LAYER);
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.mask);
    renderer.render(maskScene, camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
    camera.layers.mask = seen;
  }
}
