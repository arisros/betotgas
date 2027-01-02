import * as THREE from "three";
import { shopLots, isOnShopLot } from "../sim/road/roadside";
import type { Road } from "../sim/road/road";
import { chances } from "../content/noise";
import { clearOfFork } from "./fork-view";
import { isAtJunction, isKeptClear, junctionsOf, townOf } from "./town-stretch";
import type { Terrain } from "./terrain";

export type Species = "pohon_rimbun" | "pohon_kecil" | "glodokan" | "palem_raja" | "trembesi" | "pinus";

/** One tree of the town: where it stands, how tall it is, and the metre of the road it is seen from. */
export interface TreeAt {
  species: Species;
  s: number;
  x: number;
  y: number;
  z: number;
  height: number;
  turn: number;
}

/** The small tree has the leaves of the big one, so their picture is downloaded once. */
const LEAVES_OF: Partial<Record<Species, Species>> = { pohon_kecil: "pohon_rimbun" };
/** Trees are drawn from this far behind the bike to this far ahead of it. */
const BEHIND = 80;
const AHEAD = 450;
const CELL = 16;

export function treeAt(road: Road, terrain: Terrain, species: Species, s: number, d: number, height: number, turn: number): TreeAt {
  const { x, z } = road.toWorld(s, d);
  return { species, s, x, y: terrain.groundAt(x, z), z, height, turn };
}

/** The trees along the pavements where the shops are. Before them `sights.ts` has trees of its own. */
export function streetTrees(road: Road, terrain: Terrain): TreeAt[] {
  const town = townOf(road);
  if (!town) return [];
  const next = chances(83);
  const trees: TreeAt[] = [];
  const lots = shopLots(road.route);
  const fork = clearOfFork(road);
  const end = Math.min(town.end, road.end);
  const first = town.dense ?? town.start;
  const square = town.square ?? [];
  const squareStart = square[0]?.start ?? end;
  const signals = junctionsOf(road).filter((junction) => junction.signals);
  const isTaken = (s: number, d: number, side: number) => {
    const { x, z } = road.toWorld(s, d);
    return (
      terrain.distanceToRoad(x, z) < 5.4 || fork.isOnOtherRoad(x, z, 2) || isOnShopLot(lots, s, side, Math.abs(d), 2) ||
      isAtJunction(road, s, side, 4) || signals.some((junction) => Math.abs(junction.s - s) < 10) ||
      road.route.stops.some((stop) => stop.side === side && Math.abs(stop.s - s) < 10) ||
      Object.values(road.plazas).some((plaza) => plaza.side === side && s > plaza.start - 8 && s < plaza.end + 8) ||
      (road.route.buildings ?? []).some((named) => Math.sign(named.d) === side && Math.abs(named.s - s) < named.radius + 4)
    );
  };
  const plant = (species: Species, s: number, d: number, height: number) => {
    const size = 0.88 + next() * 0.24;
    const turn = next() * Math.PI * 2;
    if (!isTaken(s, d, Math.sign(d))) trees.push(treeAt(road, terrain, species, s, d, height * size, turn));
  };
  for (const side of [-1, 1]) {
    for (let s = first + (side > 0 ? 8 : 20); s < end; s += 18 + next() * 12) {
      // The square has trees of its own, and the ferris wheel stays in view.
      if (side < 0 && s > squareStart - 20) continue;
      if (isKeptClear(road, s, side)) continue;
      const roll = next();
      // Royal palms line the way to the square.
      if (s > squareStart - 220 && s < squareStart) plant("palem_raja", s, side * 5.6, 10);
      else if (roll < 0.45) plant("glodokan", s, side * 5.6, 6.5);
      else if (roll < 0.75) plant("pohon_kecil", s, side * 5.8, 4.8);
      else plant("pohon_rimbun", s, side * 6.4, 5.8);
    }
  }
  // Palms before the city hall, with its front left open.
  for (const s of [5772, 5786, 5844, 5858]) plant("palem_raja", s, -9.5, 11);
  return trees;
}

