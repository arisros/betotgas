import * as THREE from "three";
import { LIMB_CAPSULES, type RiderView } from "../rider/rider-view";
import { WEAR, WEAR_PARAMETERS, wearOf } from "./wear";

/** The box around a bike that the grid covers, in the bike's own frame, and the size of one cell. Metres. */
const LOW = new THREE.Vector3(-0.55, -0.05, -1.25);
const CELL = 0.025;
const COUNT = [44, 64, 100] as const;
const SIZE = new THREE.Vector3(...COUNT).multiplyScalar(CELL);
const BLUR_PASSES = 2;

const PARAMETERS = /* glsl */ `
  uniform highp sampler3D bikeGrid;
  uniform mat4 worldToBike;
  uniform vec4 limbs[${LIMB_CAPSULES * 2}];
  uniform float bodyShade;

  float bikeAt(vec3 place) {
    vec3 cell = (place - vec3(${LOW.toArray().map((value) => value.toFixed(3)).join()})) / vec3(${SIZE.toArray().map((value) => value.toFixed(3)).join()});
    vec3 inside = step(vec3(0.0), cell) * step(cell, vec3(1.0));
    return texture(bikeGrid, cell).r * inside.x * inside.y * inside.z;
  }
  ${WEAR_PARAMETERS}
`;

const SURFACE = /* glsl */ `
  mat3 viewToBike = mat3(worldToBike) * transpose(mat3(viewMatrix));
  vec3 place = (worldToBike * vec4(cameraPosition - vViewPosition * mat3(viewMatrix), 1.0)).xyz;
  vec3 facing = normalize(viewToBike * nonPerturbedNormal);
  float coatLeft = 1.0;
  ${WEAR}
  #include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    material.clearcoat *= bodyShade * coatLeft;
  #endif
`;

const SHADE = /* glsl */ `
  #include <aomap_fragment>
  if (bodyShade > 0.5) {
    vec3 mirrored = normalize(viewToBike * reflect(-geometryViewDir, geometryNormal));

    float hidden = 2.4 * max(bikeAt(place + facing * 0.065) - 0.07, 0.0)
      + 1.7 * bikeAt(place + facing * 0.13) + 1.1 * bikeAt(place + facing * 0.23);
    float open = 1.0 - min(hidden, 0.66);

    for (int index = 0; index < ${LIMB_CAPSULES}; index++) {
      vec4 from = limbs[index * 2];
      vec3 along = limbs[index * 2 + 1].xyz - from.xyz;
      vec3 gap = from.xyz + along * clamp(dot(place - from.xyz, along) / max(dot(along, along), 0.0001), 0.0, 1.0) - place;
      float distance = max(length(gap), 0.001);
      // The limb that this point is on lies behind it, so it does not darken itself.
      float ahead = clamp(0.2 + 0.8 * dot(facing, gap / distance), 0.0, 1.0);
      open *= 1.0 - 0.8 * ahead * min(from.w * from.w / (distance * distance), 1.0);
    }

    float mirrorOpen = min(1.0 - min(2.2 * bikeAt(place + mirrored * 0.16) + 1.6 * bikeAt(place + mirrored * 0.3), 0.85), mix(1.0, open, 0.6));
    // Light that gets into a gap picks up the colour of its walls.
    reflectedLight.indirectDiffuse *= mix(vec3(open), vec3(1.0), 0.3 * diffuseColor.rgb);
    reflectedLight.indirectSpecular *= mirrorOpen * roadsideIn(reflect(-geometryViewDir, geometryNormal) * mat3(viewMatrix), material.roughness);
    #ifdef USE_CLEARCOAT
      clearcoatSpecularIndirect *= mirrorOpen * roadsideIn(reflect(-geometryViewDir, geometryClearcoatNormal) * mat3(viewMatrix), 0.0);
    #endif
    reflectedLight.directDiffuse *= mix(1.0, open, 0.35);
  }
`;

/** By the loaded model, which every copy of the bike is made from. */
const grids = new WeakMap<THREE.Object3D, THREE.Data3DTexture>();
/** Radians the mirrored roadside turns for each metre ridden. */
const ROADSIDE_TURN = 0.35;

