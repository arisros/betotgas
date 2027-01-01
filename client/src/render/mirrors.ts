import * as THREE from "three";
import type { Quality } from "./graphics";

/** Matches two mirrors side by side that share a little of the middle. */
const WIDTH = 512;
const HEIGHT = 160;
const VERTICAL_FOV = 25;

/** Sky over hills over road, for when nothing is drawn. From the bottom up, as textures are stored. */
const STILL_VIEW = [0x4d4b48, 0x5b5955, 0x6b6a5c, 0x77785f, 0x9a9684, 0xb9ae9f, 0xcfc3b0, 0xcbc4b6, 0xbfc0ba, 0xb2bbbd];

function stillTexture(): THREE.DataTexture {
  const pixels = new Uint8Array(STILL_VIEW.flatMap((color) => [color >> 16, (color >> 8) & 255, color & 255, 255]));
  const texture = new THREE.DataTexture(pixels, 1, STILL_VIEW.length);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The view behind the bike, drawn once for both mirrors. */
export class Mirrors {
  private readonly target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, samples: 4 });
  private readonly still = stillTexture();
  private readonly camera = new THREE.PerspectiveCamera(VERTICAL_FOV, WIDTH / HEIGHT, 0.1, 340);
  private readonly scale = new THREE.Vector3();
  private frameInterval = 0;
  private framesUntilDraw = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {}

  setQuality({ mirrorInterval, drawDistance }: Quality): void {
    this.frameInterval = mirrorInterval;
    this.camera.far = drawDistance;
    this.camera.updateProjectionMatrix();
  }

  /** What the mirrors show now. Without a place to look from, nothing is drawn. */
  update(rearView: THREE.Object3D | null): THREE.Texture {
    if (!rearView || this.frameInterval === 0) {
      this.framesUntilDraw = 0;
      return this.still;
    }
    if (this.framesUntilDraw === 0) {
      this.draw(rearView);
      this.framesUntilDraw = this.frameInterval;
    }
    this.framesUntilDraw--;
    return this.target.texture;
  }

  /** A picture drawn off the screen needs shaders of its own, so they are made before the rider looks. */
  warmUp(camera: THREE.Camera): void {
    if (this.frameInterval !== 0) this.draw(camera);
  }

  private draw(rearView: THREE.Object3D): void {
    const { renderer, camera } = this;
    rearView.matrixWorld.decompose(camera.position, camera.quaternion, this.scale);
    // The shadows of the last frame are close enough, and drawing them again would cost as much as the view.
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
  }
}
