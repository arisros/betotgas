import * as THREE from "three";

export const PIXELS_PER_METRE = 3200;
const RPM_PER_BAR = 500;
/** The red part of the scale starts at this share of the limiter. */
const RED_FROM = 0.86;
export const FUEL_STEPS = 6;
const FONT = "'Barlow Condensed', sans-serif";
export const FACE_COLOR = "#0c0f11";
const INK = "#fff6dc";
const UNLIT = "#23292c";
const GREEN = "#3ddc68";
const RED = "#ff4a38";
const BLUE = "#3f8cff";
const AMBER = "#ffbe3d";
const LCD = "#a9c6b4";
const LCD_INK = "#0b1712";
const LCD_UNLIT = "#97b3a2";
const SCALE_TOP = 140;
const SCALE_STEP = 10;

/** What the scales need to know about the engine, so that every bike gets its own. */
export interface EngineScale {
  idleRpm: number;
  limiterRpm: number;
  /** 0 on a scooter, which shows no gear. */
  gears: number;
}

/** One bar for every 500 rpm up to the limiter. `engineSpeed` is 0 at idle and 1 at the limiter. */
export function tachometer({ idleRpm, limiterRpm }: EngineScale, engineSpeed: number): { bars: number; lit: number; redFrom: number } {
  const bars = Math.round(limiterRpm / RPM_PER_BAR);
  const rpm = idleRpm + Math.min(Math.max(engineSpeed, 0), 1) * (limiterRpm - idleRpm);
  return { bars, lit: Math.min(Math.round(rpm / RPM_PER_BAR), bars), redFrom: Math.round(bars * RED_FROM) };
}

/** The readings, rounded to what a face can show. */
export interface Shown {
  kilometresPerHour: number;
  revs?: ReturnType<typeof tachometer>;
  /** Left out on a bike without gears. */
  gear?: number;
  gears: number;
  fuelSteps?: number;
  isFuelLow: boolean;
  time?: string;
  isLeftLit: boolean;
  isRightLit: boolean;
  isHighBeam: boolean;
  hasStalled: boolean;
  isSliding: boolean;
}

type Pen = CanvasRenderingContext2D;
/** Metres to the right and up from the middle, then how far before the corner the edge starts to bend. */
type Corner = readonly [x: number, y: number, round: number];

/** The front of the instruments. It fills the housing of the bike's model, so the two change together. */
export interface Face {
  width: number;
  height: number;
  corners: readonly Corner[];
  /** Draws in pixels from the top left. */
  draw(pen: Pen, shown: Shown): void;
}

interface Dial {
  x: number;
  y: number;
  radius: number;
  /** Radians, clockwise from the right. */
  from: number;
  to: number;
  labelRadius: number;
  labelSize: number;
}

/** The angle of the needle, which stops at the pin past the last number. */
export function needleAngle({ from, to }: Pick<Dial, "from" | "to">, kilometresPerHour: number): number {
  return from + (to - from) * Math.min(Math.max(kilometresPerHour / SCALE_TOP, 0), 1.02);
}

function write(pen: Pen, text: string, x: number, y: number, size: number, ink: string, weight = "700"): void {
  pen.fillStyle = ink;
  pen.font = `${weight} ${size}px ${FONT}`;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText(text, x, y);
}

function drawScale(pen: Pen, dial: Dial): void {
  pen.save();
  pen.translate(dial.x, dial.y);
  for (let speed = 0; speed <= SCALE_TOP; speed += SCALE_STEP) {
    const isNumbered = speed % (2 * SCALE_STEP) === 0;
    const angle = needleAngle(dial, speed);
    pen.save();
    pen.rotate(angle);
    pen.fillStyle = INK;
    const length = isNumbered ? 26 : 15;
    const thickness = isNumbered ? 8 : 4;
    pen.fillRect(dial.radius - length, -thickness / 2, length, thickness);
    pen.restore();
    if (isNumbered) write(pen, String(speed), Math.cos(angle) * dial.labelRadius, Math.sin(angle) * dial.labelRadius, dial.labelSize, INK);
  }
  pen.restore();
}

