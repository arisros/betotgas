import * as THREE from "three";

/** Below this share of full alpha a pixel of a leaf is cut away. */
export const ALPHA_CUT = 0.4;
/** The part of the bamboo texture that holds the stem. The leaves have the rest. */
export const STEM_SHARE = 0.1;

type Random = () => number;
type Draw = (context: CanvasRenderingContext2D, size: number, random: Random) => void;

const hsl = (hue: number, saturation: number, light: number) => `hsl(${hue} ${saturation}% ${light}%)`;
const range = (random: Random, low: number, high: number) => low + random() * (high - low);

/** Mostly the green of the plant, with a few young yellow leaves and old brown ones. */
function leafColor(random: Random, hue: number, light: number): [hue: number, saturation: number, light: number] {
  const age = random();
  if (age < 0.012) return [range(random, 30, 44), 38, light * 0.9];
  if (age < 0.07) return [range(random, 64, 76), 42, light * 1.15];
  return [hue + range(random, -9, 9), range(random, 27, 42), light + range(random, -4, 4)];
}

/** A pointed leaf along +x, folded on a pale midrib, so one half catches more light than the other. */
function leaf(
  context: CanvasRenderingContext2D, random: Random, x: number, y: number, angle: number, length: number, width: number,
  [hue, saturation, light]: [number, number, number],
): void {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  const wide = length * width;
  const bend = range(random, -0.12, 0.12) * length;
  for (const [side, shade] of [[-1, 1.14], [1, 0.86]] as const) {
    context.fillStyle = hsl(hue, saturation, light * shade);
    context.beginPath();
    context.moveTo(0, 0);
    context.bezierCurveTo(length * 0.2, side * wide, length * 0.65, side * wide * 0.85 + bend, length, bend);
    context.quadraticCurveTo(length * 0.5, bend * 0.4, 0, 0);
    context.fill();
  }
  context.strokeStyle = hsl(hue - 8, saturation, light * 1.4);
  context.lineWidth = Math.max(length * 0.03, 1);
  context.beginPath();
  context.moveTo(0, 0);
  context.quadraticCurveTo(length * 0.5, bend * 0.4, length * 0.92, bend * 0.92);
  context.stroke();
  context.lineWidth = Math.max(length * 0.014, 0.6);
  context.beginPath();
  // Side veins on a small leaf would be thinner than a pixel.
  if (length > 30) for (let vein = 1; vein < 4; vein++) {
    for (const side of [-1, 1]) {
      context.moveTo(length * vein * 0.2, bend * vein * 0.1);
      context.lineTo(length * (vein * 0.2 + 0.18), side * wide * 0.5 + bend * vein * 0.25);
    }
  }
  context.stroke();
  context.restore();
}

/** A blade of grass from its foot to its tip, thinning on the way. */
function blade(
  context: CanvasRenderingContext2D, x: number, y: number, bendX: number, bendY: number, tipX: number, tipY: number,
  width: number, color: string,
): void {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(x - width / 2, y);
  context.quadraticCurveTo(bendX - width * 0.35, bendY, tipX, tipY);
  context.quadraticCurveTo(bendX + width * 0.35, bendY, x + width / 2, y);
  context.fill();
}

/** Twigs that end in bunches of leaves, dark and deep first, so the crown has gaps and a ragged edge. */
function cluster(hue: number, dark: number, bunches: number, length: readonly [number, number], width: number): Draw {
  return (context, size, random) => {
    const middle = size / 2;
    for (let bunch = 0; bunch < bunches; bunch++) {
      const depth = bunch / bunches;
      const turn = random() * Math.PI * 2;
      const reach = Math.sqrt(random()) * size * 0.34;
      const x = middle + Math.cos(turn) * reach;
      const y = middle + Math.sin(turn) * reach * 0.92;
      context.strokeStyle = hsl(32, 24, 20);
      context.lineWidth = size * 0.006;
      context.beginPath();
      context.moveTo(middle, middle + size * 0.1);
      context.quadraticCurveTo(middle, y, x, y);
      context.stroke();
      // Leaves near the top and the front get more of the sun.
      const light = dark + depth ** 1.6 * 19 + (1 - y / size) * 8;
      for (let index = 0; index < 8; index++) {
        leaf(
          context, random, x, y, turn + range(random, -2.2, 2.2), range(random, ...length) * size, width,
          leafColor(random, hue, light),
        );
      }
    }
  };
}

