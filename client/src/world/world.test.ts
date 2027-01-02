import * as THREE from "three";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ROUTES } from "../content/catalog";
import type { Models } from "../content/models";
import { SIGNAL_CYCLE, lightAt } from "../sim/traffic/lights";
import { createRoad } from "../sim/road/road";
import { World } from "./world";

const road = createRoad(ROUTES.all.find((route) => route.id === "batu")!);

/** A canvas that takes every call, as nothing here looks at the pictures. */
const context: unknown = new Proxy(() => context, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : context),
  set: () => true,
});
const model = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
const models = new Proxy({}, {
  get: (_, key) => {
    if (key === "parkedBikes") return [model()];
    if (key === "buildings" || key === "stalls" || key === "trees") return { get: model };
    return model();
  },
}) as Models;

/** A moment at which the main road has just turned red. */
function startOfRed(): number {
  for (let seconds = SIGNAL_CYCLE; ; seconds += 0.5) {
    if (lightAt(seconds - 0.5) !== "red" && lightAt(seconds) === "red") return seconds * 1000;
  }
}

/** Building a whole world takes seconds, more when other tests run beside it. */
const BUILDING = 30_000;

beforeEach(() => {
  vi.stubGlobal("Image", class {});
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the vehicles that cross on red move on screen in a settled world", () => {
  const world = new World(road, models);
  const scene = new THREE.Scene().add(world.root);
  const cars = world.root.getObjectByName("cross-traffic")!.children;
  const view = {
    camera: new THREE.Vector3(), drawDistance: 340, rearWheel: new THREE.Vector3(), rubs: [], s: 0, speed: 0,
  };
  const run = (from: number, seconds: number) => {
    for (let step = 0; step <= seconds * 10; step++) {
      vi.setSystemTime(from + step * 100);
      world.update(view, 0.1);
      scene.updateMatrixWorld();
    }
  };
  const red = startOfRed();
  run(red, 1);
  const before = cars.map((car) => car.matrixWorld.clone());
  run(red + 1000, 4);

  expect(cars).toHaveLength(2);
  cars.forEach((car, index) => {
    const moved = new THREE.Vector3().setFromMatrixPosition(car.matrixWorld)
      .distanceTo(new THREE.Vector3().setFromMatrixPosition(before[index]!));
    expect(moved).toBeGreaterThan(10);
  });
}, BUILDING);

test("children run round the fountain, outside the still scenery and on its ground", () => {
  const world = new World(road, models);
  const playground = world.root.getObjectByName("playground") as THREE.Mesh;
  const scene = new THREE.Scene().add(world.root);
  const view = {
    camera: new THREE.Vector3(), drawDistance: 340, rearWheel: new THREE.Vector3(), rubs: [], s: 0, speed: 0,
  };
  scene.updateMatrixWorld();
  const before = playground.matrixWorld.clone();
  world.update(view, 1);
  scene.updateMatrixWorld();

  expect(playground.parent).toBe(world.root);
  expect(playground.matrixWorld.equals(before)).toBe(false);
  const position = playground.geometry.getAttribute("position");
  for (let corner = 0; corner < position.count; corner += 7) {
    const at = new THREE.Vector3().fromBufferAttribute(position, corner).applyMatrix4(playground.matrixWorld);
    expect(at.y - world.groundHeight(at.x, at.z)).toBeGreaterThan(-0.2);
  }
}, BUILDING);

test("the lamps still change colour in a settled world", () => {
  const world = new World(road, models);
  const lamps: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  world.root.traverse((object) => {
    if (object instanceof THREE.Mesh && object.geometry.type === "BufferGeometry" &&
      object.material instanceof THREE.MeshBasicMaterial && !object.material.vertexColors && object.material.fog &&
      object.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) lamps.push(object as never);
  });
  const colours = (milliseconds: number) => {
    vi.setSystemTime(milliseconds);
    return lamps.map((lamp) => {
      (lamp.onBeforeRender as () => void)();
      return lamp.material.color.getHex();
    });
  };

  expect(lamps).toHaveLength(3);
  const red = startOfRed();
  expect(colours(red)).not.toEqual(colours(red - 500));
}, BUILDING);
