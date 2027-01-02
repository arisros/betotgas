import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { drawSideView, type Picture } from "./impostors";
import { ALPHA_CUT, alphaTexture, leafTexture, photoTexture, STEM_SHARE, type LeafKind } from "./leaf-textures";
import clumpsUrl from "./grass-clumps.webp?url";

export type PlantKind = "grass" | "fern" | "taro" | "bush" | "tree" | "treeFern" | "banana" | "palm" | "bamboo" | "pine";

export interface Plant {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** The same outline with fewer triangles. Plants without one are cheap enough at any distance. */
  far?: { geometry: THREE.BufferGeometry; from: number };
  /** Two crossed cards with a picture of the plant, for a tree too far off to show its leaves. */
  impostor?: { geometry: THREE.BufferGeometry; material: THREE.Material; from: number };
  /** Metres from the camera at which a low plant has shrunk to nothing. */
  goneAt?: number;
  /** Draws a tall plant into the shadow map. */
  shade?: THREE.Material;
}

/** Cuts the leaves out of the shadow and leaves the trunk whole. */
function shadeMaterial(): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float thin;\nvarying float vThin;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvThin = thin;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vThin;")
      .replace("#include <map_fragment>", "#include <map_fragment>\nif (vThin < 0.5) diffuseColor.a = 1.0;");
  };
  return material;
}

/** How finely a leaf is cut: pieces across and along. */
type Cut = readonly [across: number, along: number];
const FAR_CUT: Cut = [1, 2];
const NEVER = 1e6;

function lightFromAbove(geometry: THREE.BufferGeometry, centerY: number): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  const normals = new Float32Array(position.count * 3);
  const normal = new THREE.Vector3();
  for (let index = 0; index < position.count; index++) {
    normal.fromBufferAttribute(position, index);
    normal.y -= centerY;
    normal.normalize().multiplyScalar(0.7);
    normal.y += 0.8;
    normal.normalize().toArray(normals, index * 3);
  }
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return geometry;
}

/** `flex` is how many metres the wind moves a point, and `thin` is 1 where light shows through. */
const whole = (geometry: THREE.BufferGeometry) => {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  const count = plain.getAttribute("position").count;
  if (!plain.hasAttribute("flex")) plain.setAttribute("flex", new THREE.BufferAttribute(new Float32Array(count), 1));
  plain.setAttribute("thin", new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
  plain.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  return plain;
};

/** Bark shares the leaf material, which gives it a plain surface instead of the leaves. */
function bark(geometry: THREE.BufferGeometry, tint: THREE.ColorRepresentation): THREE.BufferGeometry {
  const plain = whole(geometry);
  const color = new THREE.Color(tint);
  const position = plain.getAttribute("position");
  const colors = plain.getAttribute("color");
  for (let index = 0; index < colors.count; index++) {
    // Patches of old and new bark.
    const patch = 0.82 + 0.34 * Math.abs(Math.sin(position.getX(index) * 37 + position.getY(index) * 3.1 + position.getZ(index) * 53));
    colors.setXYZ(index, color.r * patch, color.g * patch, color.b * patch);
    plain.getAttribute("thin").setX(index, 0);
  }
  return plain;
}

/** Colours a whole card, so neighbours differ: darker low and deep in the crown, some yellower, some bluer. */
function shade(card: THREE.BufferGeometry, index: number, light: number): THREE.BufferGeometry {
  const [r, g, b] = ([[1, 1, 1], [1.16, 1.08, 0.78], [0.88, 0.98, 1.04]] as const)[(index * 5) % 7 % 3]!;
  const colors = card.getAttribute("color");
  for (let corner = 0; corner < colors.count; corner++) colors.setXYZ(corner, r * light, g * light, b * light);
  return card;
}

/** Cards that lean out from one foot, like the blades of a tuft. */
function tuft(count: number, width: number, height: number, lean: number): THREE.BufferGeometry {
  const cards = Array.from({ length: count }, (_, index) => {
    const card = new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0);
    const position = card.getAttribute("position");
    for (let corner = 0; corner < position.count; corner++) {
      if (position.getY(corner) > 0) position.setZ(corner, (index % 2 ? -lean : lean) * height);
    }
    return shade(whole(card.rotateY((index * Math.PI) / count)), index, 1);
  });
  return lightFromAbove(mergeGeometries(cards), 0);
}

