import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { chances } from "../content/surfaces";
import { noise } from "./terrain";

export interface Boulder {
  x: number;
  /** Where the water or the ground meets it. */
  y: number;
  z: number;
  size: number;
}

const SHAPES = 3;
/** Metres from the middle to the side at which a boulder gets a finer shape. */
const SMALL = 0.42;
const LARGE = 0.9;
const GREYS = [0xa39c8c, 0x85817a, 0xb3aa98, 0x77746c].map((hex) => new THREE.Color(hex));

/** A lump worn round by water, with a few flat faces left. */
function boulderShape(detail: number, seed: number): THREE.BufferGeometry {
  const bare = new THREE.IcosahedronGeometry(1, detail);
  bare.deleteAttribute("uv");
  bare.deleteAttribute("normal");
  const geometry = mergeVertices(bare);
  const chance = chances(seed);
  const cuts = Array.from({ length: 8 }, () => ({
    way: new THREE.Vector3(chance() - 0.5, chance() - 0.5, chance() - 0.5).normalize(), depth: 0.55 + 0.25 * chance(),
  }));
  const position = geometry.getAttribute("position");
  const point = new THREE.Vector3();
  for (let index = 0; index < position.count; index++) {
    point.fromBufferAttribute(position, index);
    const lump = 0.86 + 0.34 * noise(point.x * 1.3 + seed * 7 + 20, point.y * 1.3 + point.z * 1.1 + 20);
    point.multiplyScalar(lump);
    for (const { way, depth } of cuts) point.addScaledVector(way, -0.75 * Math.max(point.dot(way) - depth, 0));
    position.setXYZ(index, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Wet and dark at the foot, speckled, with moss on the tops that stay dry. */
function boulderMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vOnRock;\nvarying float vAboveFoot;\nvarying float vUpward;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 turned = mat3(instanceMatrix) * position;
        vOnRock = turned;
        vAboveFoot = turned.y;
        vUpward = normalize(mat3(instanceMatrix) * normal).y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        varying vec3 vOnRock;
        varying float vAboveFoot;
        varying float vUpward;
        float rockHash(vec3 cell) { return fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float rockNoise(vec3 at) {
          vec3 cell = floor(at);
          vec3 past = fract(at);
          past = past * past * (3.0 - 2.0 * past);
          vec2 step = vec2(0.0, 1.0);
          return mix(
            mix(mix(rockHash(cell), rockHash(cell + step.yxx), past.x), mix(rockHash(cell + step.xyx), rockHash(cell + step.yyx), past.x), past.y),
            mix(mix(rockHash(cell + step.xxy), rockHash(cell + step.yxy), past.x), mix(rockHash(cell + step.xyy), rockHash(cell + step.yyy), past.x), past.y),
            past.z);
        }`)
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        float rough = rockNoise(vOnRock * 5.0);
        float grain = rockNoise(vOnRock * 23.0);
        diffuseColor.rgb *= 0.55 + 0.45 * rough + 0.3 * grain;
        float moss = smoothstep(0.45, 0.9, vUpward) * smoothstep(0.45, 0.7, rough) * smoothstep(0.25, 0.5, vAboveFoot);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.075, 0.022), moss * 0.7);
        diffuseColor.rgb *= mix(0.3, 1.0, smoothstep(0.14, 0.3, vAboveFoot + 0.08 * rough));`);
  };
  return material;
}

/** Boulders in a few shapes, half sunk where they lie. */
export function createBoulders(boulders: readonly Boulder[], random: () => number): THREE.Group {
  const group = new THREE.Group();
  const material = boulderMaterial();
  const placement = new THREE.Object3D();
  const detailOf = (size: number) => (size > LARGE ? 2 : size > SMALL ? 1 : 0);
  for (const detail of [0, 1, 2]) {
    const ofSize = boulders.filter(({ size }) => detailOf(size) === detail);
    for (let shape = 0; shape < SHAPES; shape++) {
      const mine = ofSize.filter((_, index) => index % SHAPES === shape);
      if (mine.length === 0) continue;
      const rocks = new THREE.InstancedMesh(boulderShape(detail, shape + 1), material, mine.length);
      mine.forEach(({ x, y, z, size }, index) => {
        placement.position.set(x, y - size * 0.1, z);
        placement.rotation.set((random() - 0.5) * 0.5, random() * Math.PI * 2, (random() - 0.5) * 0.5);
        placement.scale.set(size, size * (0.55 + random() * 0.25), size * (0.75 + random() * 0.45));
        placement.updateMatrix();
        rocks.setMatrixAt(index, placement.matrix);
        rocks.setColorAt(index, GREYS[Math.floor(random() * GREYS.length)]!);
      });
      group.add(rocks);
    }
  }
  return group;
}
