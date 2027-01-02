import * as THREE from "three";

/** One material for the small instanced things, so they share a shader. */
export function detailMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
}

/** The instances after the first `sparseCount` are only for the denser picture. */
export function markExtras(mesh: THREE.InstancedMesh, sparseCount: number): void {
  mesh.userData.counts = { sparse: sparseCount, dense: mesh.count };
}

/** Draws fewer instances of what is already on the graphics card, so nothing new is made. */
export function setDensity(root: THREE.Object3D, isDense: boolean): void {
  root.traverse((object) => {
    const { counts } = object.userData as { counts?: { sparse: number; dense: number } };
    if (counts) (object as THREE.InstancedMesh).count = isDense ? counts.dense : counts.sparse;
  });
}