function leafBall(cards: number, radius: number, cardSize: number, y: number, squash: number): THREE.BufferGeometry[] {
  return Array.from({ length: cards }, (_, index) => {
    const height = 1 - (2 * (index + 0.5)) / cards;
    const turn = index * 2.399963;
    const ring = Math.sqrt(1 - height ** 2);
    const card = whole(
      new THREE.PlaneGeometry(cardSize, cardSize)
        // Quarter turns, so the same leaves do not sit the same way up on every card.
        .rotateZ(((index % 4) * Math.PI) / 2)
        .rotateX(-height * 0.9)
        .rotateY(turn + (index % 3) * 0.7)
        .translate(Math.sin(turn) * ring * radius, y + height * radius * squash, Math.cos(turn) * ring * radius),
    );
    return shade(card, index, 0.98 + 0.24 * height);
  });
}

type Lobe = readonly [x: number, y: number, z: number, radius: number, cards: number, cardSize: number];

/** A crown of several bunches of branches, with sky between them, instead of one ball. */
const crownOf = (lobes: readonly Lobe[], isFar: boolean): THREE.BufferGeometry[] =>
  lobes.flatMap(([x, y, z, radius, cards, cardSize], index) => {
    const lobe = leafBall(cards, radius, cardSize, y, 0.72).map((card) => card.rotateY(index * 1.3).translate(x, 0, z));
    return isFar ? farCrown(lobe, 1).slice(0, 2) : lobe;
  });

const TREE_LOBES: readonly Lobe[] = [
  [0.1, 6.9, 0, 1.15, 9, 1.9], [1.5, 5.9, 0.4, 0.85, 6, 1.6], [-1.35, 6.1, 0.8, 0.9, 6, 1.65],
  [0.1, 5.6, -1.5, 0.85, 6, 1.6], [-0.9, 4.5, -0.7, 0.6, 4, 1.35], [0.8, 4.6, 1.1, 0.6, 4, 1.35],
];

/** The sky hardly reaches the inside and the underside of a crown. */
function shadeInside(cards: THREE.BufferGeometry[], darkest: number): THREE.BufferGeometry[] {
  const box = new THREE.Box3();
  for (const card of cards) box.union(new THREE.Box3().setFromBufferAttribute(card.getAttribute("position") as THREE.BufferAttribute));
  const middle = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const point = new THREE.Vector3();
  for (const card of cards) {
    const position = card.getAttribute("position");
    const colors = card.getAttribute("color");
    for (let corner = 0; corner < position.count; corner++) {
      point.fromBufferAttribute(position, corner).sub(middle).divide(half);
      const openness = THREE.MathUtils.clamp(0.55 * point.length() ** 1.5 + 0.35 * point.y + 0.15, 0, 1);
      const light = THREE.MathUtils.lerp(darkest, 1.12, openness);
      colors.setXYZ(corner, colors.getX(corner) * light, colors.getY(corner) * light, colors.getZ(corner) * light);
    }
  }
  return cards;
}

/** Three flat cards that fill the space of a crown, for when it is too far off to tell. */
function farCrown(near: THREE.BufferGeometry[], light = 0.72): THREE.BufferGeometry[] {
  const box = new THREE.Box3();
  for (const card of near) box.union(new THREE.Box3().setFromBufferAttribute(card.getAttribute("position") as THREE.BufferAttribute));
  const size = box.getSize(new THREE.Vector3());
  const middle = box.getCenter(new THREE.Vector3());
  return [
    new THREE.PlaneGeometry(size.x, size.y),
    new THREE.PlaneGeometry(size.z, size.y).rotateY(Math.PI / 2),
    new THREE.PlaneGeometry(size.x, size.z).rotateX(-Math.PI / 2),
  ].map((card, index) => shade(whole(card.translate(middle.x, middle.y, middle.z)), index, light));
}

