import * as THREE from "three";

const drawn = new THREE.Vector3();
const wanted = new THREE.Vector3();
const swing = new THREE.Quaternion();

/** Swings an upper arm around the elbow until its open end is behind the eye, where the hidden torso cannot be missed. */
export function swingBehindEye(arm: THREE.Object3D, elbow: THREE.Vector3, eyeZ: number): void {
  if (arm.position.z >= eyeZ) return;
  drawn.subVectors(arm.position, elbow);
  const length = drawn.length();
  const back = Math.min(eyeZ - elbow.z, length);
  const across = Math.sqrt(length ** 2 - back ** 2) / Math.hypot(drawn.x, drawn.y);
  wanted.set(drawn.x * across, drawn.y * across, back);
  arm.position.addVectors(elbow, wanted);
  arm.quaternion.premultiply(swing.setFromUnitVectors(drawn.normalize(), wanted.normalize()));
}
