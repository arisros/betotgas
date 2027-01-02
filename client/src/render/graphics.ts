export type GraphicsLevel = "auto" | "realistic" | "light";

/** Everything a graphics level decides. New effects add a field here and read it when it changes. */
export interface Quality {
  /** Pixels drawn per screen pixel, at most. */
  pixelRatio: number;
  /** Shadow map pixels along one side, or 0 for no cast shadows. */
  shadowSize: number;
  /** Metres around the bike that cast shadows. */
  shadowReach: number;
  /** Metres. */
  drawDistance: number;
  /** Frames from one drawing of the mirrors to the next, or 0 for a still picture. */
  mirrorInterval: number;
  hasMotionBlur: boolean;
  /** Whether a soft picture may lie over the whole view. */
  hasOverlay: boolean;
  /** Whether lamps bloom. */
  hasGlow: boolean;
  /** Whether leaves let light through, grass reaches far along the road and tea has loose shoots. */
  hasFullPlants: boolean;
  /** Whether there are more plants, roadside posts, stones and flowers. */
  hasDenseScenery: boolean;
  /** Whether bikes, riders and the road have their fine roughness and relief. */
  hasFullSurfaces: boolean;
  /** Whether water and the wet road mirror the sky, the hills and the lamps. */
  hasReflections: boolean;
  /** Whether things darken the road under them, bikes shade and wear in their gaps and traffic is glossy. */
  hasGrounding: boolean;
}

/** From the best picture to the fastest. Each step gives up one thing. */
export const QUALITY_STEPS: readonly Quality[] = [
  { pixelRatio: 2, shadowSize: 2048, shadowReach: 26, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: true, hasOverlay: true, hasGlow: true, hasDenseScenery: true, hasFullPlants: true, hasFullSurfaces: true, hasReflections: true, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 2048, shadowReach: 26, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: true, hasOverlay: true, hasGlow: true, hasDenseScenery: true, hasFullPlants: true, hasFullSurfaces: true, hasReflections: true, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: true, hasOverlay: true, hasGlow: true, hasDenseScenery: true, hasFullPlants: true, hasFullSurfaces: true, hasReflections: true, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: true, hasOverlay: true, hasGlow: true, hasDenseScenery: false, hasFullPlants: true, hasFullSurfaces: true, hasReflections: true, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: false, hasOverlay: true, hasGlow: true, hasDenseScenery: false, hasFullPlants: true, hasFullSurfaces: true, hasReflections: true, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: true, hasFullSurfaces: true, hasReflections: true, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: true, hasFullSurfaces: true, hasReflections: false, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: true, hasFullSurfaces: false, hasReflections: false, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: false, hasFullSurfaces: false, hasReflections: false, hasGrounding: true },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 340, mirrorInterval: 2, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: false, hasFullSurfaces: false, hasReflections: false, hasGrounding: false },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 230, mirrorInterval: 2, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: false, hasFullSurfaces: false, hasReflections: false, hasGrounding: false },
  { pixelRatio: 1.6, shadowSize: 1024, shadowReach: 7, drawDistance: 230, mirrorInterval: 0, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: false, hasFullSurfaces: false, hasReflections: false, hasGrounding: false },
  { pixelRatio: 1.25, shadowSize: 1024, shadowReach: 7, drawDistance: 230, mirrorInterval: 0, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: false, hasFullSurfaces: false, hasReflections: false, hasGrounding: false },
  { pixelRatio: 1.25, shadowSize: 0, shadowReach: 0, drawDistance: 230, mirrorInterval: 0, hasMotionBlur: false, hasOverlay: false, hasGlow: true, hasDenseScenery: false, hasFullPlants: false, hasFullSurfaces: false, hasReflections: false, hasGrounding: false },
  { pixelRatio: 1.25, shadowSize: 0, shadowReach: 0, drawDistance: 230, mirrorInterval: 0, hasMotionBlur: false, hasOverlay: false, hasGlow: false, hasDenseScenery: false, hasFullPlants: false, hasFullSurfaces: false, hasReflections: false, hasGrounding: false },
];
const FASTEST = QUALITY_STEPS.length - 1;
const AUTO_START = 2;
const CHECK_FRAMES = 60;
/** Slower than 30 FPS. A phone saving battery is held at exactly 30, which is fine. */
const SLOW_FRAME_SECONDS = 1 / 28;
const FAST_FRAME_SECONDS = 1 / 50;
/** Checks in a row with time to spare before the picture gets better, because every change can stop it for a moment. */
const GOOD_CHECKS_TO_RAISE = 2;

export class Graphics {
  private level: GraphicsLevel = "auto";
  private step: number;
  /** The best step this phone has not failed at. */
  private bestStep = 0;
  private hasRaised = false;
  private goodChecks = 0;
  private frames: number[] = [];

  /** A modest phone stays at the fastest step until its rider picks another level. */
  constructor(private readonly isModest = false) {
    this.step = this.autoStart;
  }

  private get autoStart(): number {
    return this.isModest ? FASTEST : AUTO_START;
  }

  get quality(): Quality {
    return QUALITY_STEPS[this.step]!;
  }

  setLevel(level: GraphicsLevel): void {
    this.level = level;
    this.step = { auto: this.autoStart, realistic: 0, light: FASTEST }[level];
    this.bestStep = 0;
    this.hasRaised = false;
    this.goodChecks = 0;
    this.frames = [];
  }

  /** Returns true when the quality changed. */
  measure(frameSeconds: number): boolean {
    if (this.level !== "auto" || this.isModest) return false;
    this.frames.push(frameSeconds);
    if (this.frames.length < CHECK_FRAMES) return false;
    // The middle frame ignores single hitches, such as a model that is still loading.
    const sorted = this.frames.sort((a, b) => a - b);
    const typical = sorted[CHECK_FRAMES / 2]!;
    // A better picture needs more than a fast middle frame: nearly every frame has to be fast.
    const hasTimeToSpare = sorted[Math.floor(CHECK_FRAMES * 0.9)]! < FAST_FRAME_SECONDS;
    this.goodChecks = hasTimeToSpare ? this.goodChecks + 1 : 0;
    this.frames = [];
    const before = this.step;
    if (typical > SLOW_FRAME_SECONDS) {
      this.step = Math.min(before + 1, FASTEST);
      if (this.hasRaised) this.bestStep = this.step;
    } else if (this.goodChecks >= GOOD_CHECKS_TO_RAISE && before > this.bestStep) {
      this.step = before - 1;
      this.hasRaised = true;
      this.goodChecks = 0;
    }
    return this.step !== before;
  }
}