function frond(
  length: number, width: number, rise: number, droop: number, turn: number, y: number, [across, along]: Cut,
): THREE.BufferGeometry {
  const strip = new THREE.PlaneGeometry(width, 1, across, along);
  const position = strip.getAttribute("position");
  const flex = new Float32Array(position.count);
  // A flat leaf lies halfway up the sides of the folded one it stands in for.
  const fold = across === 1 ? 0.125 : 0.25;
  for (let index = 0; index < position.count; index++) {
    const reach = position.getY(index) + 0.5;
    const side = Math.abs(position.getX(index)) / width;
    position.setZ(index, reach * length * (1 - 0.25 * reach * droop));
    position.setY(index, y + rise * reach - droop * length * 0.62 * reach ** 2 + side * width * fold);
    flex[index] = reach ** 2 * length * 0.05;
  }
  strip.setAttribute("flex", new THREE.BufferAttribute(flex, 1));
  return whole(strip.rotateY(turn));
}

function fronds(count: number, length: number, width: number, rise: number, droop: number, y: number, cut: Cut) {
  return Array.from({ length: count }, (_, index) =>
    frond(length * (0.85 + (index % 3) * 0.12), width, rise * (0.6 + (index % 4) * 0.25), droop, index * 2.399963, y, cut),
  );
}

/** Broad leaves that hang from the tops of their stalks. */
function taroLeaves(count: number, isFar: boolean): THREE.BufferGeometry[] {
  return Array.from({ length: count }, (_, index) => {
    const turn = index * 2.399963;
    const height = 0.55 + (index % 4) * 0.16;
    const reach = 0.5 - (index % 4) * 0.09;
    const size = 0.62 + (index % 3) * 0.09;
    const leaf = new THREE.PlaneGeometry(size, size * 1.15, isFar ? 1 : 2, 1).translate(0, -size * 0.35, 0);
    const position = leaf.getAttribute("position");
    for (let corner = 0; corner < position.count; corner++) {
      position.setZ(corner, Math.abs(position.getX(corner)) * (isFar ? 0.15 : 0.3));
    }
    leaf.setAttribute("flex", new THREE.BufferAttribute(new Float32Array(position.count).fill(0.035), 1));
    const parts = [whole(leaf.rotateX(-0.85).translate(0, height, reach).rotateY(turn))];
    if (!isFar) {
      const stalk = new THREE.PlaneGeometry(0.035, 1).translate(0, 0.5, 0);
      const ends = stalk.getAttribute("position");
      const flex = new Float32Array(ends.count);
      for (let end = 0; end < ends.count; end++) {
        const share = ends.getY(end);
        ends.setXYZ(end, ends.getX(end), share * height, share * reach);
        flex[end] = share * 0.035;
      }
      stalk.setAttribute("flex", new THREE.BufferAttribute(flex, 1));
      parts.push(bark(stalk.rotateY(turn), 0xa3ad74));
    }
    return parts;
  }).flat();
}

