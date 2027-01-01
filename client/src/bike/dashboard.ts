import * as THREE from "three";
import {
  FACE_COLOR, FUEL_STEPS, PIXELS_PER_METRE, faceGeometry, tachometer, type EngineScale, type Face, type Shown,
} from "./dashboard-faces";

export interface Readings {
  kilometresPerHour: number;
  /** From 0 to 1. Left out for friends, whose engine is not known. */
  engineSpeed?: number;
  /** 1 is the first gear. Left out for friends. */
  gear?: number;
  isLeftLit: boolean;
  isRightLit: boolean;
  isHighBeam: boolean;
  /** From 0 to 1, and the charge on an electric bike. Left out for friends, like the time. */
  fuel?: number;
  isFuelLow: boolean;
  /** Hours and minutes, such as 07:45. */
  time?: string;
  /** The engine has stalled, as it does in a fall. */
  hasStalled: boolean;
  isSliding: boolean;
}

/** The instruments behind their glass. They are drawn again only when something on them changes. */
export class Dashboard {
  readonly mesh: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshStandardMaterial>;
  private readonly context: CanvasRenderingContext2D;
  private readonly drawing: THREE.CanvasTexture;
  private shown = "";

  constructor(private readonly face: Face, private readonly engine: EngineScale) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(face.width * PIXELS_PER_METRE);
    canvas.height = Math.round(face.height * PIXELS_PER_METRE);
    this.context = canvas.getContext("2d")!;
    this.drawing = new THREE.CanvasTexture(canvas);
    this.drawing.colorSpace = THREE.SRGBColorSpace;
    this.drawing.anisotropy = 8;
    this.mesh = new THREE.Mesh(
      faceGeometry(face),
      new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.12, emissive: 0xffffff, emissiveMap: this.drawing }),
    );
  }

  show({ engineSpeed, gear, fuel, ...readings }: Readings): void {
    const { gears, isElectric } = this.engine;
    const shown: Shown = {
      ...readings,
      gears,
      isElectric,
      gear: gears > 0 ? gear : undefined,
      revs: engineSpeed === undefined || isElectric ? undefined : tachometer(this.engine, engineSpeed),
      charge: fuel === undefined || !isElectric ? undefined : Math.ceil(fuel * 100),
      fuelSteps: fuel === undefined ? undefined : Math.ceil(fuel * FUEL_STEPS),
    };
    const key = [
      shown.kilometresPerHour, shown.revs?.lit, shown.gear, shown.fuelSteps, shown.charge, shown.isFuelLow, shown.time,
      shown.isLeftLit, shown.isRightLit, shown.isHighBeam, shown.hasStalled, shown.isSliding,
    ].join();
    if (key === this.shown) return;
    this.shown = key;
    const { width, height } = this.context.canvas;
    this.context.fillStyle = FACE_COLOR;
    this.context.fillRect(0, 0, width, height);
    this.face.draw(this.context, shown);
    this.drawing.needsUpdate = true;
  }

  dispose(): void {
    this.drawing.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
  }
}