const grass: Draw = (context, size, random) => {
  for (let index = 0; index < 70; index++) {
    const x = range(random, 0.22, 0.78) * size;
    const height = range(random, 0.35, 0.98) * size * (1 - Math.abs(x / size - 0.5) * 0.7);
    const lean = range(random, -0.24, 0.24) * size;
    const dry = random() < 0.14;
    blade(
      context, x, size, x + lean * 0.2, size - height * 0.75, x + lean, size - height * range(random, 0.75, 1),
      range(random, 0.018, 0.036) * size,
      hsl(dry ? range(random, 42, 56) : range(random, 78, 104), dry ? 36 : range(random, 30, 46), range(random, 15, 26) + (index / 70) * 17),
    );
  }
  // A seed head here and there.
  for (let index = 0; index < 5; index++) {
    const x = range(random, 0.25, 0.75) * size;
    const tip = range(random, 0.04, 0.2) * size;
    blade(context, size / 2, size, x, size * 0.5, x, tip + size * 0.06, size * 0.01, hsl(62, 34, 42));
    for (let seed = 0; seed < 9; seed++) {
      leaf(context, random, x, tip + seed * size * 0.012, -Math.PI / 2 + range(random, -0.9, 0.9), size * 0.04, 0.22, [52, 30, 52]);
    }
  }
};

const fern: Draw = (context, size, random) => {
  const middle = size / 2;
  for (let step = 0; step < 30; step++) {
    const along = step / 30;
    const y = size * (0.97 - along * 0.93);
    const length = size * 0.47 * Math.sin(Math.PI * Math.min(along * 0.86 + 0.16, 1));
    for (const side of [-1, 1]) {
      leaf(context, random, middle, y, side > 0 ? -0.34 : Math.PI + 0.34, length * range(random, 0.88, 1), 0.13,
        leafColor(random, 92, 24 + along * 16));
    }
  }
  blade(context, middle, size, middle - 2, size * 0.5, middle, size * 0.02, size * 0.026, hsl(68, 40, 30));
};

const bananaLeaf: Draw = (context, size, random) => {
  const middle = size / 2;
  for (let step = 0; step < 72; step++) {
    // Wind tears the leaf between its side veins.
    if (random() < 0.11) continue;
    const along = step / 72;
    const wide = size * 0.45 * Math.sin(Math.PI * Math.min(along * 0.9 + 0.1, 1)) ** 0.55;
    for (const side of [-1, 1]) {
      const edge = wide * range(random, 0.9, 1);
      const isDry = edge > size * 0.3 && random() < 0.16;
      context.fillStyle = hsl(isDry ? 48 : range(random, 78, 92), 46, 25 + along * 13 + range(random, -3, 3) + (side > 0 ? -3 : 2));
      context.beginPath();
      context.moveTo(middle, size * (1 - along));
      context.lineTo(middle + side * edge, size * (0.95 - along));
      context.lineTo(middle + side * edge, size * (0.93 - along));
      context.lineTo(middle, size * (0.976 - along));
      context.fill();
    }
  }
  blade(context, middle, size, middle, size * 0.4, middle, 0, size * 0.04, hsl(66, 48, 50));
};