/** Tall stems from one foot that arch outwards under their leaves. */
function bambooClump(stems: number, sprays: number, isFar: boolean): THREE.BufferGeometry[] {
  return Array.from({ length: stems }, (_, index) => {
    const turn = index * 2.399963;
    const height = 6 + (index % 4) * 0.75;
    const lean = 1 + (index % 3) * 0.55;
    const foot = 0.15 + (index % 3) * 0.17;
    const radius = 0.055;
    const archAt = (share: number) => ({
      y: height * share - lean * 0.45 * share ** 3,
      z: foot + lean * share ** 2.2,
    });
    const stem = isFar
      ? new THREE.PlaneGeometry(radius * 1.6, height, 1, 2)
      : new THREE.CylinderGeometry(radius * 0.4, radius, height, 4, 3, true);
    const position = stem.getAttribute("position");
    const stemUv = stem.getAttribute("uv");
    for (let corner = 0; corner < position.count; corner++) {
      const { y, z } = archAt(position.getY(corner) / height + 0.5);
      position.setY(corner, y);
      position.setZ(corner, position.getZ(corner) + z);
      stemUv.setX(corner, stemUv.getX(corner) * STEM_SHARE * 0.8);
    }
    const leaves = Array.from({ length: sprays }, (_, spray) => {
      const { y, z } = archAt(0.42 + (0.58 * (spray + 1)) / sprays);
      const size = 1.9 - spray * 0.12;
      const card = new THREE.PlaneGeometry(size, size).translate(0, -size * 0.38, 0);
      const uv = card.getAttribute("uv");
      for (let corner = 0; corner < uv.count; corner++) {
        uv.setX(corner, STEM_SHARE * 1.25 + uv.getX(corner) * (1 - STEM_SHARE * 1.25));
      }
      return whole(card.rotateX(-0.35).rotateY((spray - 1.5) * 1.1).translate(0, y, z).rotateY(turn));
    });
    return [whole(stem.rotateY(turn)), ...leaves];
  }).flat();
}

/** The whole plant leans a little, more towards the top, so leaves stay on their trunk. */
function bendInWind(geometry: THREE.BufferGeometry, softness: number): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  const flex = geometry.getAttribute("flex");
  for (let index = 0; index < position.count; index++) {
    flex.setX(index, flex.getX(index) + softness * Math.max(position.getY(index), 0) ** 2);
  }
  return geometry;
}

export const windTime = { value: 0 };

/** Call before plants are drawn. */
export function moveWind(): void {
  windTime.value = performance.now() / 1000;
}

/** How much sunlight comes through leaves. */
const sunThrough = { value: 1 };

/** The lighter version leaves the light that shows through out. */
export function setLeafLight(isFull: boolean): void {
  sunThrough.value = isFull ? 1 : 0;
}

/** The edge of a leaf fades over one pixel around the cut. What three.js does fades inwards, which thins the leaves. */
const SOFT_CUT_GLSL = `
  diffuseColor.a = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
  if (diffuseColor.a == 0.0) discard;`;

/** 1 while plants change version and leave through a screen-door fade, 0 for the lighter picture. */
const plantFade = { value: 1 };

export function setPlantFade(isFull: boolean): void {
  plantFade.value = isFull ? 1 : 0;
}

/** Metres from the camera over which one version of a plant gives way to the other, or over which it leaves. */
export type Band = readonly [start: number, end: number];
const NO_BAND: Band = [NEVER, 2 * NEVER];

/** Where a version takes over from a finer one, where it gives way to a coarser one, and where the plant leaves. */
export interface Fading {
  enter?: Band;
  leave?: Band;
  gone?: Band;
}

/** A version with no finer one is there from the start. */
const uniformsOf = ({ enter = [-2, -1], leave = NO_BAND, gone = NO_BAND }: Fading = {}) => ({
  fadeEnter: { value: new THREE.Vector2(...enter) }, fadeLeave: { value: new THREE.Vector2(...leave) }, fadeGone: { value: new THREE.Vector2(...gone) },
});

/** The same noise for both versions, so each pixel goes to exactly one of them. */
const DITHER_GLSL = `
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (grain < vKept.x || grain >= vKept.y) discard;`;

const leafShared = new WeakMap<THREE.Material, { goneDistance: { value: number }; faded: Map<string, THREE.Material> }>();

