import * as THREE from "three";

/** Metres of the arm that the picture covers, seen from above with the wrist at 0. Inside is where the thumb is. */
const INSIDE = -0.066;
const OUTSIDE = 0.062;
const FINGERTIPS = -0.11;
const ELBOW = 0.31;
const WIDTH = 256;
const LENGTH = 1024;
/** Nothing is drawn beyond this, so the face and the legs can take their plain skin from there. */
const PLAIN_FROM = 0.054;
const PLAIN_SKIN = { u: 0.985, v: 0.01 };
const NORMAL_STRENGTH = 0.55;

type Point = readonly [across: number, along: number];
type Line = readonly Point[];

const TENDONS: readonly Line[] = [
  [[-0.004, -0.002], [-0.015, -0.022], [-0.027, -0.044]],
  [[-0.001, -0.002], [-0.005, -0.024], [-0.008, -0.048]],
  [[0.002, -0.002], [0.007, -0.02], [0.012, -0.042]],
  [[0.005, 0], [0.017, -0.016], [0.028, -0.034]],
];
const VEINS: readonly Line[] = [
  [[-0.019, -0.046], [-0.017, -0.032], [-0.009, -0.021], [-0.013, -0.006], [-0.018, 0.015], [-0.015, 0.05], [-0.019, 0.09], [-0.012, 0.14], [-0.015, 0.2], [-0.006, 0.27]],
  [[0.002, -0.046], [0.0, -0.033], [-0.009, -0.021]],
  [[0.02, -0.038], [0.019, -0.024], [0.012, -0.012], [0.015, 0.006], [0.009, 0.035], [0.013, 0.075], [0.004, 0.12], [-0.012, 0.14]],
  [[0.0, -0.033], [0.012, -0.012]],
  [[0.013, 0.075], [0.021, 0.12], [0.017, 0.18]],
];
/** The long muscles of the forearm, from the elbow until they turn into tendons. */
const MUSCLES: readonly Line[] = [
  [[-0.024, 0.3], [-0.021, 0.2], [-0.012, 0.11]],
  [[0.004, 0.3], [0.005, 0.2], [0.003, 0.1]],
  [[0.026, 0.3], [0.022, 0.2], [0.012, 0.12]],
];
const FINGERS_ACROSS = [-0.0265, -0.007, 0.012, 0.0295];
const KNUCKLES_ALONG = [-0.041, -0.049, -0.041, -0.029];
const MIDDLE_JOINTS_ALONG = [-0.071, -0.073, -0.064, -0.052];

const bump = (distance: number, width: number) => Math.exp(-((distance / width) ** 2));

function distanceTo(line: Line, across: number, along: number): number {
  let nearest = Infinity;
  for (let index = 1; index < line.length; index++) {
    const [startAcross, startAlong] = line[index - 1]!;
    const [endAcross, endAlong] = line[index]!;
    const [spanAcross, spanAlong] = [endAcross - startAcross, endAlong - startAlong];
    const share = THREE.MathUtils.clamp(
      ((across - startAcross) * spanAcross + (along - startAlong) * spanAlong) / (spanAcross ** 2 + spanAlong ** 2), 0, 1,
    );
    nearest = Math.min(nearest, Math.hypot(across - startAcross - share * spanAcross, along - startAlong - share * spanAlong));
  }
  return nearest;
}

const strongest = (lines: readonly Line[], across: number, along: number, width: number) =>
  lines.reduce((most, line) => Math.max(most, bump(distanceTo(line, across, along), width)), 0);

function creasesAt(across: number, along: number): number {
  let crease = 0;
  FINGERS_ACROSS.forEach((finger, index) => {
    const fromJoint = along - MIDDLE_JOINTS_ALONG[index]!;
    crease = Math.max(crease, bump(across - finger, 0.008) * bump(fromJoint, 0.003) * Math.cos((fromJoint / 0.0024) * Math.PI) ** 2);
  });
  return crease;
}

