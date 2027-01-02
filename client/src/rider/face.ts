import * as THREE from "three";
import { BARE_SKIN } from "../content/rider-look";

const SIZE = 512;
/** The head is almost round around this point, in metres behind its joint. */
const MIDDLE = -0.035;
const RADIUS = 0.078;
const LOWEST = -0.19;
const HIGHEST = 0.125;
/** Nobody sees the top of a head under a helmet, so the picture of an ear lies there. */
const EAR = { back: 0.004, up: -0.029, pictureAround: 0.03, pictureUp: 0.093 };
const ABOVE_HEAD = 0.061;
/** The head of the model looks down a little. */
const TILT = THREE.MathUtils.degToRad(4);

type Color = readonly [number, number, number];
const SKIN = new THREE.Color(BARE_SKIN);
const HAIR: Color =[0.028, 0.022, 0.019];
const EYE_WHITE: Color = [0.6, 0.55, 0.5];
const IRIS: Color = [0.05, 0.024, 0.013];
const SHADOW: Color = [0.16, 0.075, 0.045];

interface Look {
  lips: Color;
  stubble: number;
  browThickness: number;
  lashes: number;
}

const LOOKS: Record<"male" | "female", Look> = {
  male: { lips: [0.27, 0.095, 0.075], stubble: 0.3, browThickness: 0.0042, lashes: 0.0011 },
  female: { lips: [0.42, 0.11, 0.1], stubble: 0, browThickness: 0.0029, lashes: 0.0017 },
};

/** Lays the picture of a face around a head. Both halves share it, so nothing shows a seam. */
export function wrapInFace(part: THREE.BufferGeometry, joint: THREE.Vector3, scale: number, isEars: boolean): THREE.BufferGeometry {
  const position = part.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let vertex = 0; vertex < position.count; vertex++) {
    const across = (position.getX(vertex) - joint.x) / scale;
    const up = (position.getY(vertex) - joint.y) / scale;
    const back = (position.getZ(vertex) - joint.z) / scale;
    const behind = back * Math.cos(TILT) + up * Math.sin(TILT);
    const height = up * Math.cos(TILT) - back * Math.sin(TILT);
    const turn = isEars ? (behind - EAR.back + EAR.pictureAround) / RADIUS : Math.abs(Math.atan2(across, MIDDLE - behind));
    const level = isEars ? height - EAR.up + EAR.pictureUp : height;
    uv.set([turn / Math.PI, (level - LOWEST) / (HIGHEST - LOWEST)], vertex * 2);
  }
  part.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return part;
}

/** Metres of hair that one picture of strands covers. */
const STRANDS_COVER = { across: 0.22, down: 0.3 };

/** Lets the strands run down along the hair. */
export function wrapInHair(part: THREE.BufferGeometry, joint: THREE.Vector3): THREE.BufferGeometry {
  const position = part.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let vertex = 0; vertex < position.count; vertex++) {
    const across = position.getX(vertex) + 0.25 * position.getZ(vertex);
    uv.set([across / STRANDS_COVER.across, (position.getY(vertex) - joint.y) / STRANDS_COVER.down], vertex * 2);
  }
  part.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return part;
}

function hash(x: number, y: number): number {
  const mixed = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 2 ** 32;
}

function noise(x: number, y: number): number {
  const [left, low] = [Math.floor(x), Math.floor(y)];
  const [shareX, shareY] = [THREE.MathUtils.smoothstep(x - left, 0, 1), THREE.MathUtils.smoothstep(y - low, 0, 1)];
  const near = THREE.MathUtils.lerp(hash(left, low), hash(left + 1, low), shareX);
  const far = THREE.MathUtils.lerp(hash(left, low + 1), hash(left + 1, low + 1), shareX);
  return THREE.MathUtils.lerp(near, far, shareY);
}

const { smoothstep } = THREE.MathUtils;
const spot = (x: number, z: number, atX: number, atZ: number, width: number, height: number) =>
  Math.exp(-(((x - atX) / width) ** 2) - ((z - atZ) / height) ** 2);