/** A copy of a leaf material that fades at these distances. It runs the same shader, so nothing new is compiled. */
export function fadingMaterial(material: THREE.Material, fading: Fading): THREE.Material {
  const shared = leafShared.get(material);
  const { enter, leave, gone } = fading;
  if (!shared || (!enter && !leave && !gone)) return material;
  const key = `${enter} ${leave} ${gone}`;
  let faded = shared.faded.get(key);
  if (!faded) {
    faded = material.clone();
    swayAndShine(faded, shared.goneDistance, uniformsOf(fading));
    shared.faded.set(key, faded);
  }
  return faded;
}

function swayAndShine(material: THREE.Material, goneDistance: { value: number }, fade = uniformsOf()): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { windTime, goneDistance, sunThrough, plantFade, ...fade });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float flex;
        attribute float thin;
        attribute float lasts;
        varying float vThin;
        uniform float windTime;
        uniform float goneDistance;
        uniform float plantFade;
        uniform vec2 fadeEnter;
        uniform vec2 fadeLeave;
        uniform vec2 fadeGone;
        varying vec2 vKept;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vThin = thin;
        vec3 foot = instanceMatrix[3].xyz;
        float beat = windTime * 1.5 + dot(foot.xz, vec2(1.7, 2.3));
        float gust = 0.65 + 0.35 * sin(windTime * 0.4 + dot(foot.xz, vec2(0.05, 0.08)));
        transformed += flex * gust * vec3(sin(beat), 0.4 * sin(beat * 1.9 + position.x + position.z), cos(beat * 0.8));
        transformed.xz += 0.018 * thin * gust * clamp(position.y, 0.0, 1.0) * sin(windTime * 4.0 + beat + position.zx * 6.0);
        float range = distance(cameraPosition, (modelMatrix * vec4(foot, 1.0)).xyz);
        float away = range / goneDistance;
        // Grass around the rider says how far out each tuft lasts, and what stays further gets wider to cover the ground.
        // Nothing else has the attribute, so it reads 0 there.
        float ends = lasts > 0.0 ? lasts : 1.0;
        if (lasts > 0.0) transformed.xz *= 1.0 + 0.8 * smoothstep(0.2, 0.7, away);
        // A plant that fades out keeps its size.
        bool fades = plantFade > 0.5 && fadeGone.x < 1e5;
        transformed *= 1.0 - (fades ? 0.0 : smoothstep(0.7 * ends, ends, away));
        float entered = plantFade > 0.5 ? smoothstep(fadeEnter.x, fadeEnter.y, range) : step(0.5 * (fadeEnter.x + fadeEnter.y), range);
        float handedOn = plantFade > 0.5 ? smoothstep(fadeLeave.x, fadeLeave.y, range) : step(0.5 * (fadeLeave.x + fadeLeave.y), range);
        float left = fades ? smoothstep(fadeGone.x, fadeGone.y, range) : 0.0;
        // A coarser version takes the pixels that the finer one gives up.
        vKept = vec2(handedOn, entered * (1.0 - left));
        // Nothing of it would show, so no pixel is worked on.
        if (vKept.y <= vKept.x) transformed *= 0.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float sunThrough;
        varying float vThin;
        varying vec2 vKept;`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        if (vThin < 0.5) diffuseColor = vec4(diffuse * (0.3 + 1.6 * texture2D(map, vMapUv * vec2(1.0, 2.3)).g), opacity);`)
      // After the cut, which needs the neighbouring pixels.
      .replace("#include <alphatest_fragment>", SOFT_CUT_GLSL + DITHER_GLSL)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (vThin < 0.5) totalEmissiveRadiance = emissive * 0.35;`)
      // Both faces of a leaf are lit from the side of the crown it grows on.
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
        #ifdef DOUBLE_SIDED
          normal *= faceDirection;
        #endif`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          float towardsSun = pow(saturate(dot(-geometryViewDir, directionalLights[0].direction)), 3.0);
          float backLit = saturate(-dot(geometryNormal, directionalLights[0].direction));
          reflectedLight.directDiffuse += sunThrough * vThin * (0.35 * towardsSun + 0.04 + 0.16 * backLit)
            * directionalLights[0].color * diffuseColor.rgb * vec3(0.42, 0.46, 0.16);
        #endif`);
  };
}

