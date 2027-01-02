import * as THREE from "three";

const CELL_WIDTH = 512;
const CELL_HEIGHT = 256;
const COLUMNS = 2;
const OUTLINE = "#17120f";
export const BRUSH_FONT = "64px 'Kaushan Script'";
const TILT = -0.07;
/** The board on the back of a truck, in metres. */
const BOARD_WIDTH = 1.72;
const BOARD_HEIGHT = 0.86;
/** Low sun and a headlight together bleach the letters without this. */
const DULLED = 0x6a6a6a;

type Doodle = (context: CanvasRenderingContext2D) => void;

function shape(context: CanvasRenderingContext2D, color: string, trace: () => void): void {
  context.beginPath();
  trace();
  context.fillStyle = color;
  context.fill();
  context.stroke();
}

const line = (context: CanvasRenderingContext2D, trace: () => void) => {
  context.beginPath();
  trace();
  context.stroke();
};
const eye = (context: CanvasRenderingContext2D, x: number, y: number) => {
  shape(context, "#ffffff", () => context.arc(x, y, 10, 0, Math.PI * 2));
  shape(context, OUTLINE, () => context.arc(x, y, 3, 0, Math.PI * 2));
};
const face = (context: CanvasRenderingContext2D) => shape(context, "#ffc62e", () => context.arc(0, 0, 38, 0, Math.PI * 2));

const wink: Doodle = (context) => {
  face(context);
  eye(context, 14, -10);
  line(context, () => context.arc(-14, -6, 9, Math.PI * 1.1, Math.PI * 1.9));
  shape(context, "#5a1713", () => context.arc(0, 7, 21, 0, Math.PI));
  shape(context, "#ee4f64", () => context.roundRect(-4, 14, 18, 26, [2, 2, 9, 9]));
};
const shocked: Doodle = (context) => {
  face(context);
  eye(context, -14, -11);
  eye(context, 14, -11);
  shape(context, "#5a1713", () => context.ellipse(0, 17, 9, 12, 0, 0, Math.PI * 2));
  for (const side of [-1, 1]) shape(context, "#ffad1f", () => context.ellipse(side * 32, 20, 9, 15, side * 0.5, 0, Math.PI * 2));
};
const inLove: Doodle = (context) => {
  face(context);
  for (const side of [-1, 1]) {
    shape(context, "#e2383f", () => {
      context.moveTo(side * 15, 4);
      context.bezierCurveTo(side * 15 - 26, -14, side * 15 - 8, -28, side * 15, -13);
      context.bezierCurveTo(side * 15 + 8, -28, side * 15 + 26, -14, side * 15, 4);
    });
  }
  shape(context, "#5a1713", () => context.arc(0, 11, 17, 0, Math.PI));
};
const cup: Doodle = (context) => {
  shape(context, "#f4f6f2", () => context.arc(28, 6, 13, 0, Math.PI * 2));
  shape(context, "#f4f6f2", () => context.roundRect(-30, -12, 56, 46, [2, 2, 20, 20]));
  shape(context, "#5a3422", () => context.ellipse(-2, -12, 28, 8, 0, 0, Math.PI * 2));
  for (const x of [-12, 8]) line(context, () => {
    context.moveTo(x, -24);
    context.quadraticCurveTo(x + 9, -31, x, -38);
  });
};
const tyre: Doodle = (context) => {
  shape(context, "#34343a", () => context.arc(0, 0, 38, 0, Math.PI * 2));
  shape(context, "#c9ccd0", () => context.arc(0, 0, 20, 0, Math.PI * 2));
  shape(context, "#34343a", () => context.arc(0, 0, 6, 0, Math.PI * 2));
};
const snail: Doodle = (context) => {
  shape(context, "#e8c78a", () => {
    context.moveTo(-44, 26);
    context.quadraticCurveTo(12, 10, 28, -18);
    context.quadraticCurveTo(48, -24, 46, 2);
    context.quadraticCurveTo(40, 26, 18, 26);
    context.closePath();
  });
  shape(context, "#c9552f", () => context.arc(-6, -4, 25, 0, Math.PI * 2));
  shape(context, "#f0a04b", () => context.arc(-6, -4, 12, 0, Math.PI * 2));
};

