import * as THREE from "three";
import { createCrops, createVergeTuft, moveWind } from "./foliage";
import { waterMaterial } from "./stream-surface";

export interface Planted {
  matrix: THREE.Matrix4;
  color: THREE.Color;
}

/** Rice from just planted to nearly ripe. The plant itself is pale. */
export const RICE_GREENS = [0x93a84c, 0x7d9a45, 0xa8b058, 0x6f8e42].map((hex) => new THREE.Color(hex));
/** The earth walls between paddies, grown over with grass. */
export const BUND_GREEN = new THREE.Color(0x5d7431);
export const PADDY_SOIL = new THREE.Color(0x5b4a33);

/** Muddy water that lies still and shows the sky between the plants. */
export const paddyWater = () => waterMaterial({ color: 0x3a3424, tile: 2.6, ripples: 0.035, speed: 0.12 }, "still");

/** Metres along each side of the squares that are skipped when they are out of view. */
const SQUARE = 30;

function planted({ geometry, material }: { geometry: THREE.BufferGeometry; material: THREE.Material }, plants: readonly Planted[]) {
  const squares = new Map<string, Planted[]>();
  for (const plant of plants) {
    const { elements } = plant.matrix;
    const square = `${Math.floor(elements[12]! / SQUARE)},${Math.floor(elements[14]! / SQUARE)}`;
    const inSquare = squares.get(square);
    if (inSquare) inSquare.push(plant);
    else squares.set(square, [plant]);
  }
  const group = new THREE.Group();
  for (const inSquare of squares.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, inSquare.length);
    inSquare.forEach(({ matrix, color }, index) => {
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, color);
    });
    mesh.onBeforeRender = moveWind;
    group.add(mesh);
  }
  return group;
}

export const plantRice = (tufts: readonly Planted[]) => planted(createCrops().rice, tufts);
export const plantMaize = (stalks: readonly Planted[]) => planted(createCrops().maize, stalks);

/** Short grass that hangs over the edge of each bund, so it has no straight line. */
export function bundGrass(places: readonly THREE.Vector3[], random: () => number): THREE.Group {
  const placement = new THREE.Object3D();
  return planted(createVergeTuft(), places.map((place) => {
    const height = 0.14 + 0.2 * random() ** 2;
    placement.position.copy(place);
    placement.rotation.y = random() * Math.PI * 2;
    placement.scale.set(height * 1.5, height, height * 1.5);
    placement.updateMatrix();
    return { matrix: placement.matrix.clone(), color: new THREE.Color().setHSL(0.2 + random() * 0.05, 0.3, 0.5 + random() * 0.25) };
  }));
}