function leafMaterial(kind: LeafKind | THREE.Texture, goneAt: number, goneDistance = { value: goneAt }): THREE.MeshLambertMaterial {
  const map = typeof kind === "string" ? leafTexture(kind) : kind;
  const material = new THREE.MeshLambertMaterial({
    // Coverage gives each leaf a soft edge. A hard cut shows every pixel.
    map, alphaTest: ALPHA_CUT, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true,
    emissive: 0xc4cc98, emissiveMap: map, emissiveIntensity: 0.1,
  });
  swayAndShine(material, goneDistance);
  leafShared.set(material, { goneDistance, faded: new Map() });
  return material;
}

/** A tuft of the grass that covers the edge of the road, one metre high before it is scaled. */
export function createVergeTuft() {
  const goneDistance = { value: NEVER };
  return {
    geometry: bendInWind(tuft(2, 1.3, 1, 0.3), 0.07),
    material: leafMaterial("grass", NEVER, goneDistance),
    setReach: (metres: number) => void (goneDistance.value = metres),
  };
}

/** A clump of photographed grass, one metre high before it is scaled. Each of its cards shows another tuft. */
export function createGrassClump() {
  const goneDistance = { value: NEVER };
  const cards = [0, 1, 2].map((index) => {
    const card = new THREE.PlaneGeometry(1.1, 1).translate(0, 0.5, 0);
    const uv = card.getAttribute("uv");
    for (let corner = 0; corner < uv.count; corner++) {
      uv.setXY(corner, (uv.getX(corner) + (index % 2)) / 2, (uv.getY(corner) + Math.floor(index / 2)) / 2);
    }
    return shade(whole(card.rotateY((index * Math.PI) / 3)), index, 1);
  });
  return {
    geometry: bendInWind(lightFromAbove(mergeGeometries(cards), 0), 0.07),
    material: leafMaterial(photoTexture(clumpsUrl, 512), NEVER, goneDistance),
    setReach: (metres: number) => void (goneDistance.value = metres),
  };
}

/** The crops of the fields: a tuft of rice and a stalk of maize. */
export function createCrops(): Record<"rice" | "maize", Plant> {
  return {
    rice: { geometry: bendInWind(tuft(2, 0.5, 0.75, 0.16), 0.08), material: leafMaterial("rice", NEVER) },
    maize: { geometry: bendInWind(tuft(2, 1.25, 2.05, 0.06), 0.015), material: leafMaterial("maize", NEVER) },
  };
}

/** Shoots along the top of one hedge of tea, which runs along x. */
export function createTeaShoots(length: number, top: number, goneAt: number): Plant {
  const cards = Array.from({ length: 3 }, (_, index) => {
    const along = ((index + 0.5) / 3 - 0.5) * (length - 0.1);
    const card = new THREE.PlaneGeometry(1.05, 0.46).rotateY(((index % 3) - 1) * 0.75);
    return shade(whole(card.translate(along, top + 0.1, ((index * 3) % 5 - 2) * 0.19)), index, 1);
  });
  return { geometry: lightFromAbove(mergeGeometries(cards), 0), material: leafMaterial("teaShoots", goneAt), goneAt };
}

const IMPOSTORS = { tree: 100, pine: 110, palm: 100, bamboo: 100 } as const;
const IMPOSTOR_KINDS = Object.keys(IMPOSTORS) as (keyof typeof IMPOSTORS)[];
const TILE = 128;
const TILES_ACROSS = 2;
let atlas: THREE.DataTexture | undefined;