/** How much of the space around each place is taken by the bike. */
function gridOf(model: THREE.Object3D, frame: THREE.Object3D): THREE.Data3DTexture {
  const [width, height, depth] = COUNT;
  let cells = new Float32Array(width * height * depth);
  frame.updateMatrixWorld(true);
  const toFrame = frame.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4();
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const [a, b, c] = corners;
  const mark = (x: number, y: number, z: number) => {
    const [column, row, layer] = [Math.floor((x - LOW.x) / CELL), Math.floor((y - LOW.y) / CELL), Math.floor((z - LOW.z) / CELL)];
    if (column < 0 || row < 0 || layer < 0 || column >= width || row >= height || layer >= depth) return;
    cells[(layer * height + row) * width + column] = 1;
  };
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || (node.material as THREE.Material).transparent) return;
    const position = node.geometry.getAttribute("position");
    const index = node.geometry.index;
    matrix.multiplyMatrices(toFrame, node.matrixWorld);
    const total = index ? index.count : position.count;
    for (let first = 0; first < total; first += 3) {
      corners.forEach((corner, at) => corner.fromBufferAttribute(position, index ? index.getX(first + at) : first + at).applyMatrix4(matrix));
      const steps = Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (CELL * 0.7)) || 1;
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const [u, v] = [i / steps, j / steps];
          const w = 1 - u - v;
          mark(a.x * w + b.x * u + c.x * v, a.y * w + b.y * u + c.y * v, a.z * w + b.z * u + c.z * v);
        }
      }
    }
  });
  for (let pass = 0; pass < BLUR_PASSES; pass++) {
    for (const [stride, length] of [[1, width], [width, height], [width * height, depth]] as const) {
      const blurred = new Float32Array(cells.length);
      for (let at = 0; at < cells.length; at++) {
        const along = Math.floor(at / stride) % length;
        blurred[at] = (cells[at]! + (along > 0 ? cells[at - stride]! : 0) + (along < length - 1 ? cells[at + stride]! : 0)) / 3;
      }
      cells = blurred;
    }
  }
  const texture = new THREE.Data3DTexture(Uint8Array.from(cells, (value) => value * 255), width, height, depth);
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Darkens the gaps of a bike, and where the rider and the bike keep the sky from each other. */
export class BodyShade {
  /** The materials made here, which the owner has to dispose of. */
  readonly materials: THREE.Material[] = [];
  /** 1 while it shows. */
  readonly strength = { value: 1 };
  private readonly uniforms;
  private readonly coated: THREE.MeshPhysicalMaterial | undefined;

  /** Call while nothing has moved yet. `frame` holds the bike and the rider, and `own` are materials no other bike has. */
  constructor(
    loaded: THREE.Object3D, model: THREE.Object3D, private readonly frame: THREE.Object3D, private readonly rider: RiderView,
    own: readonly THREE.Material[], tyres: readonly THREE.Material[],
  ) {
    let grid = grids.get(loaded);
    if (!grid) grids.set(loaded, (grid = gridOf(model, frame)));
    this.uniforms = {
      bikeGrid: { value: grid }, worldToBike: { value: new THREE.Matrix4() },
      limbs: { value: new Float32Array(LIMB_CAPSULES * 8) }, bodyShade: this.strength, roadsidePhase: { value: 0 },
    };
    this.coated = own.find((material) => material instanceof THREE.MeshPhysicalMaterial);
    const shaded = new Map<THREE.Material, THREE.Material>();
    frame.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial) || node.material.transparent) return;
      const source = node.material;
      // Rubber is nearly black already, and the road darkens it where it touches.
      if (tyres.includes(source)) return;
      let material = shaded.get(source);
      if (!material) {
        material = this.shade(source, own.includes(source));
        shaded.set(source, material);
      }
      node.material = material;
    });
  }

  /** Call after the bike and the rider have moved. */
  update(): void {
    // At 0 three.js leaves the coat out of the shader, which no uniform can do.
    if (this.coated && this.coated.clearcoat !== this.strength.value) this.coated.clearcoat = this.strength.value;
    if (this.strength.value === 0) return;
    this.frame.updateWorldMatrix(true, false);
    this.uniforms.worldToBike.value.copy(this.frame.matrixWorld).invert();
    const [x, , z] = this.frame.matrixWorld.elements.slice(12) as [number, number, number];
    this.uniforms.roadsidePhase.value = ((x + z) * ROADSIDE_TURN) % (2 * Math.PI);
    this.rider.writeLimbs(this.uniforms.limbs.value);
  }

  private shade(source: THREE.MeshStandardMaterial, isOwn: boolean): THREE.Material {
    const surface = source.onBeforeCompile;
    const surfaceKey = source.customProgramCacheKey();
    const material = isOwn ? source : source.clone();
    if (!isOwn) this.materials.push(material);
    material.onBeforeCompile = (shader, renderer) => {
      surface.call(material, shader, renderer);
      Object.assign(shader.uniforms, this.uniforms, wearOf(material));
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${PARAMETERS}`)
        .replace("#include <lights_physical_fragment>", SURFACE)
        .replace("#include <aomap_fragment>", SHADE);
    };
    material.customProgramCacheKey = () => `body-shade ${surfaceKey}`;
    return material;
  }
}