const palmFrond: Draw = (context, size, random) => {
  const middle = size / 2;
  for (let step = 0; step < 40; step++) {
    const along = step / 40;
    const length = size * 0.47 * Math.sin(Math.PI * Math.min(along * 0.85 + 0.15, 1)) ** 0.7;
    for (const side of [-1, 1]) {
      const y = size * (1 - along);
      const tipY = size * (0.82 - along + range(random, -0.02, 0.03));
      const color = hsl(...leafColor(random, 88, 28));
      blade(context, middle, y, middle + side * length * 0.55, y - size * 0.11, middle + side * length, tipY, size * 0.022, color);
    }
  }
  blade(context, middle, size, middle, size * 0.5, middle, size * 0.01, size * 0.035, hsl(62, 44, 38));
};

/** Tufts of long needles along drooping twigs. */
const needles: Draw = (context, size, random) => {
  context.lineCap = "round";
  for (let tuft = 0; tuft < 34; tuft++) {
    const turn = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * size * 0.34;
    const x = size / 2 + Math.cos(turn) * radius;
    const y = size / 2 + Math.sin(turn) * radius * 0.8;
    context.strokeStyle = hsl(28, 26, 22);
    context.lineWidth = size * 0.01;
    context.beginPath();
    context.moveTo(size / 2, size * 0.55);
    context.quadraticCurveTo((size / 2 + x) / 2, y - size * 0.05, x, y);
    context.stroke();
    const hue = range(random, 88, 122);
    const light = range(random, 16, 23) + (tuft / 34) * 17;
    for (let needle = 0; needle < 38; needle++) {
      const angle = random() * Math.PI * 2;
      const length = range(random, 0.08, 0.16) * size;
      context.strokeStyle = hsl(hue, range(random, 24, 38), light + range(random, -4, 7));
      context.lineWidth = range(random, 0.004, 0.008) * size;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length + length * 0.25);
      context.stroke();
    }
  }
};