interface Look {
  ground: string;
  /** Glows around the letters. */
  halo: string;
  splashes: readonly string[];
  /** One colour for each line of text, in turn. */
  inks: readonly string[];
}

const LOOKS = {
  night: { ground: "#17171a", halo: "#d8481c", splashes: ["#e2571f", "#f1ede4"], inks: ["#f6f2e8", "#f6f2e8", "#ffbe22", "#ffbe22"] },
  party: { ground: "#efe9dc", halo: "#e0247e", splashes: ["#e0247e", "#ffb71c", "#6a35b0"], inks: ["#ffffff", "#ffc52e", "#ff7fbd", "#ffffff"] },
  yellow: { ground: "#eeb21f", halo: "#fff0b8", splashes: ["#d9861a", "#fbd25e"], inks: ["#fff8e2", "#ffffff", "#ffe27a", "#ffffff"] },
  sea: { ground: "#0f5566", halo: "#35c4c0", splashes: ["#1d7f8c", "#ffbe22"], inks: ["#ffffff", "#ffd23c", "#ffffff", "#ffd23c"] },
} satisfies Record<string, Look>;

interface Sticker {
  lines: readonly string[];
  look: keyof typeof LOOKS;
  doodle: Doodle;
}

/** Cheeky, but it always turns out to be about the road, the truck or food. */
export const STICKERS: readonly Sticker[] = [
  { lines: ["Bercandanya", "bikin sayang,", "sayangnya", "cuma bercanda"], look: "night", doodle: inLove },
  { lines: ["Besar, keras,", "tahan lama:", "ban serepku"], look: "party", doodle: tyre },
  { lines: ["Seberat-berat", "rindumu, masih", "berat muatanku"], look: "yellow", doodle: snail },
  { lines: ["Pelan-pelan,", "Mas... masih", "sempit jalannya"], look: "night", doodle: shocked },
  { lines: ["Jangan cuma", "lihat bodinya,", "rasakan dulu", "goyangannya"], look: "party", doodle: wink },
  { lines: ["Lali rupane,", "eling rasane"], look: "yellow", doodle: cup },
  { lines: ["Nyalip boleh,", "nyelip jangan"], look: "sea", doodle: wink },
  { lines: ["Bikin nagih,", "minta nambah:", "nasi Padang"], look: "party", doodle: inLove },
  { lines: ["Buka dikit,", "biar adem:", "kaca jendela"], look: "sea", doodle: shocked },
  { lines: ["Sudah basah,", "licin pula:", "awas aspalnya"], look: "night", doodle: shocked },
  { lines: ["Mantan lewat,", "rem mendadak"], look: "yellow", doodle: shocked },
  { lines: ["Naik turun,", "keringetan:", "tanjakan Puncak"], look: "sea", doodle: wink },
];

const ROWS = Math.ceil(STICKERS.length / COLUMNS);

/** Dry brush strokes that point away from the middle. */
function splash(context: CanvasRenderingContext2D, colors: readonly string[]): void {
  for (let stroke = 0; stroke < 22; stroke++) {
    const angle = (stroke / 22) * Math.PI * 2 + Math.sin(stroke * 7) * 0.09;
    const [near, far] = [0.76 + 0.06 * Math.sin(stroke * 3), 1.02 + 0.1 * Math.sin(stroke * 5)];
    const at = (reach: number, side: number): [number, number] =>
      [CELL_WIDTH / 2 + Math.cos(angle + side) * reach * CELL_WIDTH * 0.52, CELL_HEIGHT / 2 + Math.sin(angle + side) * reach * CELL_HEIGHT * 0.54];
    context.fillStyle = colors[stroke % colors.length]!;
    context.beginPath();
    context.moveTo(...at(near, 0));
    context.lineTo(...at(far, -0.055));
    context.lineTo(...at(far, 0.055));
    context.fill();
  }
}

