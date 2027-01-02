import * as THREE from "three";

const SIZE = 64;
const IN_FRONT_OF_LENS = 0.02;
/** How much wider the soft bloom is than the bright halo. */
const BLOOM_SPREAD = 2.8;

let sharedTexture: THREE.DataTexture | undefined;

function haloTexture(): THREE.DataTexture {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const fromMiddle = Math.hypot(x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2) / (SIZE / 2);
      const light = 255 * Math.max(1 - fromMiddle, 0) ** 2.6;
      pixels.set([light, light, light, 255], (y * SIZE + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(pixels, SIZE, SIZE);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The middle of each lens in a mesh, which may hold a left and a right one, at the front and at the back. */
export function lensPlaces(mesh: THREE.Mesh): THREE.Vector3[] {
  const position = mesh.geometry.getAttribute("position");
  const lenses = new Map<string, THREE.Box3>();
  const onBike = new THREE.Vector3();
  for (let vertex = 0; vertex < position.count; vertex++) {
    const onMesh = new THREE.Vector3().fromBufferAttribute(position, vertex);
    onBike.copy(onMesh).applyMatrix4(mesh.matrixWorld);
    const lens = `${onBike.x > 0}/${onBike.z > 0}`;
    lenses.set(lens, (lenses.get(lens) ?? new THREE.Box3()).expandByPoint(onMesh));
  }
  return [...lenses.values()].map((box) => {
    const middle = box.getCenter(new THREE.Vector3());
    const isAhead = onBike.copy(middle).applyMatrix4(mesh.matrixWorld).z > 0;
    middle.z = isAhead ? box.max.z + IN_FRONT_OF_LENS : box.min.z - IN_FRONT_OF_LENS;
    return middle;
  });
}

/** The glow around lamps that light up together. */
export class Halo {
  readonly material: THREE.SpriteMaterial;
  private readonly sprites: THREE.Sprite[] = [];
  private readonly facing = new THREE.Vector3();
  private readonly toCamera = new THREE.Vector3();

  /** A lamp with a reflector glows only for someone in front of it. */
  constructor(color: number, private readonly hasReflector: boolean) {
    sharedTexture ??= haloTexture();
    this.material = new THREE.SpriteMaterial({
      map: sharedTexture, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
  }

  /** The bike's matrices must be up to date, with the front of the bike along +Z. */
  addTo(mesh: THREE.Mesh): void {
    for (const place of lensPlaces(mesh)) {
      const sprite = new THREE.Sprite(this.material);
      sprite.position.copy(place);
      sprite.visible = false;
      const ahead = this.hasReflector ? 1 : 0;
      sprite.userData.glow = { points: [0, 0, 0, 0, 0, ahead], color: this.material.color.getHex(), width: BLOOM_SPREAD, height: BLOOM_SPREAD };
      mesh.add(sprite);
      this.sprites.push(sprite);
    }
  }

  /** `size` is in metres across. 0 hides it. */
  show(size: number, camera: THREE.Vector3): void {
    for (const sprite of this.sprites) {
      const seen = size * (size > 0 && this.hasReflector ? this.shareSeenFrom(camera, sprite) : 1);
      sprite.visible = seen > 0.01;
      if (sprite.visible) sprite.scale.setScalar(seen);
    }
  }

  private shareSeenFrom(camera: THREE.Vector3, sprite: THREE.Sprite): number {
    this.facing.setFromMatrixColumn(sprite.parent!.matrixWorld, 2);
    this.toCamera.setFromMatrixPosition(sprite.matrixWorld).subVectors(camera, this.toCamera).normalize();
    return THREE.MathUtils.smoothstep(this.facing.dot(this.toCamera), 0, 0.6);
  }
}
