import * as THREE from "three";
import { NAME_LAYER } from "../bike/bike-view";
import { Graphics,type GraphicsLevel, type Quality } from "./graphics";
import { MotionBlur } from "./motion-blur";
import { Reflections } from "./reflections";
import { SpeedStreaks } from "./speed-streaks";

/** Owns the canvas and the scene, and lowers the graphics when the phone is slow. */
export class Stage {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.06, 340);
  readonly scene = new THREE.Scene();
  readonly renderer: THREE.WebGLRenderer;
  private readonly graphics = new Graphics();
  private readonly motionBlur: MotionBlur;
  private readonly reflections: Reflections;
  private readonly streaks: SpeedStreaks;
  private readonly qualityListeners: ((quality: Quality) => void)[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.camera.layers.enable(NAME_LAYER);
    this.reflections = new Reflections(this.renderer, this.scene);
    this.onQuality((quality) => this.reflections.setQuality(quality));
    this.motionBlur = new MotionBlur(this.renderer);
    this.onQuality((quality) => this.motionBlur.setQuality(quality));
    this.streaks = new SpeedStreaks(this.renderer);
    this.onQuality((quality) => this.streaks.setQuality(quality));
    // The world reads it from here, since the game does not hand the graphics level to it.
    this.onQuality(({ hasFullPlants }) => (this.scene.userData.hasFullPlants = hasFullPlants));
    this.onQuality(({ hasDenseScenery }) => (this.scene.userData.hasDenseScenery = hasDenseScenery));
    this.onQuality(({ hasFullSurfaces }) => (this.scene.userData.hasFullSurfaces = hasFullSurfaces));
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

  /**
   * Draws everything once, hidden and far away things too, so that no shader, texture or shape is made for the
   * first time on the way. Whoever draws the scene elsewhere does it in `alsoDraw`.
   */
  warmUp(sharp: THREE.Object3D, alsoDraw: () => void): void {
    const restore = revealAll(this.scene);
    this.renderer.render(this.scene, this.camera);
    alsoDraw();
    this.reflections.warmUp(this.camera);
    this.motionBlur.warmUp(this.camera, sharp);
    this.streaks.warmUp();
    restore();
  }

  /** What is in `sharp` stays clear when the rest blurs at speed. */
  render(frameSeconds: number, sharp: THREE.Object3D): void {
    // Before the view, which shows the picture on water and wet road.
    this.reflections.update(this.camera);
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

/** Shows every hidden thing and keeps it from being left out of the view. Returns what puts it all back. */
export function revealAll(root: THREE.Object3D): () => void {
  const undo: (() => void)[] = [];
  const reveal = (object: THREE.Object3D, isSeen: boolean) => {
    const { visible, frustumCulled } = object;
    // A light that was dark stays dark, because every shader is made for the number of lights.
    const isLight = object instanceof THREE.Light;
    object.visible = isLight ? isSeen && visible : true;
    object.frustumCulled = false;
    undo.push(() => Object.assign(object, { visible, frustumCulled }));
    for (const child of object.children) reveal(child, isSeen && visible);
  };
  reveal(root, true);
  return () => undo.forEach((step) => step());
}
