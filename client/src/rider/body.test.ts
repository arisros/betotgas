import * as THREE from "three";
import { expect, test } from "vitest";
import type { OutfitSpec } from "../content/catalog";
import type { Models } from "../content/models";
import { bodyPlanOf } from "./body";
import { makeSarong, wrapInCloth } from "./cloth";
import { BONES, LIMBS, type JointName } from "./joints";

/** As drawn: the front is +Z, so the rider's left is +X. */
const PIVOTS: Record<string, [number, number, number]> = {
  torso: [0, 0.87, -0.32], head: [0, 1.62, -0.15],
  upper_arm: [0.2, 1.355, -0.225], lower_arm: [0.335, 1.13, -0.05], hand: [0.315, 1.095, 0.245],
  thigh: [0.09, 0.9, -0.3], shin: [0.185, 0.8, 0.09], foot: [0.165, 0.5, 0.09],
};

function piece(joints: readonly JointName[], materialName: string): THREE.Object3D {
  const scene = new THREE.Group();
  for (const name of joints) {
    const [x, y, z] = PIVOTS[name.replace(/_(left|right)$/, "")]!;
    const group = new THREE.Group();
    group.name = name;
    group.position.set(name.endsWith("right") ? -x : x, y, z);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial({ name: materialName }));
    mesh.name = `${name}_part`;
    scene.add(group.add(mesh));
  }
  return scene;
}

const limbs = (...parts: string[]) => LIMBS.filter((name) => parts.some((part) => name.startsWith(part)));

const models = {
  rider: piece(limbs("thigh", "shin", "foot"), "denim"),
  wardrobe: {
    jacket: new Map([
      ["touring", piece(["torso", ...limbs("upper_arm", "lower_arm")], "jacket")],
      ["rain", piece(["torso", ...limbs("upper_arm", "lower_arm", "thigh", "shin")], "rain")],
    ]),
    helmet: new Map([["fullface", piece(["head"], "helmet")]]),
    gloves: new Map([["touring", piece(limbs("hand"), "dark")]]),
    hair: new Map([["ponytail", piece(["head"], "hair")]]),
  },
} as unknown as Models;

const outfit: OutfitSpec = {
  id: "test", name: "Test", body: "male", jacket: "touring", helmet: "fullface", gloves: "touring", colors: {},
};
const trianglesOf = (layers: { geometry: THREE.BufferGeometry; material: string }[], material: string) =>
  layers.find((layer) => layer.material === material)!.geometry.index!.count / 3;
const BOX_TRIANGLES = 12;

test("riders in the same clothes share their geometry", () => {
  expect(bodyPlanOf(models, { ...outfit, id: "other", colors: { jacket: "#fff" } })).toBe(bodyPlanOf(models, outfit));
  expect(bodyPlanOf(models, { ...outfit, body: "female" })).not.toBe(bodyPlanOf(models, outfit));
  expect(bodyPlanOf(models, { ...outfit, build: "tall" })).not.toBe(bodyPlanOf(models, outfit));
  expect(bodyPlanOf(models, { ...outfit, build: "from-the-future" })).toBe(bodyPlanOf(models, outfit));
});

test("the parts of a dressed rider become one layer per material", () => {
  const { limbs: layers, torso, head } = bodyPlanOf(models, outfit);
  expect(layers.map(({ material }) => material).sort()).toEqual(["dark", "denim", "jacket"]);
  expect(trianglesOf(layers, "denim")).toBe(6 * BOX_TRIANGLES);
  expect([torso.length, head.length]).toEqual([1, 1]);
});

test("the jacket follows the hips at the hem, the chest at the shoulders, and both at the waist", () => {
  const { torso: [jacket], rest } = bodyPlanOf(models, outfit);
  const [position, bones, weights] = ["position", "skinIndex", "skinWeight"].map((name) => jacket!.geometry.getAttribute(name));
  for (let vertex = 0; vertex < position!.count; vertex++) {
    expect([BONES[bones!.getX(vertex)], BONES[bones!.getY(vertex)]]).toEqual(["torso", "chest"]);
    expect(weights!.getX(vertex) + weights!.getY(vertex)).toBeCloseTo(1);
    const above = position!.getY(vertex) - rest.chest.y;
    if (above < -0.11) expect(weights!.getY(vertex)).toBe(0);
    if (above > 0.11) expect(weights!.getY(vertex)).toBe(1);
    if (Math.abs(above) < 0.05) expect(weights!.getY(vertex)).toBeCloseTo(0.5, 0);
  }
});

test("a rain suit covers the trousers but not the boots", () => {
  const { limbs: layers } = bodyPlanOf(models, { ...outfit, jacket: "rain" });
  expect(trianglesOf(layers, "denim")).toBe(2 * BOX_TRIANGLES);
  expect(trianglesOf(layers, "rain")).toBe(8 * BOX_TRIANGLES);
});

