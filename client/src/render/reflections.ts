import * as THREE from "three";
import type { Quality } from "./graphics";

/** Anything on this layer is drawn into the picture. Other areas enable the same number without importing this. */
export const REFLECTED_LAYER = 5;
/** The sky is drawn first and on its own, because the cut at the surface would take part of it away. */
export const SKY_LAYER = 6;

/**
 * What an object at the top of the scene puts in `userData.reflector` to have the scene mirrored in a flat surface.
 * Other areas write the same shape without importing this.
 */
export interface ReflectorSpec {
  /** The surface to mirror in, facing up, or null while the camera sees none. */
  planeFor(view: THREE.PerspectiveCamera): THREE.Plane | null;
  /** The picture and what takes a place in the world to a place in it, or null while there is none. */
  show(picture: THREE.Texture | null, toPicture: THREE.Matrix4): void;
}

const WIDTH = 384;
const HEIGHT = 216;
const FRAMES_BETWEEN_DRAWS = 2;
/** Degrees wider than the view, so the picture still covers its edges a frame later. */
const MARGIN = 6;
const NEAR = 0.5;
/** Times the far end of the view, because the cut at the surface tilts the far plane. */
const FAR_SHARE = 2;
/** Metres under the surface that are still drawn, so no gap shows at a shore. */
const CUT_BELOW = 0.05;

const direction = new THREE.Vector3();
const up = new THREE.Vector3();
const eye = new THREE.Vector3();
const cut = new THREE.Plane();
const corner = new THREE.Vector4();
const clip = new THREE.Vector4();

/** Puts `camera` where `view` would be seen from behind the surface. */
export function mirrorCamera(camera: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, plane: THREE.Plane): void {
  const { normal } = plane;
  eye.setFromMatrixPosition(view.matrixWorld);
  camera.position.copy(eye).addScaledVector(normal, -2 * plane.distanceToPoint(eye));
  view.getWorldDirection(direction).reflect(normal);
  up.set(0, 1, 0).transformDirection(view.matrixWorld).reflect(normal);
  camera.up.copy(up);
  camera.lookAt(direction.add(camera.position));
  camera.updateMatrixWorld();
  Object.assign(camera, { fov: view.fov + MARGIN, aspect: view.aspect, near: NEAR, far: view.far * FAR_SHARE });
  camera.updateProjectionMatrix();
}

/** Moves the near plane of `camera` onto the surface, so nothing under it gets into the picture. */
export function cutAtSurface(camera: THREE.PerspectiveCamera, plane: THREE.Plane): void {
  cut.copy(plane);
  cut.constant += CUT_BELOW;
  cut.applyMatrix4(camera.matrixWorldInverse);
  const { elements } = camera.projectionMatrix;
  clip.set(cut.normal.x, cut.normal.y, cut.normal.z, cut.constant);
  corner.set(
    (Math.sign(clip.x) + elements[8]!) / elements[0]!, (Math.sign(clip.y) + elements[9]!) / elements[5]!,
    -1, (1 + elements[10]!) / elements[14]!,
  );
  clip.multiplyScalar(2 / clip.dot(corner));
  [elements[2], elements[6], elements[10], elements[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/** A small picture of the sky, the hills and the lamps as a flat surface mirrors them. */
export class Reflections {
  private readonly target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType });
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly toPicture = new THREE.Matrix4();
  private spec: ReflectorSpec | undefined;
  private isOn = false;
  private framesUntilDraw = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {}

  setQuality({ hasReflections }: Quality): void {
    this.isOn = hasReflections;
    if (!hasReflections) this.hide();
  }

  /** Draws a new picture when a surface is in view. */
  update(view: THREE.PerspectiveCamera): void {
    if (!this.isOn) return;
    view.updateMatrixWorld();
    const plane = this.reflector?.planeFor(view);
    if (!plane) return this.hide();
    if (this.framesUntilDraw === 0) {
      this.draw(view, plane);
      this.framesUntilDraw = FRAMES_BETWEEN_DRAWS;
    }
    this.framesUntilDraw--;
    this.reflector!.show(this.target.texture, this.toPicture);
  }

  /** Draws once whether or not a surface is in view, so nothing is made for the first time on the way. */
  warmUp(view: THREE.PerspectiveCamera): void {
    if (!this.isOn) return;
    view.updateMatrixWorld();
    eye.setFromMatrixPosition(view.matrixWorld);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 2 - eye.y);
    this.draw(view, plane);
    const faders: THREE.Material[] = [];
    this.scene.traverse((object) => {
      if (object.userData.canFade) faders.push((object as THREE.Mesh).material as THREE.Material);
    });
    const turn = () => faders.forEach((material) => Object.assign(material, { transparent: !material.transparent, needsUpdate: true }));
    turn();
    this.draw(view, plane);
    turn();
    this.framesUntilDraw = 0;
  }

  private get reflector(): ReflectorSpec | undefined {
    this.spec ??= this.scene.children.find((child) => child.userData.reflector)?.userData.reflector as ReflectorSpec | undefined;
    return this.spec;
  }

  private hide(): void {
    this.framesUntilDraw = 0;
    this.reflector?.show(null, this.toPicture);
  }

  private draw(view: THREE.PerspectiveCamera, plane: THREE.Plane): void {
    const { renderer, scene, camera } = this;
    mirrorCamera(camera, view, plane);
    this.toPicture.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);

    const skies: { sky: THREE.Object3D; from: THREE.Vector3 }[] = [];
    // A light that a layer left out would change the shaders, so every light is in both drawings.
    scene.traverseVisible((object) => {
      if (object instanceof THREE.Light) {
        object.layers.enable(REFLECTED_LAYER);
        object.layers.enable(SKY_LAYER);
      }
      if (object.userData.followsCamera) skies.push({ sky: object, from: object.position.clone() });
    });

    // The shadows of the last frame are close enough, and drawing them again would cost as much as the picture.
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    for (const { sky } of skies) sky.position.copy(camera.position);
    camera.layers.set(SKY_LAYER);
    renderer.render(scene, camera);
    for (const { sky, from } of skies) sky.position.copy(from);

    cutAtSurface(camera, plane);
    camera.layers.set(REFLECTED_LAYER);
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
  }
}
