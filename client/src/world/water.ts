import * as THREE from "three";
import { TessellateModifier } from "three/addons/modifiers/TessellateModifier.js";
import type { Road } from "../sim/road/road";
import { createDamCrest } from "./dam-crest";
import { reflected, reflectOnWater } from "./reflections";
import { noise } from "./terrain";
import { waterLand } from "./water-land";

const DAM_SPACING = 5;
/** The fog is worked out at corners, so the water needs corners near the road. */
const WATER_EDGE = 30;
/** A lake shows through haze that swallows the bank around it, so it takes only part of the fog. */
const WATER_FOG_SHARE = 0.4;
/** Times the end of the fog. The water starts to fade at the first and is gone at the second. */
const WATER_FADE = [1, 1.45] as const;
/** The same two as shares of the draw distance at most, so a clear day cannot show where the water is cut off. */
const WATER_FADE_LIMIT = [0.7, 0.95] as const;
const STONE = new THREE.Color(0xaaa596);
const MOSS = new THREE.Color(0x747458);
/** Light and dark courses down the face, so it reads as laid stone and not as a bank of earth. */
const COURSES = [1.15, 0.7, 1.1, 0.7, 1];

/** Flat water inside the shore, and the stone face of the dam that holds it. */
export function createWater(road: Road): THREE.Group {
  const group = new THREE.Group();
  const land = waterLand(road);
  const water = road.route.water;
  if (!land || !water) return group;

  const shape = new THREE.Shape(water.shore.map(([x, z]) => new THREE.Vector2(x, -z)));
  const flat = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, land.level, 0);
  const surface = new TessellateModifier(WATER_EDGE, 12).modify(flat);
  const lake = new THREE.Mesh(surface, waterMaterial());
  lake.userData.isWater = true;
  group.add(lake);
  if (water.dam) group.add(reflected(createDam(road, water.dam)), createDamCrest(road, water.dam));
  return group;
}

function waterMaterial(): THREE.Material {
  const material = new THREE.MeshPhongMaterial({ color: 0x586a6c, specular: 0x55605e, shininess: 90 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <fog_vertex>",
      `#include <fog_vertex>
#ifdef USE_FOG
  float drawFar = projectionMatrix[3][2] / (projectionMatrix[2][2] + 1.0);
  vFog.a *= mix(${WATER_FOG_SHARE}, 1.0, smoothstep(${WATER_FADE.map((times, edge) => `min(${times.toFixed(2)} * fogFar, ${WATER_FADE_LIMIT[edge]!.toFixed(2)} * drawFar)`).join(", ")}, fogLength));
#endif`,
    );
    reflectOnWater(shader);
  };
  return material;
}

function createDam(road: Road, { start, end, side }: NonNullable<NonNullable<Road["route"]["water"]>["dam"]>): THREE.Mesh {
  const land = waterLand(road)!;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();
  const steps = Math.ceil((end - start) / DAM_SPACING);
  const rows = COURSES.length;
  for (let step = 0; step <= steps; step++) {
    const s = Math.min(start + step * DAM_SPACING, end);
    for (let row = 0; row < rows; row++) {
      const { d, y } = land.damFace(s, row / (rows - 1));
      const world = road.toWorld(s, side * d);
      positions.push(world.x, world.y + y, world.z);
      color.copy(STONE).lerp(MOSS, noise(s / 11, row * 1.7)).multiplyScalar(COURSES[row]! * (0.85 + 0.3 * noise(s / 3, row * 3.1 + 5)));
      colors.push(color.r, color.g, color.b);
      if (step < steps && row + 1 < rows) {
        const corner = step * rows + row;
        indices.push(corner, corner + 1, corner + rows, corner + 1, corner + rows + 1, corner + rows);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}
