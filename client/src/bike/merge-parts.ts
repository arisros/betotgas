import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** By the parts they were made from, so ten riders on one kind of bike share them. */
const mergedShapes = new Map<string, THREE.BufferGeometry>();

/** The part's own shape in plain numbers, placed where the part stands in its group. */
function placed({ geometry, matrix }: THREE.Mesh): THREE.BufferGeometry {
  const copy = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const { count, itemSize } = attribute;
    const values = new Float32Array(count * itemSize);
    for (let index = 0; index < values.length; index++) {
      values[index] = attribute.getComponent(Math.floor(index / itemSize), index % itemSize);
    }
    copy.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  copy.setIndex(geometry.index ? [...geometry.index.array] : Array.from({ length: copy.getAttribute("position").count }, (_, index) => index));
  return copy.applyMatrix4(matrix);
}

function mergedShape(parts: THREE.Mesh[]): THREE.BufferGeometry {
  const key = parts.map(({ geometry }) => geometry.id).join();
  let shape = mergedShapes.get(key);
  if (!shape) mergedShapes.set(key, (shape = mergeGeometries(parts.map(placed))));
  return shape;
}

/**
 * Turns parts that share a group and a material into one mesh, because every mesh costs the phone a draw call.
 * Call it once nothing looks for a part by its name any more. Groups stay, so what moves still moves.
 */
export function mergeParts(root: THREE.Object3D): void {
  const groups: THREE.Object3D[] = [];
  root.traverse((node) => groups.push(node));
  for (const group of groups) {
    const alike = new Map<string, THREE.Mesh[]>();
    for (const child of group.children) {
      if (!(child instanceof THREE.Mesh) || child instanceof THREE.SkinnedMesh || child.children.length > 0 || !child.visible) continue;
      const key = [child.material.uuid, child.castShadow, child.renderOrder, ...Object.keys(child.geometry.attributes).sort()].join();
      alike.set(key, [...(alike.get(key) ?? []), child]);
    }
    for (const parts of alike.values()) {
      if (parts.length < 2) continue;
      for (const part of parts) part.updateMatrix();
      const whole = new THREE.Mesh(mergedShape(parts), parts[0]!.material);
      whole.castShadow = parts[0]!.castShadow;
      whole.receiveShadow = parts[0]!.receiveShadow;
      whole.renderOrder = parts[0]!.renderOrder;
      group.remove(...parts);
      group.add(whole);
    }
  }
}
