import * as THREE from "three";
import { NAME_LAYER } from "../bike/bike-view";
import { Graphics,type GraphicsLevel, type Quality } from "./graphics";
import { MotionBlur } from "./motion-blur";
import { SpeedStreaks } from "./speed-streaks";

/** Owns the canvas and the scene, and lowers the graphics when the phone is slow. */
export class Stage {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.06, 340);
  readonly scene = new THREE.Scene();
  readonly renderer: THREE.WebGLRenderer;
  private readonly graphics = new Graphics();
  private readonly motionBlur: MotionBlur;
  private readonly streaks: SpeedStreaks;
  private readonly qualityListeners: ((quality: Quality) => void)[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.camera.layers.enable(NAME_LAYER);
    this.motionBlur = new MotionBlur(this.renderer);
    this.onQuality((quality) => this.motionBlur.setQuality(quality));
    this.streaks = new SpeedStreaks(this.renderer);
    this.onQuality((quality) => this.streaks.setQuality(quality));
    this.resize();
    // An iPhone sends its resize event before the page has its new size.
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  /** Lets glossy paint and wet tarmac mirror the sky. */
  reflectionsOf(sky: THREE.Object3D): THREE.Texture {
    const generator = new THREE.PMREMGenerator(this.renderer);
    const skyOnly = new THREE.Scene();
    skyOnly.add(sky);
    const { texture } = generator.fromScene(skyOnly, 0, 1, 400);
    generator.dispose();
    return texture;
  }

  setGraphics(level: GraphicsLevel): void {
    this.graphics.setLevel(level);
    this.applyQuality();
  }

  /** Calls the listener now and whenever the graphics change. */
  onQuality(listener: (quality: Quality) => void): void {
    this.qualityListeners.push(listener);
    listener(this.graphics.quality);
  }

  /** What is in `sharp` stays clear when the rest blurs at speed. */
  render(frameSeconds: number, sharp: THREE.Object3D): void {
    this.renderer.render(this.scene, this.camera);
    this.motionBlur.draw(this.camera, sharp, frameSeconds);
    // After the blur, so that the streaks stay crisp.
    this.streaks.draw(this.camera, this.motionBlur.velocity, frameSeconds);
    if (this.graphics.measure(frameSeconds)) this.applyQuality();
  }

  private applyQuality(): void {
    this.resize();
    for (const listener of this.qualityListeners) listener(this.graphics.quality);
  }

  private resize(): void {
    const { pixelRatio, drawDistance } = this.graphics.quality;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatio));
    const { clientWidth, clientHeight } = this.renderer.domElement;
    if (!clientWidth || !clientHeight) return;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.far = drawDistance;
    this.camera.updateProjectionMatrix();
  }
}
