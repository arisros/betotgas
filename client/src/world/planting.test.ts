import * as THREE from "three";
import { beforeAll, expect, test, vi } from "vitest";
import { BARRIER_OFFSET, createRoad, LANE_CENTER } from "../sim/road/road";
import type { RouteSpec } from "../sim/road/route";
import { createPlants } from "./foliage";
import { drawSideView } from "./impostors";
import { createStretch, plantRoadside } from "./planting";
import type { Terrain } from "./terrain";

const route = (segments: RouteSpec["segments"]): RouteSpec => ({
  id: "test", name: "Test", startHeight: 0, segments, slope: { average: 0, waves: [] },
  speedBumps: [], wetZone: { start: 0, end: 0 }, stops: [], banks: [{ start: 0, left: "valley", right: "valley" }],
});
const flat = { heightAt: () => 0, distanceToRoad: () => Infinity } as unknown as Terrain;
const straight = createRoad(route([[200, 0]]));
const triangles = (geometry: THREE.BufferGeometry) => geometry.getAttribute("position").count / 3;

/** The nearest version of every plant, with its place in the world. */
function plantsOn(road: ReturnType<typeof createRoad>) {
  const planted = plantRoadside(road, flat);
  planted.updateMatrixWorld(true);
  return (planted.children as THREE.LOD[]).flatMap((stretch) => {
    const near = stretch.levels[0]!.object as THREE.InstancedMesh;
    return Array.from({ length: near.count }, (_, index) => {
      const matrix = new THREE.Matrix4();
      near.getMatrixAt(index, matrix);
      return { geometry: near.geometry, matrix: matrix.premultiply(near.matrixWorld) };
    });
  });
}

beforeAll(() => {
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => name === "getImageData"
      ? (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) })
      : () => undefined,
    set: () => true,
  });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
});

test("every rider sees the same plants", () => {
  const places = () => plantsOn(straight).map(({ matrix }) => matrix.elements);
  expect(places()).toEqual(places());
});

test("a distant version has the same size and less than half the triangles", () => {
  for (const [kind, { geometry, far }] of Object.entries(createPlants())) {
    if (!far) continue;
    expect(triangles(far.geometry), kind).toBeLessThan(triangles(geometry) / 2);
    const [near, distant] = [geometry, far.geometry].map((shape) =>
      new THREE.Box3().setFromBufferAttribute(shape.getAttribute("position") as THREE.BufferAttribute));
    expect(near!.max.distanceTo(distant!.max), kind).toBeLessThan(0.3);
    expect(near!.min.distanceTo(distant!.min), kind).toBeLessThan(0.3);
  }
});

test("no leaf hangs over the rail", () => {
  const point = new THREE.Vector3();
  let nearest = Infinity;
  const alongRoute = plantsOn(straight).filter(({ matrix }) => Math.abs(matrix.elements[14]! + 100) < 150);
  for (const { geometry, matrix } of alongRoute) {
    const position = geometry.getAttribute("position");
    for (let index = 0; index < position.count; index++) {
      nearest = Math.min(nearest, Math.abs(point.fromBufferAttribute(position, index).applyMatrix4(matrix).x));
    }
  }
  expect(nearest).toBeGreaterThan(BARRIER_OFFSET);
});

test.each([-24, 24])("only low plants grow where a rider looks through a bend with a radius of %i m", (radius) => {
  const bend = createRoad(route([[60, 0], [45, radius], [60, 0]]));
  const [eye, ahead] = [64, 101].map((s) => {
    const { x, z } = bend.toWorld(s, LANE_CENTER);
    return new THREE.Vector3(x, 0, z);
  });
  const view = new THREE.Line3(eye, ahead);
  const closest = new THREE.Vector3();
  for (const { geometry, matrix } of plantsOn(bend)) {
    const height = geometry.boundingBox!.max.y * matrix.getMaxScaleOnAxis();
    if (height < 1.2) continue;
    const foot = new THREE.Vector3().setFromMatrixPosition(matrix).setY(0);
    expect(view.closestPointToPoint(foot, true, closest).distanceTo(foot)).toBeGreaterThan(0.5);
  }
});

test("the ends of the route are not crowded", () => {
  const plants = plantsOn(createRoad(route([[150, 0]])));
  const between = (from: number, to: number) =>
    plants.filter(({ matrix }) => -matrix.elements[14]! > from && -matrix.elements[14]! <= to).length;
  expect(between(140, 151)).toBeLessThan(between(120, 130) * 1.5);
});