test("hair is added to the helmet instead of replacing it", () => {
  const { head } = bodyPlanOf(models, { ...outfit, hair: "ponytail" });
  expect(head.map(({ material }) => material).sort()).toEqual(["hair", "helmet"]);
});

test("cloth closes around a limb without a smeared seam", () => {
  const sleeve = new THREE.CylinderGeometry(0.05, 0.05, 0.3, 12);
  const cloth = wrapInCloth(sleeve, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  const uv = cloth.getAttribute("uv");
  const corners = [...cloth.index!.array].map((vertex) => uv.getX(vertex));
  for (let corner = 0; corner < 12 * 6; corner += 3) {
    const triangle = corners.slice(corner, corner + 3);
    expect(Math.max(...triangle) - Math.min(...triangle)).toBeCloseTo(2 / 12);
  }
});

test("the left hand is on the rider's left", () => {
  expect(bodyPlanOf(models, outfit).rest.hand_left.x).toBeLessThan(-0.2);
});

test("a female body is narrower, shorter in the back and shorter in every limb", () => {
  const male = bodyPlanOf(models, outfit).rest;
  const female = bodyPlanOf(models, { ...outfit, body: "female" }).rest;
  expect(female.upper_arm_right.x).toBeLessThan(male.upper_arm_right.x);
  expect(female.upper_arm_left.x).toBeCloseTo(-female.upper_arm_right.x);
  expect(female.head.y).toBeLessThan(male.head.y);
  for (const [from, to] of [["upper_arm_left", "lower_arm_left"], ["lower_arm_left", "hand_left"], ["thigh_left", "shin_left"], ["shin_left", "foot_left"]] as const) {
    expect(female[from].distanceTo(female[to])).toBeLessThan(male[from].distanceTo(male[to]));
  }
});

test.each(["male", "female"] as const)("the waist of a %s body stays at the same share of the back", (body) => {
  const { torso, chest, head } = bodyPlanOf(models, { ...outfit, body }).rest;
  expect((chest.y - torso.y) / (head.y - torso.y)).toBeCloseTo(0.24 / 0.75);
});

test("clothes that do not exist are named in the error", () => {
  expect(() => bodyPlanOf(models, { ...outfit, jacket: "missing" })).toThrow("no jacket called missing");
});

test("sarong cloth builds a shared woven checkered map and normal map", () => {
  const first = new THREE.MeshStandardMaterial({ name: "sarong" });
  const second = new THREE.MeshStandardMaterial({ name: "sarong" });
  makeSarong(first);
  makeSarong(second);
  expect(first.map).toBeInstanceOf(THREE.DataTexture);
  expect(first.normalMap).toBeInstanceOf(THREE.DataTexture);
  expect(second.map).toBe(first.map);
  expect(second.normalMap).toBe(first.normalMap);
});

test("a hand bends at the wrist and the knuckles instead of coming apart", () => {
  const withFingers = piece(limbs("hand"), "skin");
  for (const side of ["left", "right"] as const) {
    const fingers = new THREE.Group();
    fingers.name = `fingers_${side}`;
    fingers.position.set(side === "left" ? -0.02 : 0.02, 0.011, 0.067);
    withFingers.getObjectByName(`hand_${side}`)!.add(fingers);
  }
  const gloves = new Map([["bare", withFingers]]);
  const { limbs: layers, rest } = bodyPlanOf({ ...models, wardrobe: { ...models.wardrobe, gloves } }, { ...outfit, gloves: "bare" });
  const { geometry } = layers.find(({ material }) => material === "skin")!;
  const [position, bones, weights] = ["position", "skinIndex", "skinWeight"].map((name) => geometry.getAttribute(name));
  for (let vertex = 0; vertex < position!.count; vertex++) {
    const side = position!.getX(vertex) < 0 ? "left" : "right";
    const shares: Record<string, number> = Object.fromEntries([0, 1, 2].map((slot) => [BONES[bones!.getComponent(vertex, slot)], weights!.getComponent(vertex, slot)]));
    expect(Object.values(shares).reduce((sum, share) => sum + share)).toBeCloseTo(1);
    const isBehindWrist = position!.getZ(vertex) > rest[`hand_${side}`].z;
    expect(shares[`lower_arm_${side}`]).toBe(isBehindWrist ? 1 : 0);
  }
});

test("every point of an arm or leg is carried completely by the bones of its own side", () => {
  const { limbs: layers } = bodyPlanOf(models, outfit);
  for (const { geometry } of layers) {
    const [position, bones, weights] = ["position", "skinIndex", "skinWeight"].map((name) => geometry.getAttribute(name));
    for (let vertex = 0; vertex < position!.count; vertex++) {
      const shares = [0, 1, 2].map((slot) => weights!.getComponent(vertex, slot));
      expect(shares.reduce((sum, share) => sum + share)).toBeCloseTo(1);
      const side = position!.getX(vertex) < 0 ? /_left$/ : /_right$/;
      for (const slot of [0, 1, 2]) if (shares[slot]! > 0) expect(BONES[bones!.getComponent(vertex, slot)]).toMatch(side);
    }
  }
});
