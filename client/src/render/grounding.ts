import * as THREE from "three";
import { ROAD_SHADE, ROAD_SHADE_PARAMETERS, RoadShade, roadShadeUniforms } from "./road-shade";

/**
 * What an object puts in `userData.grounding` to keep the light of the sky from under it. Its origin is on the
 * road and its length runs along Z, with the front at -Z. Other areas write the same fields without importing this, and an
 * InstancedMesh counts once for each instance.
 */
export interface GroundingSpec {
  /** Metres from the middle to the side and to the end. */
  halfWidth: number;
  halfLength: number;
  /** Metres from the middle to where the tyres or feet touch the road. */
  touchX: number;
  touchZ: number;
  /** How much of the light under the body is lost, from 0 to 1. */
  darkness: number;
  /** Metres that the front is off the road, as in a wheelie. */
  frontLift?: number;
}

const MOST_GROUNDED = 6;
const FLOATS = 12;
const REACH = 45;
const FADE_FROM = 30;
const FRAMES_BETWEEN_LOOKS = 30;
/** Only a shadow map that reaches this far is worth drawing trees into. */
const TREE_SHADOW_REACH = 20;

/** Typed arrays and plain objects are shared by every material, because three.js copies only its own classes. */
const grounded = new Float32Array(MOST_GROUNDED * FLOATS);
const groundedCount = { x: 0, y: 0 };

const PARAMETERS = /* glsl */ `
  uniform vec4 grounded[${MOST_GROUNDED * 3}];
  uniform vec2 groundedCount;
`;

const OCCLUSION = /* glsl */ `
  #if defined(LAMBERT) || defined(STANDARD)
  if (groundedCount.x > 0.5) {
    vec3 groundPlace = cameraPosition - vViewPosition * mat3(viewMatrix);
    float skyLeft = 1.0;
    float sunLeft = 1.0;
    for (int index = 0; index < ${MOST_GROUNDED}; index++) {
      if (float(index) >= groundedCount.x) break;
      vec4 middle = grounded[index * 3];
      vec3 from = groundPlace - middle.xyz;
      vec4 size = grounded[index * 3 + 1];
      float reach = length(size.xy) + 0.5;
      if (dot(from.xz, from.xz) > reach * reach) continue;
      vec4 turn = grounded[index * 3 + 2];
      float along = dot(from.xz, turn.xy);
      float above = from.y - turn.z * along;
      vec2 local = abs(vec2(dot(from.xz, vec2(turn.y, -turn.x)), along));

      // A raised front lets the light back in from that end.
      float raised = middle.w * smoothstep(-size.y, size.y, -along);
      vec2 past = local - size.xy;
      float outside = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0);
      float body = (1.0 - smoothstep(-0.3, 0.45, outside)) * (1.0 - smoothstep(0.05, 0.6, above)) * exp(-raised * 2.5);
      skyLeft *= 1.0 - body * turn.w;

      vec2 tread = (local - size.zw) / (size.z > 0.3 ? vec2(0.17, 0.24) : vec2(0.13, 0.24));
      float touch = exp(-dot(tread, tread)) * (1.0 - smoothstep(0.0, 0.14, above)) * min(turn.w * 1.5, 1.0);
      touch *= along < 0.0 ? exp(-middle.w * 14.0) : 1.0;
      skyLeft *= 1.0 - 0.85 * touch;
      sunLeft *= 1.0 - 0.75 * touch;
    }
    reflectedLight.indirectDiffuse *= skyLeft;
    reflectedLight.indirectSpecular *= skyLeft;
    reflectedLight.directDiffuse *= sunLeft;
    reflectedLight.directSpecular *= sunLeft;
  }
  #endif
`;

const HARD_SHADOW_EDGE = "return mix( 1.0, shadow, shadowIntensity );";
const SOFT_SHADOW_EDGE = /* glsl */ `
  vec2 fromMiddle = abs(shadowCoord.xy - 0.5) * 2.0;
  shadow = mix(shadow, 1.0, smoothstep(0.8, 1.0, max(fromMiddle.x, fromMiddle.y)));
  ${HARD_SHADOW_EDGE}
`;

/** Call before the first material is compiled. */
export function addGroundingToShaders(): void {
  const { ShaderChunk, ShaderLib } = THREE;
  if (ShaderChunk.lights_pars_begin.includes("groundedCount")) return;
  for (const { uniforms } of [ShaderLib.lambert, ShaderLib.standard, ShaderLib.physical]) {
    Object.assign(uniforms, { grounded: { value: grounded }, groundedCount: { value: groundedCount }, ...roadShadeUniforms });
  }
  ShaderChunk.lights_pars_begin = PARAMETERS + ROAD_SHADE_PARAMETERS + ShaderChunk.lights_pars_begin;
  ShaderChunk.aomap_fragment += OCCLUSION + ROAD_SHADE;
  ShaderChunk.shadowmap_pars_fragment = ShaderChunk.shadowmap_pars_fragment.replace(HARD_SHADOW_EDGE, SOFT_SHADOW_EDGE);
}

interface Found {
  spec: GroundingSpec | null;
  matrix: THREE.Matrix4;
  distance: number;
}