const taroLeaf: Draw = (context, size, random) => {
  const at = (x: number, y: number) => [x * size, y * size] as const;
  context.fillStyle = hsl(98, 42, 27);
  context.beginPath();
  context.moveTo(...at(0.5, 0.2));
  context.bezierCurveTo(...at(0.42, -0.02), ...at(0.1, -0.02), ...at(0.06, 0.3));
  context.bezierCurveTo(...at(0.04, 0.6), ...at(0.36, 0.82), ...at(0.5, 0.99));
  context.bezierCurveTo(...at(0.64, 0.82), ...at(0.96, 0.6), ...at(0.94, 0.3));
  context.bezierCurveTo(...at(0.9, -0.02), ...at(0.58, -0.02), ...at(0.5, 0.2));
  context.fill();
  context.globalCompositeOperation = "source-atop";
  for (let patch = 0; patch < 260; patch++) {
    context.fillStyle = hsl(range(random, 80, 112), 40, range(random, 22, 34));
    context.globalAlpha = 0.35;
    context.beginPath();
    context.arc(random() * size, random() * size, range(random, 0.01, 0.045) * size, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
  context.strokeStyle = hsl(84, 42, 44);
  const vein = (width: number, x: number, y: number, bend: number) => {
    context.lineWidth = (width * size) / 256;
    context.beginPath();
    context.moveTo(...at(0.5, bend));
    context.quadraticCurveTo(...at((0.5 + x) / 2, (bend + y) / 2 - 0.02), ...at(x, y));
    context.stroke();
  };
  vein(5, 0.5, 1, 0.2);
  for (const side of [-1, 1]) {
    vein(3, 0.5 + side * 0.3, 0.04, 0.24);
    for (let step = 0; step < 4; step++) vein(2.5, 0.5 + side * (0.46 - step * 0.09), 0.3 + step * 0.17, 0.24 + step * 0.14);
  }
  context.globalCompositeOperation = "source-over";
};

const bamboo: Draw = (context, size, random) => {
  const stem = size * STEM_SHARE;
  const middle = (size + stem) / 2;
  context.strokeStyle = hsl(66, 42, 34);
  context.lineWidth = size * 0.012;
  context.beginPath();
  for (let twig = 0; twig < 7; twig++) {
    context.moveTo(middle, twig * size * 0.07);
    context.lineTo(middle + (twig - 3) * size * 0.1, size * (0.42 + twig * 0.05));
  }
  context.stroke();
  for (let index = 0; index < 150; index++) {
    const down = Math.sqrt(random());
    const x = middle + range(random, -0.36, 0.36) * size * Math.sin(Math.PI * Math.min(down * 0.75 + 0.12, 1));
    const lean = (middle - x) / size + range(random, -0.45, 0.45);
    leaf(context, random, x, down * size * 0.8, Math.PI / 2 + lean, range(random, 0.13, 0.2) * size, 0.11,
      leafColor(random, 92, 11 + (index / 150) ** 1.4 * 21));
  }
  context.clearRect(0, 0, stem * 1.2, size);
  for (let y = 0; y < size; y += size / 16) {
    context.fillStyle = hsl(range(random, 62, 76), 42, range(random, 34, 42));
    context.fillRect(0, y, stem * 1.1, size / 16);
    context.fillStyle = hsl(56, 42, 56);
    context.fillRect(0, y, stem * 1.1, 3);
    context.fillStyle = hsl(70, 42, 25);
    context.fillRect(0, y + 3, stem * 1.1, 2);
  }
};

/** Pale, because the field gives every tuft its own green or yellow. */
const rice: Draw = (context, size, random) => {
  const blades = 84;
  for (let index = 0; index < blades; index++) {
    const x = range(random, 0.36, 0.64) * size;
    const lean = range(random, -0.42, 0.42) * size;
    const top = size * range(random, 0.03, 0.42);
    // Dark at the back of the tuft, and light on the blades in front.
    blade(context, x, size, x + lean * 0.25, top * 0.7, x + lean, top + Math.abs(lean) * 0.35, size * 0.02,
      hsl(range(random, 66, 90), 26, 34 + (index / blades) * 38 + range(random, -6, 8)));
  }
};

const maize: Draw = (context, size, random) => {
  const middle = size / 2;
  blade(context, middle, size, middle - 3, size * 0.5, middle, size * 0.1, size * 0.04, hsl(72, 40, 40));
  for (let index = 0; index < 11; index++) {
    const side = index % 2 ? 1 : -1;
    const y = size * (0.92 - index * 0.064);
    const reach = size * range(random, 0.26, 0.46) * side;
    const color = hsl(...leafColor(random, 86, 30 + index));
    blade(context, middle, y, middle + reach * 0.55, y - size * 0.24, middle + reach, y - size * range(random, -0.02, 0.1), size * 0.075, color);
  }
  for (let index = 0; index < 16; index++) {
    blade(context, middle, size * 0.13, middle, size * 0.08, middle + range(random, -0.14, 0.14) * size,
      range(random, 0.01, 0.09) * size, size * 0.012, hsl(44, 48, range(random, 50, 66)));
  }
  leaf(context, random, middle, size * 0.62, -1.25, size * 0.2, 0.2, [62, 46, 46]);
};

/** The young shoots that stick up from a clipped tea bush. */
const teaShoots: Draw = (context, size, random) => {
  for (let shoot = 0; shoot < 44; shoot++) {
    const x = range(random, 0.08, 0.92) * size;
    const y = size * range(random, 0.42, 0.96);
    for (let index = 0; index < 5; index++) {
      leaf(context, random, x, y, -Math.PI / 2 + range(random, -1.3, 1.3), range(random, 0.1, 0.19) * size, 0.27,
        [range(random, 70, 96), 46, range(random, 38, 62)]);
    }
  }
  context.fillStyle = hsl(86, 34, 30);
  context.fillRect(size * 0.05, size * 0.9, size * 0.9, size * 0.1);
};

const DRAWINGS = {
  tree: { draw: cluster(95, 11, 120, [0.045, 0.075], 0.27), size: 512 },
  bush: { draw: cluster(90, 10, 120, [0.042, 0.075], 0.3), size: 512 },
  needles: { draw: needles, size: 512 },
  grass: { draw: grass, size: 256 },
  fern: { draw: fern, size: 256 },
  banana: { draw: bananaLeaf, size: 256 },
  palm: { draw: palmFrond, size: 256 },
  taro: { draw: taroLeaf, size: 256 },
  bamboo: { draw: bamboo, size: 256 },
  rice: { draw: rice, size: 256 },
  maize: { draw: maize, size: 256 },
  teaShoots: { draw: teaShoots, size: 256 },
};

export type LeafKind = keyof typeof DRAWINGS;

interface Level {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

const coverage = (data: Uint8ClampedArray, scale: number) => {
  let kept = 0;
  for (let at = 3; at < data.length; at += 4) if (data[at]! * scale >= ALPHA_CUT * 255) kept++;
  return kept / (data.length / 4);
};

function halve({ data, width }: Level): Level {
  const half = width / 2;
  const smaller = new Uint8ClampedArray(half * half * 4);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const first = (y * width + x) * 8;
      for (let channel = 0; channel < 4; channel++) {
        const at = first + channel;
        smaller[(y * half + x) * 4 + channel] = (data[at]! + data[at + 4]! + data[at + width * 4]! + data[at + width * 4 + 4]!) / 4;
      }
    }
  }
  return { data: smaller, width: half, height: half };
}

/** Smaller copies that cut away as much as the large one does. Plain ones make leaves and grass thin out with distance. */
function mipLevels(full: Level): Level[] {
  const levels = [full];
  const wanted = coverage(full.data, 1);
  for (let level = full; level.width > 1; ) {
    level = halve(level);
    let [low, high] = [0.5, 4];
    for (let step = 0; step < 8; step++) {
      const middle = (low + high) / 2;
      if (coverage(level.data, middle) < wanted) low = middle;
      else high = middle;
    }
    const data = level.data.slice();
    for (let at = 3; at < data.length; at += 4) data[at] = data[at]! * high;
    levels.push({ ...level, data });
  }
  return levels;
}

/** Gives clear pixels the average leaf colour, or mipmaps give every leaf a dark edge. */
function bleed(data: Uint8ClampedArray): void {
  const sum = [0, 0, 0];
  let count = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3]! < 200) continue;
    count++;
    for (let channel = 0; channel < 3; channel++) sum[channel]! += data[at + channel]!;
  }
  const average = sum.map((value) => value / Math.max(count, 1));
  for (let at = 0; at < data.length; at += 4) if (data[at + 3]! < 200) data.set(average, at);
}

