import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, test } from "vitest";
import type { Models } from "../content/models";
import type { WornOutfit } from "../content/rider-look";
import { bodyPlanOf, type BodyPlan } from "./body";
import { onFoot } from "./on-foot";
import { HAND_SHAPES, handShape, SHOULDER_SHAPE } from "./shapes";

const files = import.meta.glob<string>("../content/models/*.glb", { query: "?url&inline", import: "default" });

async function piece(name: string): Promise<THREE.Object3D> {
  const inlined = await files[`../content/models/${name}.glb`]!();
  const bytes = Uint8Array.from(atob(inlined.slice(inlined.indexOf(",") + 1)), (character) => character.charCodeAt(0));
  return (await new GLTFLoader().parseAsync(bytes.buffer, "")).scene;
}

const LOOSE_LEFT = handShape("left", "loose");
const FLAT_LEFT = handShape("left", "flat");

/** The fingertip of a hand is its foremost point once it is flat. */
function reachOf({ limbs, rest }: BodyPlan, shape: number | null): number {
  let ahead = 0;
  for (const { geometry } of limbs) {
    const position = geometry.getAttribute("position");
    const moved = geometry.morphAttributes.position?.[shape ?? 0];
    for (let vertex = 0; vertex < position.count; vertex++) {
      if (position.getX(vertex) > -0.2 || position.getZ(vertex) > rest.hand_left.z) continue;
      ahead = Math.max(ahead, rest.hand_left.z - position.getZ(vertex) - (shape === null || !moved ? 0 : moved.getZ(vertex)));
    }
  }
  return ahead;
}

describe.each(["sarung_touring", "sarung_polos", "sarung_gowes-audax"])("%s", async (gloves) => {
  const models = {
    rider: await piece("pengendara"),
    wardrobe: {
      jacket: new Map([["worn", await piece("jaket_touring")]]), helmet: new Map([["worn", await piece("helm_half")]]),
      gloves: new Map([["worn", await piece(gloves)]]), hair: new Map(),
    },
  } as unknown as Models;
  const outfit = { id: "test", name: "Test", body: "male", jacket: "worn", helmet: "worn", gloves: "worn", colors: {} } as WornOutfit;
  const plan = bodyPlanOf(models, outfit, onFoot);

  test("has fingers that are longer the further they open", () => {
    const [grip, loose, flat] = [null, LOOSE_LEFT, FLAT_LEFT].map((shape) => reachOf(plan, shape)) as [number, number, number];
    expect(loose).toBeGreaterThan(grip + 0.02);
    expect(flat).toBeGreaterThan(loose);
    expect(flat).toBeLessThan(0.2);
  });

  test.each(HAND_SHAPES)("keeps the skin in one piece in the shape %s", (shape) => {
    for (const { geometry } of plan.limbs) {
      const moved = geometry.morphAttributes.position?.[handShape("left", shape)];
      if (!moved) continue;
      const drawn = geometry.getAttribute("position");
      const index = geometry.getIndex();
      const corner = (at: number) => (index ? index.getX(at) : at);
      const [a, b, c, d] = Array.from({ length: 4 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
      for (let at = 0; at < (index?.count ?? drawn.count); at++) {
        const [from, to] = [corner(at), corner(at - (at % 3) + ((at + 1) % 3))];
        a.fromBufferAttribute(drawn, from);
        b.fromBufferAttribute(drawn, to);
        c.fromBufferAttribute(moved, from).add(a);
        d.fromBufferAttribute(moved, to).add(b);
        expect(c.distanceTo(d) - a.distanceTo(b)).toBeLessThan(0.03);
      }
    }
  });

  test("leaves the body of a rider on the bike as it was", () => {
    const riding = bodyPlanOf(models, outfit);
    for (const { geometry } of [...riding.limbs, ...riding.torso]) expect(geometry.morphAttributes).toEqual({});
  });

  test("has sleeves and a jacket that hang on more than one bone", () => {
    for (const { geometry } of [...plan.limbs, ...plan.torso]) {
      const weights = geometry.getAttribute("skinWeight");
      for (let vertex = 0; vertex < weights.count; vertex++) {
        const shares = [weights.getX(vertex), weights.getY(vertex), weights.getZ(vertex), weights.getW(vertex)];
        expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 4);
      }
    }
    const sleeve = plan.limbs.find(({ material }) => material === "fabric")!.geometry.getAttribute("skinWeight");
    const shared = Array.from({ length: sleeve.count }, (_, vertex) => sleeve.getX(vertex)).filter((share) => share > 0.1 && share < 0.9);
    expect(shared.length).toBeGreaterThan(50);
  });

  test("has a hem that goes around the top of the trousers", () => {
    const hips = plan.rest.torso.y;
    const widest = (layers: BodyPlan["limbs"], isCounted: (y: number, z: number) => boolean) => Math.max(...layers.flatMap(({ geometry }) => {
      const position = geometry.getAttribute("position");
      return Array.from({ length: position.count }, (_, vertex) => vertex)
        .filter((vertex) => isCounted(position.getY(vertex), position.getZ(vertex))).map((vertex) => Math.abs(position.getX(vertex)));
    }));
    const hem = widest(plan.torso, (y) => y < hips);
    const thighs = widest(plan.limbs.filter(({ material }) => material === "denim"), (_, z) => z > plan.rest.thigh_left.z - 0.05);
    expect(hem).toBeGreaterThan(thighs + 0.01);
  });

  test("lifts the jacket with the shoulder on that side only", () => {
    for (const { geometry } of plan.torso) {
      const drawn = geometry.getAttribute("position");
      const moved = geometry.morphAttributes.position![SHOULDER_SHAPE.right]!;
      for (let vertex = 0; vertex < drawn.count; vertex++) {
        if (drawn.getX(vertex) < 0) expect(moved.getY(vertex)).toBe(0);
      }
    }
  });
});
