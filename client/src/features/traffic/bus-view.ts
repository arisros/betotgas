import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTexture, glowTexture } from "./canvas-texture";
import { glowAsBrake, glowAsHeadlights } from "./lamp-glow";

/** Our own livery. No real company has this name. */
const NAME = "SUGENG SLAMET";
/** Metres in the model's frame, where forward is +Z: width, height, place the turn that faces the board outwards, and the lean of one on a slanted face. */
const NAME_BOARDS = [
  { width: 5.2, height: 0.56, at: [1.24, 1.34, 0], turn: Math.PI / 2 },
  { width: 5.2, height: 0.56, at: [-1.24, 1.34, 0], turn: -Math.PI / 2 },
  { width: 1.7, height: 0.28, at: [0, 2.86, 5.24], turn: 0, tilt: -0.4 },
  { width: 1.7, height: 0.28, at: [0, 2.82, -5.5], turn: Math.PI },
] as const;
const HEADLIGHTS = [[0.8, 0.85, 5.56], [-0.8, 0.85, 5.56]] as const;
const GLOW_SIZE = 1.3;

function nameMesh(): THREE.Mesh {
  const map = canvasTexture(1024, 112, (context) => {
    context.font = "italic 800 104px 'Barlow Condensed', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#fff3cf";
    context.fillText(NAME, 512, 60, 1000);
  });
  const boards = NAME_BOARDS.map((board) => {
    const { width, height, at, turn } = board;
    return new THREE.PlaneGeometry(width, height).rotateX("tilt" in board ? board.tilt : 0).rotateY(turn).translate(at[0], at[1], at[2]);
  });
  return new THREE.Mesh(mergeGeometries(boards), new THREE.MeshLambertMaterial({ map, alphaTest: 0.4 }));
}

/** The flare of both headlights, big enough to show in a mirror. */
function glowMesh(): THREE.Mesh {
  const flares = HEADLIGHTS.map((at) => new THREE.PlaneGeometry(GLOW_SIZE, GLOW_SIZE).translate(at[0], at[1], at[2]));
  return new THREE.Mesh(mergeGeometries(flares), new THREE.MeshBasicMaterial({
    map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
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
    glowAsBrake(this.brake);
    glowAsHeadlights(this.glow, HEADLIGHTS);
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
