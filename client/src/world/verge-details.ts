import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BARRIER_OFFSET, TARMAC_HALF_WIDTH, type Road } from "../sim/road/road";
import { AroundRider, CELL_LENGTH, cellRandom, verge, type PiecesOf } from "./around-rider";
import { detailMaterial, paintedWhite } from "./density";
import { lawnShareAt } from "./terrain";

/** Metres from the camera. The things are too small to be seen further off. */
const REACH = 38;

interface Kind {
  /** Tries for each metre of road, both sides together. */
  perMetre: number;
  nearest: number;
  farthest: number;
  size: readonly [number, number];
  /** Whether it grows in patches with bare ground between. */
  isPatchy: boolean;
  colors: readonly THREE.Color[];
}

const colors = (...hex: number[]) => hex.map((value) => new THREE.Color(value));

const PEBBLES: Kind = {
  perMetre: 7, nearest: TARMAC_HALF_WIDTH + 0.08, farthest: BARRIER_OFFSET + 0.5, size: [0.03, 0.11], isPatchy: false,
  colors: colors(0x8d8578, 0x6f685c, 0xa39b8a, 0x7b6a55),
};
const FLOWERS: Kind = {
  perMetre: 5, nearest: BARRIER_OFFSET + 0.15, farthest: 7.6, size: [0.7, 1.25], isPatchy: true,
  colors: colors(0xf4f1e4, 0xf2c838, 0xd985b4, 0xe8743b),
};

function piecesOf({ perMetre, nearest, farthest, size, isPatchy, colors: tints }: Kind, salt: number): PiecesOf {
  return (road, cell, clearance, seed) => {
    const random = cellRandom(cell, seed + salt);
    const spotAt = verge(road, clearance);
    const placement = new THREE.Object3D();
    return Array.from({ length: perMetre * CELL_LENGTH }, (_, index) => {
      const side = index % 2 ? 1 : -1;
      const s = (cell + random()) * CELL_LENGTH;
      const distance = nearest + (farthest - nearest) * random();
      const scale = size[0] + (size[1] - size[0]) * random() ** 2;
      const turn = random() * Math.PI * 2;
      const pick = random();
      const patch = Math.sin(s / 9 + side * 4) * Math.sin(s / 3.7 + 1);
      if (isPatchy && (patch < 0.15 || road.teaShareAt(s) > 0.5 || lawnShareAt(road, s, side * distance) > 0.25)) return [];
      const spot = spotAt(s, side * distance);
      if (!spot) return [];
      placement.position.copy(spot);
      placement.rotation.set(0, turn, 0);
      placement.scale.setScalar(scale);
      placement.updateMatrix();
      // A patch is mostly one colour.
      const tint = tints[isPatchy ? Math.floor(Math.abs(s / 31 + side + pick * 0.6)) % tints.length : Math.floor(pick * tints.length)]!;
      return [{ matrix: placement.matrix.clone(), color: tint, rank: Math.floor(index / 2), isExtra: true }];
    }).flat();
  };
}

function pebbleGeometry(): THREE.BufferGeometry {
  return paintedWhite(new THREE.IcosahedronGeometry(1, 0).scale(1, 0.55, 0.8));
}

/** A few heads on thin stalks, about half a metre high. */
function flowerGeometry(): THREE.BufferGeometry {
  const parts = Array.from({ length: 5 }, (_, index) => {
    const turn = index * 2.4;
    const reach = 0.05 + 0.04 * index;
    const height = 0.46 - 0.05 * (index % 3);
    const [x, z] = [Math.sin(turn) * reach, Math.cos(turn) * reach];
    const positions = [
      -0.008, 0, 0, 0.008, 0, 0, x, height, z,
      x - 0.04, height, z, x, height + 0.015, z + 0.04, x + 0.04, height, z,
      x - 0.04, height, z, x + 0.04, height, z, x, height + 0.015, z - 0.04,
    ];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(positions.map((_, at) => (at % 3 === 1 ? 1 : 0)), 3));
    // The stalk stays dark under any colour of the head.
    const stalk = [0.12, 0.2, 0.06];
    const head = [1, 1, 1];
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(
      positions.flatMap((_, at) => (at % 3 === 0 ? (at < 9 ? stalk : head) : [])), 3,
    ));
    return geometry;
  });
  return mergeGeometries(parts);
}

/** Loose stones on the shoulder and wild flowers past the rail, drawn only by the denser picture. */
export class VergeDetails {
  private readonly parts: readonly Part[];

  constructor(road: Road) {
    const material = detailMaterial();
    this.parts = [
      new Part(road, pebbleGeometry(), material, PEBBLES, 101, "verge-pebbles"),
      new Part(road, flowerGeometry(), material, FLOWERS, 211, "verge-flowers"),
    ];
    this.update(0, true);
  }

  get meshes(): THREE.InstancedMesh[] {
    return this.parts.map((part) => part.mesh);
  }

  update(s: number, isDense: boolean): void {
    for (const part of this.parts) part.update(s, isDense);
  }
}

class Part extends AroundRider {
  constructor(road: Road, geometry: THREE.BufferGeometry, material: THREE.Material, kind: Kind, salt: number, name: string) {
    super(road, geometry, material, piecesOf(kind, salt), REACH, kind.perMetre);
    this.mesh.name = name;
  }

  update(s: number, isDense: boolean): void {
    this.mesh.visible = isDense;
    this.fill(s, REACH, 1, isDense);
  }
}