/** The trunk and crown of one kind of tree, drawn as many times as there are trees near the bike. */
interface Part {
  species: Species;
  mesh: THREE.InstancedMesh;
  /** How the model places its own shape, as its numbers are packed small. */
  own: THREE.Matrix4;
}

function leafMaterial(map: THREE.Texture | null): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  // Both faces of a leaf are lit the same, or half the crown turns black.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"),
    );
  };
  return material;
}

/** Gives the crown normals that point out of its middle, so it is lit as one round shape and not card by card. */
function roundNormals(geometry: THREE.BufferGeometry, own: THREE.Matrix4): void {
  const position = geometry.getAttribute("position");
  const normals = new Float32Array(position.count * 3);
  const at = new THREE.Vector3();
  for (let corner = 0; corner < position.count; corner++) {
    at.fromBufferAttribute(position, corner).applyMatrix4(own);
    at.y -= 0.6;
    at.normalize().toArray(normals, corner * 3);
  }
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
}

interface Shape {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  own: THREE.Matrix4;
}

function shapesOf(model: THREE.Object3D, leaves: THREE.Texture | null): Shape[] {
  const shapes: Shape[] = [];
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const geometry = node.geometry as THREE.BufferGeometry;
    const own = node.matrixWorld.clone();
    const isLeaf = geometry.hasAttribute("uv");
    if (isLeaf) roundNormals(geometry, own);
    else geometry.computeVertexNormals();
    const map = (node.material as THREE.MeshStandardMaterial).map ?? leaves;
    shapes.push({ geometry, own, material: isLeaf ? leafMaterial(map) : new THREE.MeshLambertMaterial({ vertexColors: true }) });
  });
  return shapes;
}

const leavesOf = (model: THREE.Object3D | undefined): THREE.Texture | null => {
  let found: THREE.Texture | null = null;
  model?.traverse((node) => {
    if (node instanceof THREE.Mesh) found ??= (node.material as THREE.MeshStandardMaterial).map ?? null;
  });
  return found;
};

/** The trees of the town, one draw call for each kind of trunk and crown. */
export class TownTrees {
  readonly root = new THREE.Group();
  private readonly trees: readonly TreeAt[];
  private readonly parts: Part[] = [];
  private cell = Number.NaN;

  constructor(models: ReadonlyMap<string, THREE.Object3D>, trees: readonly TreeAt[]) {
    this.root.name = "town-trees";
    this.trees = [...trees].sort((a, b) => a.s - b.s);
    for (const species of new Set(this.trees.map((tree) => tree.species))) {
      const model = models.get(species);
      if (!model) continue;
      const most = this.most(species);
      for (const { geometry, material, own } of shapesOf(model, leavesOf(models.get(LEAVES_OF[species] ?? species)))) {
        const mesh = new THREE.InstancedMesh(geometry, material, most);
        mesh.name = species;
        mesh.count = 0;
        this.parts.push({ species, mesh, own });
        this.root.add(mesh);
      }
    }
  }

  /** How many of one kind can be in view at once. */
  private most(species: Species): number {
    const at = this.trees.filter((tree) => tree.species === species).map((tree) => tree.s);
    let most = 1;
    for (let first = 0, last = 0; last < at.length; last++) {
      while (at[last]! - at[first]! > BEHIND + AHEAD + CELL) first++;
      most = Math.max(most, last - first + 1);
    }
    return most;
  }

  update(s: number): void {
    const cell = Math.floor(s / CELL);
    if (cell === this.cell) return;
    this.cell = cell;
    const from = cell * CELL - BEHIND;
    const to = (cell + 1) * CELL + AHEAD;
    const place = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    for (const { species, mesh, own } of this.parts) {
      let count = 0;
      for (const tree of this.trees) {
        if (tree.species !== species || tree.s < from || tree.s > to) continue;
        turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, tree.turn);
        place.compose(at.set(tree.x, tree.y, tree.z), turn, size.setScalar(tree.height)).multiply(own);
        mesh.setMatrixAt(count++, place);
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    }
  }
}
