import * as THREE from "three";
import { makeHair } from "./face";

/** The skull is open above this height, where a helmet hides it. All in metres from the joint of the head. */
const EDGE = 0.044;
const TOP = 0.117;
const MIDDLE = -0.011;
const HALF_WIDTH = 0.0815;
const FRONT = 0.1015;
const BACK = 0.1;
/** The head of the model looks down a little. */
const TILT = THREE.MathUtils.degToRad(4);
const TURNS = 36;
const ROWS = 9;
/** Above 2, the sides stay steep and the top gets flatter than a ball. */
const FULLNESS = 2.35;
const FRINGE = { rise: 0.007, ahead: 0.004 };
const TUFTS = 0.0026;

function crownGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(1, 1, TURNS, ROWS);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let vertex = 0; vertex < position.count; vertex++) {
    const turn = uv.getX(vertex) * 2 * Math.PI;
    const climb = uv.getY(vertex) * (Math.PI / 2);
    const out = Math.cos(climb) ** (2 / FULLNESS);
    const ahead = Math.max(-Math.cos(turn), 0) ** 2;
    const tuft = TUFTS * Math.sin(turn * 11 + 5 * uv.getY(vertex)) * Math.sin(climb * 2);
    const x = (HALF_WIDTH + tuft) * out * Math.sin(turn);
    const reach = Math.cos(turn) < 0 ? FRONT + FRINGE.ahead * Math.sin(climb) : BACK;
    position.setXYZ(
      vertex, x, EDGE + (TOP - EDGE) * Math.sin(climb) ** (2 / FULLNESS) + FRINGE.rise * ahead * Math.sin(climb * 2) + tuft,
      MIDDLE + (reach + tuft) * out * Math.cos(turn),
    );
  }
  geometry.rotateX(-TILT);
  geometry.computeVertexNormals();
  closeSeam(geometry);
  return geometry;
}

/** The first and the last column lie on each other, so they share their normals. */
function closeSeam(geometry: THREE.BufferGeometry): void {
  const normal = geometry.getAttribute("normal");
  const [first, last] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let row = 0; row <= ROWS; row++) {
    const at = row * (TURNS + 1);
    first.fromBufferAttribute(normal, at).add(last.fromBufferAttribute(normal, at + TURNS)).normalize();
    for (const vertex of [at, at + TURNS]) normal.setXYZ(vertex, first.x, first.y, first.z);
  }
}

let shared: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } | undefined;

/** Short hair on top of a head that has its helmet off. `scale` is the size of the head. */
export function createCrown(scale: number): THREE.Mesh {
  if (!shared) {
    const material = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.29, 0.22, 0.185, THREE.SRGBColorSpace), roughness: 0.6 });
    makeHair(material);
    shared = { geometry: crownGeometry(), material };
  }
  const crown = new THREE.Mesh(shared.geometry, shared.material);
  crown.scale.setScalar(scale);
  crown.castShadow = true;
  return crown;
}