function paint(context: CanvasRenderingContext2D, { lines, look, doodle }: Sticker): void {
  const { ground, halo, splashes, inks } = LOOKS[look];
  context.fillStyle = ground;
  context.fillRect(0, 0, CELL_WIDTH, CELL_HEIGHT);
  splash(context, splashes);
  context.lineJoin = context.lineCap = "round";

  context.save();
  context.translate(CELL_WIDTH / 2 - 34, CELL_HEIGHT / 2);
  context.rotate(TILT);
  context.textAlign = "center";
  context.textBaseline = "middle";
  const spacing = 206 / lines.length;
  context.font = BRUSH_FONT.replace("64px", `${Math.min(spacing * 1.06, 76)}px`);
  const widest = CELL_WIDTH - 128;
  const each = (draw: (text: string, y: number, index: number) => void) =>
    lines.forEach((text, index) => draw(text, (index - (lines.length - 1) / 2) * spacing, index));
  for (const [color, width] of [[halo, 26], [OUTLINE, 17]] as const) {
    context.strokeStyle = color;
    context.lineWidth = width;
    each((text, y) => context.strokeText(text, 0, y, widest));
  }
  each((text, y, index) => {
    context.fillStyle = inks[index % inks.length]!;
    context.fillText(text, 0, y, widest);
  });
  context.restore();

  context.strokeStyle = OUTLINE;
  context.lineWidth = 5;
  context.save();
  context.translate(CELL_WIDTH - 52, CELL_HEIGHT - 58);
  context.rotate(0.12);
  doodle(context);
  context.restore();
}

/** Every sticker in one picture, so all trucks together need one draw call for them. */
function stickerSheet(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = CELL_WIDTH * COLUMNS;
  canvas.height = CELL_HEIGHT * ROWS;
  const context = canvas.getContext("2d")!;
  STICKERS.forEach((sticker, index) => {
    context.save();
    context.translate((index % COLUMNS) * CELL_WIDTH, Math.floor(index / COLUMNS) * CELL_HEIGHT);
    context.beginPath();
    context.rect(0, 0, CELL_WIDTH, CELL_HEIGHT);
    context.clip();
    paint(context, sticker);
    context.restore();
  });
  const sheet = new THREE.CanvasTexture(canvas);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = 4;
  return sheet;
}

/** The painted boards on the back of the trucks. Every phone picks the same one, because the number comes with the vehicle. */
export class TruckArt {
  readonly mesh: THREE.InstancedMesh;
  private readonly cells: THREE.InstancedBufferAttribute;

  constructor(mostTrucks: number) {
    const board = new THREE.PlaneGeometry(BOARD_WIDTH, BOARD_HEIGHT).rotateY(Math.PI);
    const uv = board.getAttribute("uv");
    for (let corner = 0; corner < uv.count; corner++) uv.setXY(corner, uv.getX(corner) / COLUMNS, uv.getY(corner) / ROWS);
    this.cells = new THREE.InstancedBufferAttribute(new Float32Array(mostTrucks * 2), 2);
    board.setAttribute("cell", this.cells);
    const map = stickerSheet();
    const material = new THREE.MeshLambertMaterial({ map, color: DULLED, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 cell;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv += cell;\nvEmissiveMapUv += cell;");
    };
    this.mesh = new THREE.InstancedMesh(board, material, mostTrucks);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  add(sticker: number, matrix: THREE.Matrix4): void {
    const index = sticker % STICKERS.length;
    this.cells.setXY(this.mesh.count, (index % COLUMNS) / COLUMNS, 1 - (Math.floor(index / COLUMNS) + 1) / ROWS);
    this.mesh.setMatrixAt(this.mesh.count++, matrix);
  }

  /** Call when every truck of this frame is in. */
  finish(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cells.needsUpdate = true;
  }
}
