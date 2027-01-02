import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MAX_CONVOY_BIKES } from "../../sim/traffic/convoy";
import { glowAsBrake, glowAsSignal } from "./lamp-glow";

const BLINK_CYCLE_SECONDS = 0.66;
const LIT_AMBER = 0xffae00;
const PAINTS = [0xc43b42, 0x4688b8, 0xdccfa8, 0x49917a] as const;
/** Left turn signal glow positions in model space (+Z forward, +Y up, +X left). */
const LEFT_FLARES = [[0.145, 0.70, -0.92], [0.175, 0.80, 0.62]] as const;
const FLARE_SIZE = 0.62;

/** Whether the synchronised left turn signals are lit at this point in the blink cycle. */
export function convoyBlink(seconds: number): boolean {
  return seconds % BLINK_CYCLE_SECONDS < BLINK_CYCLE_SECONDS / 2;
}

function flareGeometry(): THREE.BufferGeometry {
  const planes = LEFT_FLARES.map(([x, y, z]) => new THREE.PlaneGeometry(FLARE_SIZE, FLARE_SIZE).translate(x, y, z));
  return mergeGeometries(planes);
}

function flareMaterial(): THREE.MeshBasicMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,220,90,1)");
  gradient.addColorStop(0.35, "rgba(255,165,0,0.85)");
  gradient.addColorStop(1, "rgba(255,140,0,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

interface ScooterSlot {
  root: THREE.Group;
  body: THREE.Mesh;
  paint: THREE.Mesh;
  paintMaterial: THREE.MeshLambertMaterial;
  brake: THREE.Mesh;
  signalLeft: THREE.Mesh;
  flare: THREE.Mesh;
}

export interface ScooterParts {
  body: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  brake: THREE.BufferGeometry;
  signalLeft: THREE.BufferGeometry;
}

/** The 3-4 convoy scooters with individual body colours and synchronised blinking left turn signals. */
export class ConvoyView {
  readonly root = new THREE.Group();
  private readonly slots: ScooterSlot[];
  private used = 0;

  constructor(parts: ScooterParts, bodyMaterial: THREE.Material, brakeMaterial: THREE.Material) {
    const signalMaterial = new THREE.MeshBasicMaterial({
      color: LIT_AMBER, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const glowGeometry = flareGeometry();
    const glowMaterial = flareMaterial();
    this.slots = Array.from({ length: MAX_CONVOY_BIKES }, () => {
      const slotRoot = new THREE.Group();
      const body = new THREE.Mesh(parts.body, bodyMaterial);
      const paintMaterial = new THREE.MeshLambertMaterial();
      const paint = new THREE.Mesh(parts.paint, paintMaterial);
      const brake = new THREE.Mesh(parts.brake, brakeMaterial);
      const signalLeft = new THREE.Mesh(parts.signalLeft, signalMaterial);
      const flare = new THREE.Mesh(glowGeometry, glowMaterial);
      glowAsBrake(brake);
      glowAsSignal(signalLeft, LEFT_FLARES);
      slotRoot.add(body, paint, brake, signalLeft, flare);
      slotRoot.matrixAutoUpdate = false;
      slotRoot.visible = false;
      this.root.add(slotRoot);
      return { root: slotRoot, body, paint, paintMaterial, brake, signalLeft, flare };
    });
  }

  get bodies(): THREE.Mesh[] {
    return this.slots.map(({ body }) => body);
  }

  hide(): void {
    this.used = 0;
    for (const slot of this.slots) slot.root.visible = false;
  }

  showNext(matrix: THREE.Matrix4, look: number, isBraking: boolean, isBlinkingLeft: boolean, castsShadow: boolean): void {
    const slot = this.slots[this.used++];
    if (!slot) return;
    slot.root.visible = true;
    slot.root.matrix.copy(matrix);
    slot.root.matrixWorldNeedsUpdate = true;
    slot.paintMaterial.color.setHex(PAINTS[Math.floor(look * PAINTS.length) % PAINTS.length]!);
    slot.brake.visible = isBraking;
    slot.signalLeft.visible = isBlinkingLeft;
    slot.flare.visible = isBlinkingLeft;
    slot.body.castShadow = slot.paint.castShadow = castsShadow;
  }
}