/** 1 inside an edge and 0 outside, over the width of about two pixels. */
const within = (distance: number, blur = 0.0005) => smoothstep(distance, -blur, blur);

/** How low the hair grows, from the forehead past the temples and in front of the ears to the nape. */
const HAIRLINE: readonly (readonly [degrees: number, height: number])[] = [
  [0, 0.05], [68, 0.046], [80, 0.008], [90, 0.002], [96, -0.036], [106, -0.036], [112, -0.03], [122, -0.045], [136, -0.082], [180, -0.088],
];

function hairAt(degrees: number, z: number): number {
  const next = HAIRLINE.findIndex(([turn]) => turn >= degrees);
  const [[fromTurn, from], [toTurn, to]] = [HAIRLINE[Math.max(next - 1, 0)]!, HAIRLINE[Math.max(next, 1)]!];
  const line = THREE.MathUtils.lerp(from, to, smoothstep(degrees, fromTurn, toTurn));
  const hairs = (noise(degrees * 1.7, z * 50) - 0.5) * 0.011;
  const fade = THREE.MathUtils.lerp(0.007, 0.024, smoothstep(degrees, 118, 140));
  return smoothstep(z + hairs, line - fade, line + 0.009);
}

/** Writes a colour, and in `w` how much of it is skin that takes the rider's own tone. */
function paintAt(color: THREE.Vector4, x: number, z: number, degrees: number, look: Look): void {
  const mix = (to: Color, share: number) => {
    color.x += (to[0] - color.x) * share;
    color.y += (to[1] - color.y) * share;
    color.z += (to[2] - color.z) * share;
  };
  const cover = (to: Color, share: number) => {
    const skinLight = color.w * (1 - share) * color.y;
    mix(to, share);
    color.w = Math.min(skinLight / color.y, 1);
  };
  const light = 0.93 + 0.08 * noise(degrees * 0.22, z * 90) + 0.07 * (noise(degrees * 2.6, z * 1100) - 0.5);
  color.set(SKIN.r * light, SKIN.g * light, SKIN.b * light, 1);
  if (z > ABOVE_HEAD) {
    const [back, up] = [RADIUS * THREE.MathUtils.degToRad(degrees) - EAR.pictureAround, z - EAR.pictureUp];
    const fromMiddle = Math.hypot(back / 0.0172, up / 0.0305);
    mix([0.52, 0.24, 0.165], 0.5 * smoothstep(fromMiddle, 0.7, 1.05));
    mix(SHADOW, 0.6 * Math.exp(-(((fromMiddle - 0.75) / 0.075) ** 2)) * smoothstep(up, -0.014, -0.002));
    mix(SHADOW, 0.6 * (1 - smoothstep(Math.hypot((back + 0.001) / 0.0085, (up + 0.003) / 0.0135), 0.5, 1.1)));
    mix(SHADOW, 0.75 * spot(back, up, -0.0035, -0.005, 0.0035, 0.0045));
    return;
  }

  const blood = 0.5 * spot(x, z, 0.043, -0.045, 0.018, 0.016) + 0.55 * spot(x, z, 0, -0.048, 0.013, 0.01) + 0.35 * spot(x, z, 0, -0.112, 0.016, 0.01);
  color.x *= 1 + 0.07 * blood;
  color.y *= 1 - 0.13 * blood;
  color.z *= 1 - 0.13 * blood;
  const shine = 1 + 0.08 * spot(x, z, 0, 0.032, 0.035, 0.016) + 0.07 * spot(x, z, 0, -0.022, 0.005, 0.018);
  color.set(color.x * shine, color.y * shine, color.z * shine, 1);
  mix(SHADOW, 0.34 * spot(x, z, 0.019, -0.006, 0.008, 0.01) + 0.2 * spot(x, z, 0.033, -0.0175, 0.014, 0.0045));
  mix(SHADOW, 0.4 * spot(x, z, 0, -0.0955, 0.016, 0.0035) + 0.3 * spot(x, z, 0.011, -0.0615, 0.009, 0.0025));
  const fold = Math.abs(x - (0.0185 + 0.34 * Math.max(-0.05 - z, 0)));
  mix(SHADOW, 0.2 * Math.exp(-((fold / 0.002) ** 2)) * smoothstep(z, -0.082, -0.07) * (1 - smoothstep(z, -0.056, -0.048)));
  mix(SHADOW, 0.5 * (1 - smoothstep(z, -0.15, -0.126)));
  mix(SHADOW, 0.9 * within(1 - Math.hypot((x - 0.0078) / 0.0044, (z + 0.0585) / 0.0022), 0.35));

  const jaw = Math.max(
    (1 - smoothstep(z - 0.00042 * degrees, -0.118, -0.084)) * smoothstep(z, -0.15, -0.124) * (1 - smoothstep(degrees, 80, 112)),
    spot(x, z, 0.008, -0.069, 0.017, 0.005), spot(x, z, 0, -0.104, 0.011, 0.01),
  );
  cover(HAIR, look.stubble * jaw * (0.35 + 0.65 * noise(degrees * 2.9, z * 1500)));

  const alongLips = Math.min(Math.abs(x) / 0.0245, 1);
  const seam = -0.0812 + 0.0012 * alongLips ** 2 - 0.0007 * spot(x, 0, 0, 0, 0.005, 1);
  const top = seam + 0.0066 * (1 - alongLips ** 1.7) - 0.0013 * spot(x, 0, 0, 0, 0.0028, 1);
  const bottom = seam - 0.0088 * (1 - alongLips ** 2.2);
  mix(look.lips, 0.85 * within(top - z, 0.0008) * within(z - bottom, 0.0011) * (z > seam ? 1 : 0.84));
  mix(SHADOW, 0.85 * Math.exp(-(((z - seam) / 0.0008) ** 2)) * within(1 - Math.abs(x) / 0.026, 0.06));

  const fromEye = (x - 0.032) / 0.0148;
  const arch = Math.max(1 - fromEye ** 2, 0);
  const slant = -0.0078 + 0.0013 * fromEye;
  const upperLid = slant + 0.0053 * arch ** 0.62;
  const lowerLid = slant - 0.0042 * arch ** 0.8;
  const isOpen = Math.abs(fromEye) < 1 ? within(upperLid - z, 0.0004) * within(z - lowerLid, 0.0004) : 0;
  const fromIris = Math.hypot(x - 0.0315, z + 0.0072);
  cover(EYE_WHITE, isOpen);
  mix(SHADOW, isOpen * 0.5 * smoothstep(z, upperLid - 0.0035, upperLid));
  mix(SHADOW, isOpen * 0.45 * smoothstep(Math.abs(fromEye), 0.6, 1));
  mix(IRIS, isOpen * within(0.0057 - fromIris, 0.0006));
  mix([0.004, 0.004, 0.004], isOpen * within(0.0025 - fromIris));
  mix([0.9, 0.9, 0.9], isOpen * 0.9 * within(0.001 - Math.hypot(x - 0.0335, z + 0.0048), 0.0004));
  if (Math.abs(fromEye) < 1.06) {
    cover(HAIR, 0.95 * Math.exp(-(((z - upperLid) / look.lashes) ** 2)));
    mix(SHADOW, 0.55 * Math.exp(-(((z - lowerLid) / 0.0008) ** 2)));
    mix(SHADOW, 0.5 * Math.exp(-(((z - upperLid - 0.0036) / 0.0008) ** 2)) * smoothstep(1.06 - Math.abs(fromEye), 0, 0.3));
  }

  const alongBrow = (x - 0.0125) / 0.039;
  if (alongBrow > 0 && alongBrow < 1) {
    const middle = 0.0085 + 0.0072 * Math.sin(Math.PI * Math.min(alongBrow * 0.78, 1)) ** 0.9;
    const thickness = look.browThickness * (0.55 + 0.6 * Math.sin(Math.PI * (0.25 + 0.55 * alongBrow))) * (1 - 0.65 * alongBrow ** 3);
    const strand = noise((x - z * 0.9) * 800, (z + x * 0.2) * 220);
    const ends = smoothstep(alongBrow, 0, 0.1) * (1 - smoothstep(alongBrow, 0.9, 1));
    cover(HAIR, (0.6 + 0.4 * strand) * ends * within(thickness - Math.abs(z - middle), 0.0011));
  }

  const strand = 0.5 + 0.55 * noise(degrees * 0.45, z * 25) + 0.75 * noise(degrees * 2.3 + 90 * z, z * 30);
  cover([HAIR[0] * strand, HAIR[1] * strand, HAIR[2] * strand], hairAt(degrees, z));
}