function drawNeedle(pen: Pen, dial: Dial, speed: number, start: number, width: number): void {
  pen.save();
  pen.translate(dial.x, dial.y);
  pen.rotate(needleAngle(dial, speed));
  pen.fillStyle = RED;
  pen.beginPath();
  for (const [along, across] of [[start, -width], [dial.radius - 8, -3], [dial.radius - 8, 3], [start, width]] as const) pen.lineTo(along, across);
  pen.fill();
  pen.restore();
}

function drawRevs(pen: Pen, revs: Shown["revs"], [x, bottom, width, height]: readonly [number, number, number, number], ink = INK, unlit = UNLIT): void {
  if (!revs) return;
  const step = width / revs.bars;
  for (let bar = 0; bar < revs.bars; bar++) {
    const barHeight = height * (0.4 + (0.6 * bar) / revs.bars);
    pen.fillStyle = bar >= revs.lit ? unlit : bar >= revs.redFrom ? RED : ink;
    pen.fillRect(x + bar * step, bottom - barHeight, step * 0.72, barHeight);
  }
}

function drawFuel(pen: Pen, { fuelSteps, isFuelLow }: Shown, x: number, y: number, stepWidth: number, ink = INK, unlit = UNLIT): void {
  if (fuelSteps === undefined) return;
  const lit = isFuelLow ? RED : ink;
  pen.fillStyle = lit;
  pen.fillRect(x, y, 17, 28);
  pen.fillRect(x + 19, y + 6, 4, 18);
  pen.fillStyle = unlit;
  pen.fillRect(x + 3, y + 4, 11, 8);
  for (let step = 0; step < FUEL_STEPS; step++) {
    pen.fillStyle = step < fuelSteps ? lit : unlit;
    pen.fillRect(x + 32 + step * stepWidth, y + 2, stepWidth - 4, 24);
  }
}

function drawArrow(pen: Pen, x: number, y: number, way: number, isLit: boolean): void {
  pen.fillStyle = isLit ? GREEN : UNLIT;
  pen.beginPath();
  for (const [along, up] of [[34, 0], [2, -29], [2, -12], [-28, -12], [-28, 12], [2, 12], [2, 29]] as const) {
    pen.lineTo(x + along * way, y + up);
  }
  pen.fill();
}

function drawHighBeam(pen: Pen, x: number, y: number, isLit: boolean): void {
  pen.fillStyle = isLit ? BLUE : UNLIT;
  pen.beginPath();
  pen.arc(x + 4, y, 18, -Math.PI / 2, Math.PI / 2);
  pen.fill();
  for (const up of [-15, -3, 9]) pen.fillRect(x - 26, y + up, 24, 6);
}

function drawEngineLamp(pen: Pen, x: number, y: number, isLit: boolean): void {
  pen.fillStyle = isLit ? RED : UNLIT;
  pen.fillRect(x - 17, y - 11, 34, 26);
  pen.fillRect(x - 9, y - 19, 18, 6);
  pen.fillRect(x - 26, y - 6, 7, 15);
  pen.fillRect(x + 19, y - 6, 7, 15);
}

function drawSlideLamp(pen: Pen, x: number, y: number, isLit: boolean): void {
  pen.fillStyle = isLit ? AMBER : UNLIT;
  pen.beginPath();
  for (const [along, up] of [[0, -21], [25, 19], [-25, 19]] as const) pen.lineTo(x + along, y + up);
  pen.fill();
  pen.fillStyle = FACE_COLOR;
  pen.fillRect(x - 2, y - 8, 5, 14);
  pen.fillRect(x - 2, y + 9, 5, 5);
}

/** The beam, engine and slide lamps, side by side. */
function drawLamps(pen: Pen, { isHighBeam, hasStalled, isSliding }: Shown, x: number, y: number, gap: number): void {
  drawHighBeam(pen, x, y, isHighBeam);
  drawEngineLamp(pen, x + gap, y, hasStalled);
  drawSlideLamp(pen, x + 2 * gap, y, isSliding);
}

function drawGear(pen: Pen, gear: number, gears: number, x: number, y: number): void {
  write(pen, String(gear), x, y, 190, AMBER, "800");
  const step = 138 / gears;
  for (let rung = 1; rung <= gears; rung++) {
    pen.fillStyle = rung <= gear ? AMBER : UNLIT;
    pen.fillRect(x + 56, y + 66 - rung * step, 22, step - 5);
  }
}