function leafData(data: Uint8ClampedArray<ArrayBuffer>, size: number): Level[] {
  bleed(data);
  return mipLevels({ data, width: size, height: size });
}

export function alphaTexture(data: Uint8ClampedArray<ArrayBuffer>, size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size);
  texture.mipmaps = leafData(data, size);
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** A square picture of leaves from a file, clear until it has arrived. */
export function photoTexture(url: string, size: number): THREE.DataTexture {
  const texture = alphaTexture(new Uint8ClampedArray(size * size * 4), size);
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0, size, size);
    const data = new Uint8ClampedArray(context.getImageData(0, 0, size, size).data);
    texture.mipmaps = leafData(data, size);
    texture.image = { data, width: size, height: size };
    texture.needsUpdate = true;
  };
  image.src = url;
  return texture;
}

const textures = new Map<LeafKind, THREE.DataTexture>();

/** Drawn once, from fixed random numbers, so every rider sees the same leaves. */
export function leafTexture(kind: LeafKind): THREE.DataTexture {
  const made = textures.get(kind);
  if (made) return made;
  const { draw, size } = DRAWINGS[kind];
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  let seed = 31 + Object.keys(DRAWINGS).indexOf(kind);
  draw(context, size, () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
  const texture = alphaTexture(new Uint8ClampedArray(context.getImageData(0, 0, size, size).data), size);
  textures.set(kind, texture);
  return texture;
}