/** Darkens the road and the low parts of whatever stands on it, and lets bikes, traffic and trees shade each other. */
export class Grounding {
  private isOn = true;
  private shadowReach = 0;
  private sunlit = 0;
  private readonly roadShade = new RoadShade();
  private sources: THREE.Object3D[] = [];
  private framesUntilLook = 0;
  private thingsSeen = -1;
  /** The nearest ones first. They are used again for every picture, so a ride leaves no garbage. */
  private readonly nearest: Found[] = Array.from({ length: MOST_GROUNDED }, () => ({ spec: null, matrix: new THREE.Matrix4(), distance: Infinity }));
  private readonly instance = new THREE.Matrix4();
  private readonly place = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {}

  setOn(isOn: boolean): void {
    this.isOn = isOn;
    this.framesUntilLook = 0;
  }

  setShadowReach(metres: number): void {
    this.shadowReach = metres;
    this.framesUntilLook = 0;
  }

  /** How dark the cast shadows are, or 0 when none are drawn. */
  setSunlit(sunlit: number): void {
    this.sunlit = sunlit;
  }

  /** Call when everything has its place for this picture. */
  gather(camera: THREE.Camera): void {
    this.look();
    groundedCount.x = 0;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const hasShadows = this.shadowReach > 0;
    const hasTreeShadows = this.isOn && this.shadowReach >= TREE_SHADOW_REACH;
    this.roadShade.update(this.eye, hasShadows ? this.sunlit : 0, hasTreeShadows ? this.shadowReach : 0);
    if (!this.isOn) return;
    for (const source of this.sources) {
      if (!this.isShown(source)) continue;
      const spec = source.userData.grounding as GroundingSpec;
      if (source instanceof THREE.InstancedMesh) {
        for (let index = 0; index < source.count; index++) {
          source.getMatrixAt(index, this.instance);
          this.consider(spec, this.place.multiplyMatrices(source.matrixWorld, this.instance));
        }
      } else this.consider(spec, source.matrixWorld);
    }
    for (let index = 0; index < groundedCount.x; index++) this.write(this.nearest[index]!, index * FLOATS);
  }

  private consider(spec: GroundingSpec, matrix: THREE.Matrix4): void {
    const { nearest, eye } = this;
    const { elements } = matrix;
    const distance = Math.hypot(elements[12]! - eye.x, elements[13]! - eye.y, elements[14]! - eye.z);
    if (!(distance < REACH)) return;
    const isFull = groundedCount.x === MOST_GROUNDED;
    if (isFull && distance >= nearest[MOST_GROUNDED - 1]!.distance) return;
    let index = isFull ? MOST_GROUNDED - 1 : groundedCount.x++;
    const entry = nearest[index]!;
    for (; index > 0 && nearest[index - 1]!.distance > distance; index--) nearest[index] = nearest[index - 1]!;
    nearest[index] = entry;
    entry.spec = spec;
    entry.matrix.copy(matrix);
    entry.distance = distance;
  }

  private write({ spec, matrix: { elements }, distance }: Found, at: number): void {
    if (!spec) return;
    const flat = Math.hypot(elements[8]!, elements[10]!) || 1;
    grounded[at] = elements[12]!;
    grounded[at + 1] = elements[13]!;
    grounded[at + 2] = elements[14]!;
    grounded[at + 3] = spec.frontLift ?? 0;
    grounded[at + 4] = spec.halfWidth;
    grounded[at + 5] = spec.halfLength;
    grounded[at + 6] = spec.touchX;
    grounded[at + 7] = spec.touchZ;
    grounded[at + 8] = elements[8]! / flat;
    grounded[at + 9] = elements[10]! / flat;
    grounded[at + 10] = elements[9]! / flat;
    grounded[at + 11] = spec.darkness * (1 - THREE.MathUtils.smoothstep(distance, FADE_FROM, REACH));
  }

  private look(): void {
    const things = this.scene.children.length;
    if (things === this.thingsSeen && this.framesUntilLook-- > 0) return;
    this.thingsSeen = things;
    this.framesUntilLook = FRAMES_BETWEEN_LOOKS;
    this.sources = [];
    const hasTreeShadows = this.isOn && this.shadowReach >= TREE_SHADOW_REACH;
    const trees: THREE.InstancedMesh[] = [];
    this.scene.traverse((object) => {
      const { grounding, takesShadow, isSoftBlob, shadesRoad, plainMaterial, glossyMaterial, bodyShade } = object.userData;
      if (bodyShade) bodyShade.value = this.isOn ? 1 : 0;
      if (grounding) this.sources.push(object);
      if (takesShadow) object.traverse((part) => (part.receiveShadow = this.isOn));
      // The layer, because whoever owns the blob decides whether it is visible.
      if (isSoftBlob) object.layers.mask = this.isOn ? 0 : 1;
      if (shadesRoad) {
        object.castShadow = hasTreeShadows;
        trees.push(object as THREE.InstancedMesh);
      }
      if (glossyMaterial) (object as THREE.Mesh).material = this.isOn ? glossyMaterial : plainMaterial;
    });
    this.roadShade.setCasters(trees);
  }

  private isShown(object: THREE.Object3D): boolean {
    for (let at: THREE.Object3D | null = object; at; at = at.parent) if (!at.visible) return false;
    return true;
  }
}