const ROUND_DIAL: Dial = { x: 200, y: 200, radius: 174, from: Math.PI * 0.75, to: Math.PI * 2.25, labelRadius: 120, labelSize: 46 };
/** A round dial with a needle, next to a small LCD. */
const dialAndLcd: Face = {
  width: 0.19,
  height: 0.125,
  corners: [[-0.095, -0.0625, 0.062], [0.095, -0.0625, 0.022], [0.095, 0.0625, 0.022], [-0.095, 0.0625, 0.062]],
  draw(pen, shown) {
    drawScale(pen, ROUND_DIAL);
    write(pen, "km/h", 200, 312, 38, INK);
    drawNeedle(pen, ROUND_DIAL, shown.kilometresPerHour, -34, 11);
    pen.fillStyle = "#2c3236";
    pen.beginPath();
    pen.arc(200, 200, 24, 0, Math.PI * 2);
    pen.fill();
    drawArrow(pen, 446, 48, -1, shown.isLeftLit);
    drawArrow(pen, 542, 48, 1, shown.isRightLit);
    pen.fillStyle = LCD;
    pen.fillRect(400, 90, 188, 214);
    drawRevs(pen, shown.revs, [410, 122, 168, 26], LCD_INK, LCD_UNLIT);
    write(pen, String(shown.kilometresPerHour), 494, 178, 124, LCD_INK, "800");
    drawFuel(pen, shown, 412, 234, 22, LCD_INK, LCD_UNLIT);
    if (shown.time) write(pen, shown.time, 494, 284, 38, LCD_INK);
    drawLamps(pen, shown, 432, 346, 62);
  },
};

const FLOATING_DIAL: Dial = { x: 304, y: 194, radius: 180, from: Math.PI * 0.85, to: Math.PI * 2.15, labelRadius: 132, labelSize: 36 };
/** A needle that sweeps around a small round LCD. */
const dialAroundLcd: Face = {
  width: 0.19,
  height: 0.115,
  corners: [[-0.095, 0.0575, 0.02], [-0.072, -0.0575, 0.014], [0.072, -0.0575, 0.014], [0.095, 0.0575, 0.02]],
  draw(pen, shown) {
    drawScale(pen, FLOATING_DIAL);
    drawNeedle(pen, FLOATING_DIAL, shown.kilometresPerHour, 98, 10);
    pen.fillStyle = LCD;
    pen.beginPath();
    pen.arc(FLOATING_DIAL.x, FLOATING_DIAL.y, 104, 0, Math.PI * 2);
    pen.fill();
    drawRevs(pen, shown.revs, [244, 144, 120, 26], LCD_INK, LCD_UNLIT);
    write(pen, String(shown.kilometresPerHour), 304, 198, 124, LCD_INK, "800");
    if (shown.time) write(pen, shown.time, 304, 266, 36, LCD_INK);
    drawArrow(pen, 52, 46, -1, shown.isLeftLit);
    drawArrow(pen, 556, 46, 1, shown.isRightLit);
    drawLamps(pen, shown, 136, 330, 58);
    drawFuel(pen, shown, 330, 314, 24);
  },
};

/** One large screen, for a bike with gears. */
const wideScreen: Face = {
  width: 0.2,
  height: 0.112,
  corners: [[-0.1, -0.056, 0.01], [0.1, -0.056, 0.01], [0.1, 0.056, 0.01], [-0.1, 0.056, 0.01]],
  draw(pen, shown) {
    drawRevs(pen, shown.revs, [24, 80, 592, 62]);
    pen.fillStyle = AMBER;
    pen.fillRect(24, 88, 592, 4);
    if (shown.time) write(pen, shown.time, 86, 132, 60, INK);
    write(pen, "km/h", 86, 188, 44, "#9aa7ad");
    drawFuel(pen, shown, 24, 226, 20);
    write(pen, String(shown.kilometresPerHour), 312, 192, 220, INK, "800");
    if (shown.gear !== undefined) drawGear(pen, shown.gear, shown.gears, 524, 190);
    pen.fillStyle = UNLIT;
    pen.fillRect(24, 284, 592, 2);
    drawArrow(pen, 62, 320, -1, shown.isLeftLit);
    drawLamps(pen, shown, 236, 320, 84);
    drawArrow(pen, 578, 320, 1, shown.isRightLit);
  },
};