/** The widest half of a plant and its height, which a card has to cover. */
function outline(geometry: THREE.BufferGeometry): THREE.Box2 {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const half = Math.max(max.x, max.z, -min.x, -min.z);
  return new THREE.Box2(new THREE.Vector2(-half, 0), new THREE.Vector2(half, max.y));
}

/** One picture for all the distant trees, drawn once from their own triangles. */
function impostorAtlas(plants: Record<PlantKind, Plant>): THREE.DataTexture {
  if (atlas) return atlas;
  const size = TILE * TILES_ACROSS;
  const data = new Uint8ClampedArray(size * size * 4);
  IMPOSTOR_KINDS.forEach((kind, index) => {
    const { geometry, material } = plants[kind];
    const leaves = (material as THREE.MeshLambertMaterial).map!.image as Picture;
    const tile = drawSideView(geometry, leaves, outline(geometry), TILE, ALPHA_CUT);
    const left = (index % TILES_ACROSS) * TILE;
    const top = Math.floor(index / TILES_ACROSS) * TILE;
    for (let row = 0; row < TILE; row++) data.set(tile.data.subarray(row * TILE * 4, (row + 1) * TILE * 4), ((top + row) * size + left) * 4);
  });
  atlas = alphaTexture(data, size);
  return atlas;
}

function impostorCards(plant: THREE.BufferGeometry, index: number, softness: number): THREE.BufferGeometry {
  const { min, max } = outline(plant);
  const column = index % TILES_ACROSS;
  const row = Math.floor(index / TILES_ACROSS);
  const cards = [0, 1].map((turn) => {
    const card = new THREE.PlaneGeometry(max.x - min.x, max.y).translate(0, max.y / 2, 0);
    const uv = card.getAttribute("uv");
    for (let corner = 0; corner < uv.count; corner++) {
      // Half a pixel in, or the tile beside it shows at the edge.
      const across = 0.5 / TILE + uv.getX(corner) * (1 - 1 / TILE);
      const up = 0.5 / TILE + uv.getY(corner) * (1 - 1 / TILE);
      uv.setXY(corner, (column + across) / TILES_ACROSS, (TILES_ACROSS - 1 - row + up) / TILES_ACROSS);
    }
    return whole(card.rotateY((turn * Math.PI) / 2));
  });
  return bendInWind(lightFromAbove(mergeGeometries(cards), max.y * 0.55), softness);
}

