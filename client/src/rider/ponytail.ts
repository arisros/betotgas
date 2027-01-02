import * as THREE from "three";
import type { Posture } from "./poise";

/** From one bend to the next, as the tail is drawn. */
const BENDS = [new THREE.Vector3(0, -0.045, 0.07), new THREE.Vector3(0, -0.11, 0.008)] as const;
const BEND_WIDTH = 0.045;
/** Share of the turn of the head that the hair takes over at the tie. */
const TURNS_WITH_HEAD = 0.5;
/** Radians from how the tail is drawn that the wind lifts each part at full speed. The end flies highest. */
const LIFTED = [0.5, 1.05, 1.35] as const;
const FLUTTER = [0.02, 0.08, 0.16] as const;
/** The drawn tail already hangs clear of a back that leans this far. */
const DRAWN_LEAN = 0.1;
const LAG = 0.9;

const TILT = new THREE.Quaternion();

/** Long hair that hangs down the back at a standstill and flies behind the helmet at speed. */
export class Ponytail {
  readonly root = new THREE.Group();
  readonly meshes: THREE.SkinnedMesh[];
  private readonly bones = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()] as const;
  private readonly skeleton: THREE.Skeleton;
  private readonly wanted = new THREE.Quaternion();
  private readonly parent = new THREE.Quaternion();
  private readonly angles = new THREE.Euler();

  constructor(layers: readonly { geometry: THREE.BufferGeometry; material: THREE.Material }[], tie: THREE.Vector3) {
    this.root.position.copy(tie);
    const [top, middle, end] = this.bones;
    middle.position.copy(BENDS[0]);
    end.position.copy(BENDS[1]);
    top.add(middle);
    middle.add(end);
    const second = BENDS[0].clone().add(BENDS[1]);
    this.skeleton = new THREE.Skeleton([...this.bones], [new THREE.Vector3(), BENDS[0], second].map((place) => new THREE.Matrix4().makeTranslation(place.clone().negate())));
    this.root.add(top);
    this.meshes = layers.map(({ geometry, material }) => {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.bind(this.skeleton, new THREE.Matrix4());
      this.root.add(mesh);
      return mesh;
    });
  }

  /** Hangs the hair in the frame of the bike, whatever the head does, and keeps it off the back. */
  hang(head: THREE.Quaternion, chest: THREE.Quaternion, { wind = 0, gust = 0 }: Pick<Posture, "wind" | "gust">): void {
    const lean = -this.angles.setFromQuaternion(chest, "YXZ").x;
    const onBack = Math.max(lean - DRAWN_LEAN, 0);
    this.parent.copy(head).invert();
    this.bones.forEach((bone, index) => {
      const flutter = FLUTTER[index]! * wind;
      const lifted = Math.max(LIFTED[index]! * wind, onBack) + flutter * Math.sin(gust - index * LAG);
      this.angles.set(-lifted, 0, flutter * Math.sin(gust * 0.73 - index * LAG));
      this.wanted.identity().slerp(head, TURNS_WITH_HEAD * (1 - index / 2)).multiply(TILT.setFromEuler(this.angles));
      bone.quaternion.copy(this.parent).multiply(this.wanted);
      this.parent.copy(this.wanted).invert();
    });
  }

  dispose(): void {
    this.skeleton.dispose();
  }
}

/** Lets the hair bend softly from one part to the next. */
export function skinTail(part: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = part.getAttribute("position");
  const bones = new Uint8Array(position.count * 4);
  const weights = new Float32Array(position.count * 4);
  const first = BENDS[0].length();
  const second = first + BENDS[1].length();
  const point = new THREE.Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    const away = point.fromBufferAttribute(position, vertex).length();
    const pastFirst = THREE.MathUtils.smoothstep(away, first - BEND_WIDTH, first + BEND_WIDTH);
    const pastSecond = THREE.MathUtils.smoothstep(away, second - BEND_WIDTH, second + BEND_WIDTH);
    bones.set([0, 1, 2], vertex * 4);
    weights.set([1 - pastFirst, pastFirst * (1 - pastSecond), pastFirst * pastSecond], vertex * 4);
  }
  part.setAttribute("skinIndex", new THREE.Uint8BufferAttribute(bones, 4));
  part.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  return part;
}