function rednessAt(across: number, along: number): number {
  return FINGERS_ACROSS.reduce((most, finger, index) => Math.max(
    most,
    bump(across - finger, 0.008) * Math.max(bump(along - KNUCKLES_ALONG[index]!, 0.009), bump(along - MIDDLE_JOINTS_ALONG[index]!, 0.008)),
  ), 0);
}

function textureOf(data: Uint8Array<ArrayBuffer>): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, WIDTH, LENGTH);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function drawSkin(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  /** Millimetres above the plain skin. */
  const height = new Float32Array(WIDTH * LENGTH);
  const shade = new Uint8Array(WIDTH * LENGTH * 4);
  const slope = new Uint8Array(WIDTH * LENGTH * 4);
  for (let y = 0; y < LENGTH; y++) {
    const along = THREE.MathUtils.lerp(FINGERTIPS, ELBOW, y / (LENGTH - 1));
    for (let x = 0; x < WIDTH; x++) {
      const across = THREE.MathUtils.lerp(INSIDE, OUTSIDE, x / (WIDTH - 1));
      const drawn = 1 - THREE.MathUtils.smoothstep(across, PLAIN_FROM - 0.008, PLAIN_FROM);
      const tendon = strongest(TENDONS, across, along, 0.0027) * drawn;
      const vein = strongest(VEINS, across, along, 0.0021) * drawn;
      const muscle = strongest(MUSCLES, across, along, 0.0085) * drawn;
      const crease = creasesAt(across, along) * drawn;
      const redness = rednessAt(across, along) * drawn;
      height[y * WIDTH + x] = tendon * 0.7 + vein * 0.38 + muscle * 2.2 - crease * 0.18;
      const light = 0.93 + tendon * 0.05 + muscle * 0.05 - crease * 0.1;
      shade.set([
        light * (1 - vein * 0.07 + redness * 0.05), light * (1 - vein * 0.01 - redness * 0.09), light * (1 + vein * 0.02 - redness * 0.07), 1,
      ].map((value) => 255 * THREE.MathUtils.clamp(value, 0, 1)), (y * WIDTH + x) * 4);
    }
  }
  const at = (x: number, y: number) =>
    height[THREE.MathUtils.clamp(y, 0, LENGTH - 1) * WIDTH + THREE.MathUtils.clamp(x, 0, WIDTH - 1)]!;
  const acrossStep = (2000 * (OUTSIDE - INSIDE)) / WIDTH;
  const alongStep = (2000 * (ELBOW - FINGERTIPS)) / LENGTH;
  const normal = new THREE.Vector3();
  for (let y = 0; y < LENGTH; y++) {
    for (let x = 0; x < WIDTH; x++) {
      normal.set((at(x - 1, y) - at(x + 1, y)) / acrossStep, (at(x, y - 1) - at(x, y + 1)) / alongStep, NORMAL_STRENGTH).normalize();
      slope.set([normal.x, normal.y, normal.z].map((value) => (value * 0.5 + 0.5) * 255).concat(255), (y * WIDTH + x) * 4);
    }
  }
  const map = textureOf(shade);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: textureOf(slope) };
}

/** Lays the picture of an arm over a hand or forearm from above. Without a wrist the part gets plain skin. */
export function wrapInSkin(part: THREE.BufferGeometry, wrist?: THREE.Vector3): THREE.BufferGeometry {
  const position = part.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let vertex = 0; vertex < position.count; vertex++) {
    const { u, v } = wrist ? {
      u: (Math.abs(position.getX(vertex)) - Math.abs(wrist.x) - INSIDE) / (OUTSIDE - INSIDE),
      v: (position.getZ(vertex) - wrist.z - FINGERTIPS) / (ELBOW - FINGERTIPS),
    } : PLAIN_SKIN;
    uv.set([u, v], vertex * 2);
  }
  part.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return part;
}

let shared: ReturnType<typeof drawSkin> | undefined;

/** Veins, tendons, muscles and creases for bare arms. Every rider shares the two textures. */
export function makeSkin(material: THREE.MeshStandardMaterial): void {
  shared ??= drawSkin();
  material.map = shared.map;
  material.normalMap = shared.normalMap;
}
