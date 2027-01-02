import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTexture, glowTexture } from "./canvas-texture";
import { glowAsHeadlights } from "./lamp-glow";

/** Our own name. No real vehicle or maker has it. */
const NAME = "PANAS JOBO JERO";
/** Metres in the model's frame, where forward is +Z: width, height, place and the turn that faces the board outwards. */
const NAME_BOARDS = [
  { width: 3, height: 0.3, at: [0.985, 0.8, -0.05], turn: Math.PI / 2 },
  { width: 3, height: 0.3, at: [-0.985, 0.8, -0.05], turn: -Math.PI / 2 },
  { width: 1.46, height: 0.25, at: [0, 0.98, -2.375], turn: Math.PI },
] as const;
const HEADLIGHTS = [[0.7, 0.92, 2.05], [-0.7, 0.92, 2.05]] as const;
const GLOW_SIZE = 1.1;

function nameBoards(boards: readonly (typeof NAME_BOARDS)[number][]): THREE.BufferGeometry {
  return mergeGeometries(boards.map(({ width, height, at, turn }) =>
    new THREE.PlaneGeometry(width, height).rotateY(turn).translate(at[0], at[1], at[2])));
}

function nameMaterial(): THREE.Material {
  const map = canvasTexture(1024, 112, (context) => {
    context.font = "italic 800 100px 'Barlow Condensed', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineWidth = 10;
    context.lineJoin = "round";
    context.strokeStyle = "#101010";
    context.strokeText(NAME, 512, 58, 996);
    context.fillStyle = "#ffffff";
    context.fillText(NAME, 512, 58, 996);
  });
  return new THREE.MeshLambertMaterial({ map, alphaTest: 0.4 });
}

/** What the SUVs carry besides their bodies: the name, and the headlight flare while they flash. */
export class SuvArt {
  readonly names: THREE.InstancedMesh;
  /** Only the name on the tail. */
  readonly tailNames: THREE.InstancedMesh;
  readonly glows: THREE.InstancedMesh;

  constructor(count: number) {
    const material = nameMaterial();
    this.names = new THREE.InstancedMesh(nameBoards(NAME_BOARDS), material, count);
    this.tailNames = new THREE.InstancedMesh(nameBoards(NAME_BOARDS.slice(-1)), material, count);
    const flares = HEADLIGHTS.map((at) => new THREE.PlaneGeometry(GLOW_SIZE, GLOW_SIZE).translate(at[0], at[1], at[2]));
    this.glows = new THREE.InstancedMesh(mergeGeometries(flares), new THREE.MeshBasicMaterial({
      map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }), count);
    glowAsHeadlights(this.glows, HEADLIGHTS);
    this.names.frustumCulled = this.tailNames.frustumCulled = this.glows.frustumCulled = false;
    this.clear();
  }

  clear(): void {
    this.names.count = this.tailNames.count = this.glows.count = 0;
  }

  add(matrix: THREE.Matrix4, isFlashing: boolean, hasSideNames: boolean): void {
    const names = hasSideNames ? this.names : this.tailNames;
    names.setMatrixAt(names.count++, matrix);
    if (isFlashing) this.glows.setMatrixAt(this.glows.count++, matrix);
  }

  finish(): void {
    for (const mesh of [this.names, this.tailNames, this.glows]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