/** Compact sport-underbone cluster with a prominent high-revving rev counter and shift lamp. */
const revCluster: Face = {
  width: 0.176,
  height: 0.098,
  corners: [
    [-0.068, -0.049, 0.012], [0.068, -0.049, 0.012], [0.088, -0.004, 0.012],
    [0.064, 0.049, 0.014], [-0.064, 0.049, 0.014], [-0.088, -0.004, 0.012],
  ],
  draw(pen, shown) {
    drawRevs(pen, shown.revs, [78, 86, 392, 58]);
    const isRedline = shown.revs !== undefined && shown.revs.lit >= shown.revs.redFrom;
    pen.fillStyle = isRedline ? RED : UNLIT;
    pen.beginPath();
    pen.arc(492, 52, 11, 0, Math.PI * 2);
    pen.fill();
    for (const mark of [2, 4, 6, 8, 10, 12]) {
      const share = mark / 13;
      write(pen, String(mark), 78 + share * 392, 101, 20, mark >= 11 ? RED : "#9aa7ad", "700");
    }
    pen.fillStyle = "#2b3840";
    pen.fillRect(46, 114, 471, 3);
    drawFuel(pen, shown, 42, 134, 15);
    if (shown.time) write(pen, shown.time, 104, 198, 42, INK);
    write(pen, "km/h", 104, 232, 28, "#9aa7ad");
    write(pen, String(shown.kilometresPerHour), 282, 186, 168, INK, "800");
    if (shown.gear !== undefined) {
      write(pen, String(shown.gear), 446, 180, 146, AMBER, "800");
      const step = 108 / shown.gears;
      for (let rung = 1; rung <= shown.gears; rung++) {
        pen.fillStyle = rung <= shown.gear ? AMBER : UNLIT;
        pen.fillRect(490, 234 - rung * step, 18, step - 4);
      }
    }
    pen.fillStyle = UNLIT;
    pen.fillRect(68, 246, 427, 2);
    drawArrow(pen, 112, 278, -1, shown.isLeftLit);
    drawLamps(pen, shown, 214, 278, 68);
    drawArrow(pen, 451, 278, 1, shown.isRightLit);
  },
};

const FACES: Readonly<Record<string, Face>> = {
  matic: dialAndLcd,
  "matic-sport": dialAroundLcd,
  adventure: wideScreen,
  "ayam-jago": revCluster,
};

export function faceOf(bike: string, hasSteplessGearbox: boolean): Face {
  return FACES[bike] ?? (hasSteplessGearbox ? dialAndLcd : wideScreen);
}

/** The share of a rounded corner that a curve's handles reach, so that it follows a circle. */
const CIRCLE_HANDLE = 0.5523;

/** The outline of a face, with the whole drawing stretched over it. */
export function faceGeometry({ width, height, corners }: Face): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  corners.forEach(([x, y, round], index) => {
    const corner = new THREE.Vector2(x, y);
    const towards = (step: number) => {
      const [nextX, nextY] = corners[(index + step + corners.length) % corners.length]!;
      return new THREE.Vector2(nextX, nextY).sub(corner).setLength(round);
    };
    const [before, after] = [towards(-1), towards(1)];
    const start = before.clone().add(corner);
    const end = after.clone().add(corner);
    if (index === 0) shape.moveTo(start.x, start.y);
    else shape.lineTo(start.x, start.y);
    before.multiplyScalar(1 - CIRCLE_HANDLE).add(corner);
    after.multiplyScalar(1 - CIRCLE_HANDLE).add(corner);
    shape.bezierCurveTo(before.x, before.y, after.x, after.y, end.x, end.y);
  });
  const geometry = new THREE.ShapeGeometry(shape, 6);
  const { position, uv } = geometry.attributes as Record<"position" | "uv", THREE.BufferAttribute>;
  for (let vertex = 0; vertex < position.count; vertex++) {
    uv.setXY(vertex, position.getX(vertex) / width + 0.5, position.getY(vertex) / height + 0.5);
  }
  return geometry;
}