test("rows of tea leave little room for other plants", () => {
  const amongTea = createRoad({ ...straight.route, tea: [{ start: straight.start, end: straight.end }] });
  expect(plantsOn(amongTea).length).toBeLessThan(plantsOn(straight).length * 0.35);
});

test.each([
  ["lowland", ["bamboo", "banana", "palm", "taro"]],
  ["highland", ["bamboo", "pine", "taro"]],
  ["mountain", ["pine"]],
] as const)("the %s has its own plants", (climate, expected) => {
  const plants = createPlants();
  const heights = new Set(plantsOn(createRoad({ ...straight.route, climate })).map(({ geometry }) => geometry.boundingBox!.max.y));
  const growing = (["bamboo", "banana", "palm", "pine", "taro"] as const).filter((kind) => {
    const { geometry } = plants[kind];
    geometry.computeBoundingBox();
    return heights.has(geometry.boundingBox!.max.y);
  });
  expect(growing).toEqual(expected);
});

/** The shader a material compiles to, and the values it is given. */
function compiled(material: THREE.Material) {
  const shader = {
    uniforms: {} as Record<string, { value: THREE.Vector2 }>,
    vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  };
  material.onBeforeCompile(shader as never, undefined as never);
  return shader;
}

/** One stretch holding a single plant at the origin. */
function lonely(kind: "tree" | "grass") {
  const stretch = createStretch(createPlants()[kind], new THREE.Vector3(), [new THREE.Matrix4()], [new THREE.Color()]);
  stretch.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera();
  return {
    levels: stretch.levels.map(({ object }) => object as THREE.InstancedMesh),
    shownAt(metres: number) {
      camera.position.set(0, 0, metres);
      camera.updateMatrixWorld();
      stretch.update(camera);
      return stretch.levels.map(({ object }) => object.visible);
    },
  };
}

test("a version fades in over the same distances as the finer one fades out, with the same shader", () => {
  const shaders = lonely("tree").levels.map(({ material }) => compiled(material as THREE.Material));
  expect(shaders).toHaveLength(3);
  for (const [index, coarser] of shaders.slice(1).entries()) {
    const finer = shaders[index]!;
    expect(coarser.uniforms.fadeEnter!.value).toEqual(finer.uniforms.fadeLeave!.value);
    expect(coarser.vertexShader).toBe(finer.vertexShader);
    expect(coarser.fragmentShader).toBe(finer.fragmentShader);
  }
});

test("only the versions that some plant needs are drawn, both of them while it changes", () => {
  const tree = lonely("tree");
  expect(tree.shownAt(10)).toEqual([true, false, false]);
  expect(tree.shownAt(67)).toEqual([true, true, false]);
  expect(tree.shownAt(100)).toEqual([false, true, true]);
  expect(tree.shownAt(200)).toEqual([false, false, true]);
  expect(lonely("grass").shownAt(90)).toEqual([false]);
});

test("a distant tree is two crossed cards as big as the tree", () => {
  for (const [kind, { geometry, impostor }] of Object.entries(createPlants())) {
    if (!impostor) continue;
    expect(triangles(impostor.geometry), kind).toBe(4);
    const [near, cards] = [geometry, impostor.geometry].map((shape) =>
      new THREE.Box3().setFromBufferAttribute(shape.getAttribute("position") as THREE.BufferAttribute));
    expect(cards!.max.y, kind).toBeCloseTo(near!.max.y);
    expect(cards!.max.x, kind).toBeGreaterThanOrEqual(near!.max.x - 1e-6);
  }
});

test("the picture of a plant shows its triangles and is clear around them", () => {
  const leaf = new THREE.BufferGeometry();
  const attribute = (size: number, values: number[]) => new THREE.Float32BufferAttribute(values, size);
  leaf.setAttribute("position", attribute(3, [0, 0, 0, 1, 0, 0, 0, 1, 0]));
  leaf.setAttribute("uv", attribute(2, [0, 0, 1, 0, 0, 1]));
  leaf.setAttribute("color", attribute(3, [0, 1, 0, 0, 1, 0, 0, 1, 0]));
  leaf.setAttribute("thin", attribute(1, [1, 1, 1]));
  const white = { data: new Uint8ClampedArray([255, 255, 255, 255]), width: 1, height: 1 };
  const { data } = drawSideView(leaf, white, new THREE.Box2(new THREE.Vector2(0, 0), new THREE.Vector2(1, 1)), 4, 0.5);
  const pixel = (column: number, row: number) => [...data.slice((row * 4 + column) * 4, (row * 4 + column) * 4 + 4)];
  expect(pixel(0, 3)).toEqual([0, 255, 0, 255]);
  expect(pixel(3, 0)[3]).toBe(0);
});
