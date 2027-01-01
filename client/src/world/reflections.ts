import * as THREE from "three";
import type { Road } from "../sim/road/road";
import { waterLand } from "./water-land";

/** render/reflections.ts draws what is on this layer into the picture that water and wet road mirror. */
export const REFLECTED_LAYER = 5;

/** Metres before the wet stretch from which the road is mirrored, and over which that grows. */
const WET_AHEAD = 90;
const WET_FADE = 30;
const WET_BEHIND = 10;
/** Metres ahead of the bike where the flat surface touches the road, and half the length that gives its slope. */
const TOUCH_AHEAD = 10;
const SLOPE_REACH = 6;
const WET_LOOK = { behind: 5, ahead: 60, every: 10, radius: 6 };
/** Share of the draw distance past which the water has faded into the haze. */
const WATER_SEEN = 0.9;

const picture = { value: null as THREE.Texture | null };
const toPicture = { value: new THREE.Matrix4() };
/** The road is not flat, so only what lies near this surface mirrors. */
const surface = { value: new THREE.Vector4(0, 1, 0, 0) };
const onWater = { value: 0 };
const onRoad = { value: 0 };

export function reflected<T extends THREE.Object3D>(object: T): T {
  object.layers.enable(REFLECTED_LAYER);
  return object;
}

function addReflection(
  shader: THREE.WebGLProgramParametersWithUniforms, amount: { value: number }, code: string,
): void {
  Object.assign(shader.uniforms, { mirrorPicture: picture, toMirrorPicture: toPicture, mirrorSurface: surface, mirrorAmount: amount });
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vMirrored;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMirrored = (modelMatrix * vec4(transformed, 1.0)).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", /* glsl */ `#include <common>
      uniform sampler2D mirrorPicture;
      uniform mat4 toMirrorPicture;
      uniform vec4 mirrorSurface;
      uniform float mirrorAmount;
      varying vec3 vMirrored;
      vec4 mirrored(vec2 shift) {
        vec4 place = toMirrorPicture * vec4(vMirrored, 1.0);
        if (place.w <= 0.0) return vec4(0.0);
        vec2 at = place.xy / place.w + shift;
        vec2 inside = smoothstep(vec2(0.0), vec2(0.04), at) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - at);
        float near = 1.0 - smoothstep(0.3, 1.2, abs(dot(mirrorSurface.xyz, vMirrored) + mirrorSurface.w));
        return vec4(texture2D(mirrorPicture, at).rgb, inside.x * inside.y * near);
      }`)
    .replace("#include <opaque_fragment>", `if (mirrorAmount > 0.0) {\n${code}\n}\n#include <opaque_fragment>`);
}

/** Still water with small ripples: it mirrors more the flatter one looks along it. */
export function reflectOnWater(shader: THREE.WebGLProgramParametersWithUniforms): void {
  addReflection(shader, onWater, /* glsl */ `
    vec2 ripple = vec2(
      sin(vMirrored.x * 0.7 + vMirrored.z * 0.3) + 0.5 * sin(vMirrored.z * 2.1 - vMirrored.x * 0.9),
      sin(vMirrored.z * 0.6 - vMirrored.x * 0.4) + 0.5 * sin(vMirrored.x * 1.9 + vMirrored.z * 1.1));
    vec4 image = mirrored(ripple * vec2(0.003, 0.007) / (1.0 + 0.01 * length(vViewPosition)));
    float grazing = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
    outgoingLight = mix(outgoingLight, image.rgb, image.a * mirrorAmount * mix(0.4, 0.92, grazing));
  `);
}

/** Clear in the puddles and faint on the damp tarmac between them. Goes with the puddle maps, and off with them. */
export function reflectOnRoad(shader: THREE.WebGLProgramParametersWithUniforms): void {
  addReflection(shader, onRoad, /* glsl */ `
    float puddle = 1.0 - smoothstep(0.05, 0.3, roughnessFactor);
    vec4 image = mirrored((normal - nonPerturbedNormal).xy * 0.04);
    float grazing = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
    float share = mix(0.06, 1.0, puddle) * mix(0.18, 0.85, grazing);
    outgoingLight = mix(outgoingLight, image.rgb, image.a * mirrorAmount * surfaceDetail * share);
  `);
}

/** Says which flat surface is in view: the wet road before the lake, as it is nearer. */
export class Reflector {
  private s = 0;
  private kind: "road" | "water" = "road";
  private waterBoxes: THREE.Box3[] | null = null;
  private readonly plane = new THREE.Plane();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), WET_LOOK.radius);

  constructor(private readonly road: Road, private readonly water: THREE.Object3D) {}

  at(s: number): void {
    this.s = s;
  }

  planeFor(view: THREE.PerspectiveCamera): THREE.Plane | null {
    this.eye.setFromMatrixPosition(view.matrixWorld);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    const plane = this.wetRoad() ?? this.lake(view.far);
    if (plane) surface.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    return plane;
  }

  show(image: THREE.Texture | null, matrix: THREE.Matrix4): void {
    picture.value = image;
    toPicture.value.copy(matrix);
    const { start } = this.road.route.wetZone;
    onWater.value = image && this.kind === "water" ? 1 : 0;
    onRoad.value = image && this.kind === "road" ? THREE.MathUtils.smoothstep(this.s, start - WET_AHEAD, start - WET_AHEAD + WET_FADE) : 0;
  }

  private wetRoad(): THREE.Plane | null {
    const { road, s, sphere } = this;
    const { start, end } = road.route.wetZone;
    if (s < start - WET_AHEAD || s > end + WET_BEHIND) return null;
    const last = Math.min(end, s + WET_LOOK.ahead);
    let isSeen = false;
    for (let at = Math.max(start, s - WET_LOOK.behind); !isSeen && at <= last; at += WET_LOOK.every) {
      const { x, y, z } = road.toWorld(at, 0);
      sphere.center.set(x, y, z);
      isSeen = this.frustum.intersectsSphere(sphere);
    }
    if (!isSeen) return null;
    const touch = THREE.MathUtils.clamp(s + TOUCH_AHEAD, start, end);
    const point = (along: number, d: number) => {
      const { x, y, z } = road.toWorld(along, d);
      return new THREE.Vector3(x, y, z);
    };
    const middle = point(touch, 0);
    const across = point(touch, 1).sub(middle);
    const along = point(touch + SLOPE_REACH, 0).sub(point(touch - SLOPE_REACH, 0));
    const normal = across.cross(along).normalize();
    if (normal.y < 0) normal.negate();
    this.kind = "road";
    return this.plane.setFromNormalAndCoplanarPoint(normal, middle);
  }

  private lake(far: number): THREE.Plane | null {
    const land = waterLand(this.road);
    if (!land || this.eye.y <= land.level) return null;
    if (!this.waterBoxes) {
      const boxes: THREE.Box3[] = [];
      this.water.traverse((object) => {
        if (object.userData.isWater) boxes.push(new THREE.Box3().setFromObject(object));
      });
      this.waterBoxes = boxes;
    }
    const isSeen = this.waterBoxes.some((box) => box.distanceToPoint(this.eye) < far * WATER_SEEN && this.frustum.intersectsBox(box));
    if (!isSeen) return null;
    this.kind = "water";
    this.plane.normal.set(0, 1, 0);
    this.plane.constant = -land.level;
    return this.plane;
  }
}