const pictures = new Map<Look, THREE.DataTexture>();

function pictureOf(look: Look): THREE.DataTexture {
  const known = pictures.get(look);
  if (known) return known;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const color = new THREE.Vector4();
  for (let index = 0; index < SIZE * SIZE; index++) {
    const turn = (((index % SIZE) + 0.5) / SIZE) * Math.PI;
    const z = THREE.MathUtils.lerp(LOWEST, HIGHEST, (Math.floor(index / SIZE) + 0.5) / SIZE);
    const x = turn < Math.PI / 2 ? RADIUS * Math.sin(turn) : RADIUS;
    paintAt(color, x, z, THREE.MathUtils.radToDeg(turn), look);
    data.set([color.x, color.y, color.z].map((value) => 255 * Math.min(Math.max(value, 0), 1) ** (1 / 2.2)).concat(255 * color.w), index * 4);
  }
  const picture = new THREE.DataTexture(data, SIZE, SIZE);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.anisotropy = 4;
  picture.needsUpdate = true;
  pictures.set(look, picture);
  return picture;
}

const STRANDS = { across: 256, down: 64 };
let strands: THREE.DataTexture | undefined;

/** Locks and single hairs that hang down around the head. */
export function makeHair(material: THREE.MeshStandardMaterial): void {
  if (!strands) {
    const data = new Uint8Array(STRANDS.across * STRANDS.down * 4);
    for (let index = 0; index < data.length / 4; index++) {
      const [across, down] = [index % STRANDS.across, Math.floor(index / STRANDS.across) / STRANDS.down];
      const bent = across + 5 * Math.sin(2 * Math.PI * down);
      const lock = noise(bent / 9, 4 * Math.abs(down - 0.5));
      const single = noise(bent / 1.3, 6 * Math.abs(down - 0.5) + 40);
      data.fill(255 * (0.3 + 0.35 * lock + 0.35 * single), index * 4, index * 4 + 3);
      data[index * 4 + 3] = 255;
    }
    strands = new THREE.DataTexture(data, STRANDS.across, STRANDS.down);
    strands.colorSpace = THREE.SRGBColorSpace;
    strands.wrapS = strands.wrapT = THREE.RepeatWrapping;
    strands.repeat.set(1.6, 1.5);
    strands.magFilter = THREE.LinearFilter;
    strands.minFilter = THREE.LinearMipmapLinearFilter;
    strands.generateMipmaps = true;
    strands.anisotropy = 4;
    strands.needsUpdate = true;
  }
  material.map = strands;
}

/** Eyes, brows, lips, stubble and the edge of the hair, on skin in the colour of the material. */
export function makeFace(material: THREE.MeshStandardMaterial, body: keyof typeof LOOKS): void {
  material.map = pictureOf(LOOKS[body]);
  const { r, g, b } = material.color;
  material.color.setRGB(r / SKIN.r, g / SKIN.g, b / SKIN.b);
  material.onBeforeCompile = tintOnlySkin;
}

function tintOnlySkin(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <map_fragment>",
    `vec4 painted = texture2D( map, vMapUv );
    diffuseColor.rgb = painted.rgb * mix( vec3( 1.0 ), diffuseColor.rgb, painted.a );`,
  );
}
