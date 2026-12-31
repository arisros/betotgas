import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Our own livery. No real company has this name. */
const NAME = "SUGENG SLAMET";
/** Metres in the model's frame, where forward is +Z: width, height, place and the turn that faces the board outwards. */
const NAME_BOARDS = [
  { width: 5.2, height: 0.56, at: [1.222, 1.34, 0], turn: Math.PI / 2 },
  { width: 5.2, height: 0.56, at: [-1.222, 1.34, 0], turn: -Math.PI / 2 },
  { width: 2, height: 0.34, at: [0, 2.74, 5.5], turn: 0 },
  { width: 2, height: 0.34, at: [0, 2.78, -5.5], turn: Math.PI },
] as const;
const HEADLIGHTS = [[0.84, 1.06, 5.56], [-0.84, 1.06, 5.56]] as const;
const GLOW_SIZE = 1.3;

function canvasTexture(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function nameMesh(): THREE.Mesh {
  const map = canvasTexture(1024, 112, (context) => {
    context.font = "italic 800 104px 'Barlow Condensed', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#fff3cf";
    context.fillText(NAME, 512, 60, 1000);
  });
  const boards = NAME_BOARDS.map(({ width, height, at, turn }) =>
    new THREE.PlaneGeometry(width, height).rotateY(turn).translate(at[0], at[1], at[2]));
  return new THREE.Mesh(mergeGeometries(boards), new THREE.MeshLambertMaterial({ map, alphaTest: 0.4 }));
}

/** The flare of both headlights, big enough to show in a mirror. */
function glowMesh(): THREE.Mesh {
  const map = canvasTexture(64, 64, (context) => {
    const light = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    light.addColorStop(0, "rgba(255,255,255,1)");
    light.addColorStop(0.3, "rgba(255,244,200,0.8)");
    light.addColorStop(1, "rgba(255,220,140,0)");
    context.fillStyle = light;
    context.fillRect(0, 0, 64, 64);
  });
  const flares = HEADLIGHTS.map((at) => new THREE.PlaneGeometry(GLOW_SIZE, GLOW_SIZE).translate(at[0], at[1], at[2]));
  return new THREE.Mesh(mergeGeometries(flares), new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}

/** The one bus: its body, brake lights, name and the flashing headlights. */
export class BusView {
  readonly root = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly brake: THREE.Mesh;
  private readonly glow = glowMesh();

  constructor(body: THREE.BufferGeometry, brake: THREE.BufferGeometry, bodyMaterial: THREE.Material, brakeMaterial: THREE.Material) {
    this.body = new THREE.Mesh(body, bodyMaterial);
    this.brake = new THREE.Mesh(brake, brakeMaterial);
    this.root.add(this.body, this.brake, nameMesh(), this.glow);
    this.root.matrixAutoUpdate = false;
    this.root.visible = false;
  }

  hide(): void {
    this.root.visible = false;
  }

  show(matrix: THREE.Matrix4, isBraking: boolean, isFlashing: boolean, castsShadow: boolean): void {
    this.root.visible = true;
    this.root.matrix.copy(matrix);
    this.root.matrixWorldNeedsUpdate = true;
    this.brake.visible = isBraking;
    this.glow.visible = isFlashing;
    this.body.castShadow = castsShadow;
  }
}