export function createPlants(): Record<PlantKind, Plant> {
  const plant = (kind: LeafKind, geometry: THREE.BufferGeometry, more: Pick<Plant, "far" | "goneAt"> = {}): Plant =>
    ({ geometry, material: leafMaterial(kind, more.goneAt ?? NEVER), ...more });
  const shape = (parts: THREE.BufferGeometry[], centerY: number, softness: number) => {
    const merged = mergeGeometries(parts);
    return bendInWind(lightFromAbove(merged, centerY), softness);
  };
  const trunk = (radius: number, height: number, tint: THREE.ColorRepresentation, sides = 6) =>
    bark(new THREE.CylinderGeometry(radius * 0.6, radius, height, sides, 1, true).translate(0, height / 2, 0), tint);
  const branch = (y: number, length: number, turn: number) => bark(
    new THREE.CylinderGeometry(0.035, 0.09, length, 3, 1, true).translate(0, length / 2, 0).rotateX(0.75).rotateY(turn).translate(0, y, 0),
    0x7d6c55,
  );

  const fern = (cut: Cut) => shape(fronds(7, 0.95, 0.44, 0.75, 0.9, 0, cut), 0, 0);
  const taro = (isFar: boolean) => shape(taroLeaves(7, isFar), 0, 0);
  const treeFern = (cut: Cut, sides: number) =>
    shape([trunk(0.13, 2.7, 0x6b5a44, sides), ...fronds(11, 1.9, 0.72, 1.05, 0.9, 2.6, cut)], 1.7, 0.004);
  const banana = (cut: Cut, sides: number) =>
    shape([trunk(0.15, 1.7, 0xb9b77a, sides), ...fronds(8, 2.3, 0.75, 1.5, 0.85, 1.6, cut)], 0.8, 0.006);
  const palm = (cut: Cut, sides: number) =>
    shape([trunk(0.15, 7, 0x968c7a, sides), ...fronds(13, 3.1, 1.3, 1.3, 0.85, 6.9, cut)], 5.6, 0.0016);
  const bamboo = (isFar: boolean) => shape(bambooClump(9, 5, isFar), 3, 0.0035);

  const bushCards = () => shadeInside(leafBall(11, 0.55, 1.2, 0.5, 0.7), 0.35);
  const treeCards = (isFar = false) => shadeInside(crownOf(TREE_LOBES, isFar), 0.38);
  const treeTrunk = (sides: number) => trunk(0.2, 5.6, 0x7c6f5c, sides);
  const pineCards = () => shadeInside([
    ...leafBall(7, 1.5, 2.2, 5.2, 0.5),
    ...leafBall(7, 1.2, 2.1, 6.9, 0.6),
    ...leafBall(6, 0.9, 1.9, 8.4, 0.7),
    ...leafBall(4, 0.5, 1.7, 9.8, 0.9),
    ...leafBall(2, 0.1, 1.3, 11, 1),
  ], 0.45);
  const pineTrunk = (sides: number) => trunk(0.17, 11, 0x9a7f68, sides);

  const plants: Record<PlantKind, Plant> = {
    grass: plant("grass", bendInWind(tuft(3, 0.9, 0.6, 0.28), 0.12), { goneAt: 85 }),
    fern: plant("fern", fern([2, 3]), { far: { geometry: fern(FAR_CUT), from: 22 }, goneAt: 105 }),
    taro: plant("taro", taro(false), { far: { geometry: taro(true), from: 22 }, goneAt: 105 }),
    bush: plant("bush", shape(bushCards(), 0, 0.02), { far: { geometry: shape(farCrown(bushCards()), 0, 0.02), from: 30 } }),
    tree: plant(
      "tree",
      shape([treeTrunk(6), branch(3.2, 2, 0.4), branch(3.9, 1.8, 2.5), branch(4.4, 1.6, 4.6), ...treeCards()], 4.6, 0.0014),
      { far: { geometry: shape([treeTrunk(3), ...treeCards(true)], 4.6, 0.0014), from: 55 } },
    ),
    treeFern: plant("fern", treeFern([2, 3], 5), { far: { geometry: treeFern(FAR_CUT, 3), from: 35 }, goneAt: 170 }),
    banana: plant("banana", banana([2, 4], 6), { far: { geometry: banana(FAR_CUT, 3), from: 35 }, goneAt: 170 }),
    palm: plant("palm", palm([2, 4], 6), { far: { geometry: palm(FAR_CUT, 3), from: 34 } }),
    bamboo: plant("bamboo", bamboo(false), { far: { geometry: bamboo(true), from: 34 } }),
    pine: plant(
      "needles",
      shape([pineTrunk(6), ...pineCards()], 6.5, 0.0006),
      { far: { geometry: shape([pineTrunk(3), ...farCrown(pineCards())], 6.5, 0.0006), from: 75 } },
    ),
  };
  for (const kind of ["tree", "treeFern", "banana", "palm", "bamboo", "pine"] as const) plants[kind].shade = shadeMaterial();
  const picture = leafMaterial(impostorAtlas(plants), NEVER);
  const softness = { tree: 0.0014, pine: 0.0006, palm: 0.0016, bamboo: 0.0035 };
  IMPOSTOR_KINDS.forEach((kind, index) => {
    plants[kind].impostor = { geometry: impostorCards(plants[kind].geometry, index, softness[kind]), material: picture, from: IMPOSTORS[kind] };
  });
  return plants;
}
