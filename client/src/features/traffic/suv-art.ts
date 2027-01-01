import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTexture, glowTexture } from "./canvas-texture";
import { glowAsHeadlights } from "./lamp-glow";

/** Our own name. No real vehicle or maker has it. */
const NAME = "PANAS JOBO JERO";
/** Metres in the model's frame, where forward is +Z: width, height, place and the turn that faces the board outwards. */
const NAME_BOARDS = [
  { width: 3, height: 0.3, at: [0.962, 1.01, -0.05], turn: Math.PI / 2 },
  { width: 3, height: 0.3, at: [-0.962, 1.01, -0.05], turn: -Math.PI / 2 },
  { width: 1.46, height: 0.25, at: [0, 0.98, -2.412], turn: Math.PI },
] as const;
const HEADLIGHTS = [[0.72, 0.98, 2.46], [-0.72, 0.98, 2.46]] as const;
const GLOW_SIZE = 1.1;

function nameBoards(): THREE.BufferGeometry {
  return mergeGeometries(NAME_BOARDS.map(({ width, height, at, turn }) =>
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
  readonly glows: THREE.InstancedMesh;

  constructor(count: number) {
    this.names = new THREE.InstancedMesh(nameBoards(), nameMaterial(), count);
    const flares = HEADLIGHTS.map((at) => new THREE.PlaneGeometry(GLOW_SIZE, GLOW_SIZE).translate(at[0], at[1], at[2]));
    this.glows = new THREE.InstancedMesh(mergeGeometries(flares), new THREE.MeshBasicMaterial({
      map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }), count);
    glowAsHeadlights(this.glows, HEADLIGHTS);
    this.names.frustumCulled = this.glows.frustumCulled = false;
    this.clear();
  }

  clear(): void {
    this.names.count = this.glows.count = 0;
  }

  add(matrix: THREE.Matrix4, isFlashing: boolean): void {
    this.names.setMatrixAt(this.names.count++, matrix);
    if (isFlashing) this.glows.setMatrixAt(this.glows.count++, matrix);
  }

  finish(): void {
    for (const mesh of [this.names, this.glows]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
