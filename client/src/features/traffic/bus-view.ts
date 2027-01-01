import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTexture, glowTexture } from "./canvas-texture";
import { glowAsBrake, glowAsHeadlights } from "./lamp-glow";

/** Our own livery. No real company has this name. */
const NAME = "SUGENG SLAMET";
/** Metres in the model's frame, where forward is +Z: width, height, place the turn that faces the board outwards, and the lean of one on a slanted face. */
const NAME_BOARDS = [
  { width: 5.2, height: 0.56, at: [1.17, 1.32, 0], turn: Math.PI / 2 },
  { width: 5.2, height: 0.56, at: [-1.17, 1.32, 0], turn: -Math.PI / 2 },
  { width: 1.9, height: 0.28, at: [0, 2.9, 4.66], turn: 0, tilt: -0.5 },
  // On the rear window.
  { width: 2.8, height: 0.38, at: [0, 2.68, -5.49], turn: Math.PI, tilt: -0.12 },
] as const;
const HEADLIGHTS = [[0.9, 0.7, 5.24], [-0.9, 0.7, 5.24]] as const;
/** The red lamps painted on the tail: metres from the middle, above the road, and towards the front. */
const TAIL_LAMP = { out: 1.07, height: 1.14, back: -5.54, width: 0.18, tall: 0.65 };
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

/** Lit over the painted tail lamps while the bus brakes. */
function brakeLamps(): THREE.BufferGeometry {
  const { out, height, back, width, tall } = TAIL_LAMP;
  return mergeGeometries([out, -out].map((x) => new THREE.PlaneGeometry(width, tall).rotateY(Math.PI).translate(x, height, back)));
}

/** The textured body from its model file, in the light the rest of the traffic gets. */
function bodyOf(model: THREE.Object3D): THREE.Mesh {
  let body: THREE.Mesh | undefined;
  model.traverse((node) => {
    if (node instanceof THREE.Mesh) body = node;
  });
  if (!body) throw new Error("The bus model has no body");
  return new THREE.Mesh(body.geometry, new THREE.MeshLambertMaterial({ map: (body.material as THREE.MeshStandardMaterial).map }));
}

/** The one bus: its body, brake lights, name and the flashing headlights. */
export class BusView {
  readonly root = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly brake: THREE.Mesh;
  private readonly glow = glowMesh();

  constructor(model: THREE.Object3D, brakeMaterial: THREE.Material) {
    this.body = bodyOf(model);
    this.brake = new THREE.Mesh(brakeLamps(), brakeMaterial);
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
