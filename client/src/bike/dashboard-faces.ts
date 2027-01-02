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
  /** Set without a rev counter and with a battery instead of fuel. */
  isElectric?: true;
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
  /** Percent left in the battery of an electric bike. */
  charge?: number;
  isElectric?: true;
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

function drawPump(pen: Pen, x: number, y: number, ink: string, unlit: string): void {
  pen.fillStyle = ink;
  pen.fillRect(x, y, 17, 28);
  pen.fillRect(x + 19, y + 6, 4, 18);
  pen.fillStyle = unlit;
  pen.fillRect(x + 3, y + 4, 11, 8);
}

function drawBattery(pen: Pen, x: number, y: number, ink: string, unlit: string): void {
  pen.fillStyle = ink;
  pen.fillRect(x, y + 4, 22, 24);
  pen.fillRect(x + 7, y, 8, 4);
  pen.fillStyle = unlit;
  pen.beginPath();
  for (const [along, down] of [[13, 7], [5, 18], [10, 18], [8, 26], [17, 14], [12, 14]] as const) pen.lineTo(x + along, y + down);
  pen.fill();
}

function drawFuel(pen: Pen, { fuelSteps, isFuelLow, isElectric }: Shown, x: number, y: number, stepWidth: number, ink = INK, unlit = UNLIT): void {
  if (fuelSteps === undefined) return;
  const lit = isFuelLow ? RED : ink;
  (isElectric ? drawBattery : drawPump)(pen, x, y, lit, unlit);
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

const UTILITY_DIAL: Dial = { x: 184, y: 186, radius: 146, from: Math.PI * 0.78, to: Math.PI * 2.22, labelRadius: 100, labelSize: 36 };
/** Rugged commercial utility cluster: round analog speedometer beside a bold gear indicator and fuel bar. */
const utilityCluster: Face = {
  width: 0.19,
  height: 0.11,
  corners: [[-0.095, -0.055, 0.018], [0.095, -0.055, 0.018], [0.095, 0.055, 0.018], [-0.095, 0.055, 0.018]],
  draw(pen, shown) {
    drawScale(pen, UTILITY_DIAL);
    write(pen, "km/h", 184, 286, 28, "#9aa7ad");
    write(pen, String(shown.kilometresPerHour), 184, 246, 56, INK, "800");
    drawNeedle(pen, UTILITY_DIAL, shown.kilometresPerHour, -22, 9);
    pen.fillStyle = "#2c3236";
    pen.beginPath();
    pen.arc(184, 186, 18, 0, Math.PI * 2);
    pen.fill();
    drawArrow(pen, 396, 46, -1, shown.isLeftLit);
    drawArrow(pen, 540, 46, 1, shown.isRightLit);
    drawRevs(pen, shown.revs, [362, 114, 214, 34]);
    pen.fillStyle = "#181d20";
    pen.fillRect(362, 126, 108, 124);
    if (shown.gear !== undefined) write(pen, String(shown.gear), 416, 190, 120, AMBER, "800");
    if (shown.time) write(pen, shown.time, 526, 158, 38, INK);
    drawFuel(pen, shown, 480, 198, 12);
    drawLamps(pen, shown, 404, 298, 66);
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

const SPEED_DIAL: Dial = { x: 132, y: 160, radius: 120, from: Math.PI * 0.75, to: Math.PI * 2.25, labelRadius: 80, labelSize: 30 };
const REV_DIAL: Dial = { ...SPEED_DIAL, x: 508 };

function drawRevDial(pen: Pen, dial: Dial, { bars, lit, redFrom }: NonNullable<Shown["revs"]>): void {
  const angleOf = (bar: number) => dial.from + ((dial.to - dial.from) * bar) / bars;
  pen.save();
  pen.translate(dial.x, dial.y);
  pen.strokeStyle = RED;
  pen.lineWidth = 8;
  pen.beginPath();
  pen.arc(0, 0, dial.radius - 4, angleOf(redFrom), dial.to);
  pen.stroke();
  for (let bar = 0; bar <= bars; bar += 2) {
    const angle = angleOf(bar);
    pen.save();
    pen.rotate(angle);
    pen.fillStyle = INK;
    pen.fillRect(dial.radius - 20, -3, 20, 6);
    pen.restore();
    write(pen, String(bar / 2), Math.cos(angle) * dial.labelRadius, Math.sin(angle) * dial.labelRadius, dial.labelSize, INK);
  }
  pen.rotate(angleOf(lit));
  pen.fillStyle = RED;
  pen.beginPath();
  for (const [along, across] of [[-22, -7], [dial.radius - 8, -2], [dial.radius - 8, 2], [-22, 7]] as const) pen.lineTo(along, across);
  pen.fill();
  pen.restore();
}

/** Two round dials with needles, as on a street bike of the nineties, and the lamps between them. */
const twinDials: Face = {
  width: 0.2,
  height: 0.1,
  corners: [[-0.1, -0.05, 0.014], [0.1, -0.05, 0.014], [0.1, 0.05, 0.014], [-0.1, 0.05, 0.014]],
  draw(pen, shown) {
    drawScale(pen, SPEED_DIAL);
    write(pen, "km/h", 132, 212, 26, INK);
    if (shown.time) write(pen, shown.time, 132, 262, 34, "#9aa7ad");
    drawNeedle(pen, SPEED_DIAL, shown.kilometresPerHour, -22, 7);
    if (shown.revs) drawRevDial(pen, REV_DIAL, shown.revs);
    drawFuel(pen, shown, 452, 246, 14);
    pen.fillStyle = "#2c3236";
    for (const { x, y } of [SPEED_DIAL, REV_DIAL]) {
      pen.beginPath();
      pen.arc(x, y, 16, 0, Math.PI * 2);
      pen.fill();
    }
    for (const [x, way, isLit] of [[291, -1, shown.isLeftLit], [349, 1, shown.isRightLit]] as const) {
      pen.save();
      pen.translate(x, 36);
      pen.scale(0.75, 0.75);
      drawArrow(pen, 0, 0, way, isLit);
      pen.restore();
    }
    if (shown.gear !== undefined) write(pen, String(shown.gear), 320, 108, 92, AMBER, "800");
    drawHighBeam(pen, 320, 180, shown.isHighBeam);
    drawEngineLamp(pen, 320, 232, shown.hasStalled);
    drawSlideLamp(pen, 320, 286, shown.isSliding);
  },
};

const RETRO_DIAL: Dial = { x: 262, y: 142, radius: 122, from: Math.PI * 0.8, to: Math.PI * 2.2, labelRadius: 80, labelSize: 30 };
/** One round speedometer between the lamps, as on an old steel scooter. */
const singleDial: Face = {
  width: 0.164,
  height: 0.082,
  corners: [[-0.066, -0.041, 0.02], [0.066, -0.041, 0.02], [0.082, 0.041, 0.016], [-0.082, 0.041, 0.016]],
  draw(pen, shown) {
    pen.fillStyle = "#e9e2cf";
    pen.beginPath();
    pen.arc(RETRO_DIAL.x, RETRO_DIAL.y, RETRO_DIAL.radius + 6, 0, Math.PI * 2);
    pen.fill();
    pen.fillStyle = FACE_COLOR;
    pen.beginPath();
    pen.arc(RETRO_DIAL.x, RETRO_DIAL.y, RETRO_DIAL.radius + 1, 0, Math.PI * 2);
    pen.fill();
    drawScale(pen, RETRO_DIAL);
    write(pen, "km/h", RETRO_DIAL.x, 190, 22, "#9aa7ad");
    drawFuel(pen, shown, 208, 214, 13);
    drawNeedle(pen, RETRO_DIAL, shown.kilometresPerHour, -24, 7);
    pen.fillStyle = "#c9ccce";
    pen.beginPath();
    pen.arc(RETRO_DIAL.x, RETRO_DIAL.y, 15, 0, Math.PI * 2);
    pen.fill();
    drawArrow(pen, 78, 48, -1, shown.isLeftLit);
    drawHighBeam(pen, 84, 118, shown.isHighBeam);
    if (shown.gear !== undefined) write(pen, String(shown.gear), 90, 192, 84, AMBER, "800");
    drawArrow(pen, 446, 48, 1, shown.isRightLit);
    drawEngineLamp(pen, 440, 118, shown.hasStalled);
    drawSlideLamp(pen, 432, 184, shown.isSliding);
    if (shown.time) write(pen, shown.time, 424, 232, 30, INK);
  },
};

const CHOPPER_DIAL: Dial = { x: 192, y: 192, radius: 180, from: Math.PI * 0.8, to: Math.PI * 2.2, labelRadius: 130, labelSize: 38 };
/** One round chrome-rimmed speedometer with every lamp inside it, as on a chopper. */
const roundDial: Face = {
  width: 0.12,
  height: 0.12,
  corners: [[-0.06, -0.06, 0.06], [0.06, -0.06, 0.06], [0.06, 0.06, 0.06], [-0.06, 0.06, 0.06]],
  draw(pen, shown) {
    drawScale(pen, CHOPPER_DIAL);
    drawNeedle(pen, CHOPPER_DIAL, shown.kilometresPerHour, -34, 9);
    pen.fillStyle = "#c9ccce";
    pen.beginPath();
    pen.arc(CHOPPER_DIAL.x, CHOPPER_DIAL.y, 20, 0, Math.PI * 2);
    pen.fill();
    drawArrow(pen, 122, 176, -1, shown.isLeftLit);
    drawArrow(pen, 262, 176, 1, shown.isRightLit);
    if (shown.gear !== undefined) write(pen, String(shown.gear), 192, 284, 92, AMBER, "800");
    drawHighBeam(pen, 118, 238, shown.isHighBeam);
    drawEngineLamp(pen, 266, 238, shown.hasStalled);
    drawSlideLamp(pen, 262, 294, shown.isSliding);
    drawFuel(pen, shown, 100, 286, 11);
    if (shown.time) write(pen, shown.time, 192, 344, 32, "#9aa7ad");
  },
};

/** One small screen with the speed in large digits and the lamps below it, as on a trail bike. */
const trailScreen: Face = {
  width: 0.112,
  height: 0.068,
  corners: [[-0.056, -0.034, 0.01], [0.056, -0.034, 0.01], [0.056, 0.034, 0.01], [-0.056, 0.034, 0.01]],
  draw(pen, shown) {
    pen.fillStyle = LCD;
    pen.fillRect(16, 12, 326, 148);
    drawRevs(pen, shown.revs, [26, 42, 306, 26], LCD_INK, LCD_UNLIT);
    pen.fillStyle = LCD_INK;
    pen.fillRect(26, 46, 306, 3);
    write(pen, String(shown.kilometresPerHour), 164, 108, 112, LCD_INK, "800");
    if (shown.gear !== undefined) write(pen, String(shown.gear), 300, 86, 68, LCD_INK, "800");
    if (shown.time) write(pen, shown.time, 60, 72, 32, LCD_INK);
    write(pen, "km/h", 300, 138, 28, LCD_INK);
    drawFuel(pen, shown, 24, 118, 8, LCD_INK, LCD_UNLIT);
    drawArrow(pen, 48, 190, -1, shown.isLeftLit);
    drawLamps(pen, shown, 122, 190, 58);
    drawArrow(pen, 310, 190, 1, shown.isRightLit);
  },
};

/** The small computer on the bars of a bicycle. */
const bikeComputer: Face = {
  width: 0.05,
  height: 0.078,
  corners: [[-0.025, -0.039, 0.006], [0.025, -0.039, 0.006], [0.025, 0.039, 0.006], [-0.025, 0.039, 0.006]],
  draw(pen, shown) {
    pen.fillStyle = LCD;
    pen.fillRect(8, 10, 144, 230);
    if (shown.time) write(pen, shown.time, 80, 32, 34, LCD_INK);
    pen.fillStyle = LCD_INK;
    pen.fillRect(16, 52, 128, 3);
    write(pen, String(shown.kilometresPerHour), 80, 108, 108, LCD_INK, "800");
    write(pen, "km/h", 80, 160, 26, LCD_INK);
    pen.fillRect(16, 178, 128, 3);
    if (shown.gear === undefined) return;
    write(pen, String(shown.gear), 38, 212, 56, LCD_INK, "800");
    const step = 74 / shown.gears;
    for (let rung = 1; rung <= shown.gears; rung++) {
      pen.fillStyle = rung <= shown.gear ? LCD_INK : LCD_UNLIT;
      const height = 12 + rung * 3;
      pen.fillRect(68 + (rung - 1) * step, 232 - height, step - 2, height);
    }
    if (!shown.isSliding) return;
    pen.fillStyle = AMBER;
    pen.fillRect(8, 240, 144, 8);
  },
};

const NIGHT_BLUE = "#123a8c";
const NIGHT_UNLIT = "#1d4aa3";
/** A dark panel with one blue screen for the speed and the battery, and the lamps on both sides, as on an electric scooter. */
const chargeScreen: Face = {
  width: 0.216,
  height: 0.098,
  corners: [[-0.108, -0.049, 0.013], [0.108, -0.049, 0.013], [0.066, 0.049, 0.03], [-0.066, 0.049, 0.03]],
  draw(pen, shown) {
    pen.fillStyle = NIGHT_BLUE;
    pen.beginPath();
    for (const [x, y] of [[196, 26], [495, 26], [512, 44], [532, 226], [500, 276], [191, 276], [159, 226], [179, 44]] as const) pen.lineTo(x, y);
    pen.fill();
    write(pen, String(shown.kilometresPerHour), 404, 122, 158, INK, "800");
    write(pen, "km/h", 404, 212, 32, INK);
    drawCharge(pen, shown, 204, 64);
    if (shown.time) write(pen, shown.time, 254, 212, 48, INK);
    drawArrow(pen, 112, 112, -1, shown.isLeftLit);
    drawArrow(pen, 579, 112, 1, shown.isRightLit);
    drawHighBeam(pen, 100, 186, shown.isHighBeam);
    drawSlideLamp(pen, 590, 186, shown.isSliding);
    drawEngineLamp(pen, 604, 250, shown.hasStalled);
  },
};

/** A lying battery with its cells, and the percentage below it. */
function drawCharge(pen: Pen, { fuelSteps, charge, isFuelLow }: Shown, x: number, y: number): void {
  if (fuelSteps === undefined) return;
  const ink = isFuelLow ? RED : INK;
  pen.fillStyle = ink;
  pen.fillRect(x, y, 96, 40);
  pen.fillRect(x + 96, y + 12, 7, 16);
  for (let step = 0; step < FUEL_STEPS; step++) {
    pen.fillStyle = step < fuelSteps ? ink : NIGHT_UNLIT;
    pen.fillRect(x + 5 + step * 14.7, y + 5, 12, 30);
  }
  pen.fillStyle = NIGHT_BLUE;
  for (let gap = 0; gap <= FUEL_STEPS; gap++) pen.fillRect(x + 2.5 + gap * 14.7, y + 5, 2.5, 30);
  if (charge !== undefined) write(pen, `${charge}%`, x + 50, y + 74, 48, ink);
}

/** Share of the scale at which the first lamp lights. The last one is at the limiter. */
const SHIFT_FROM = 0.6;
const SHIFT_LAMPS = ["#37c871", "#37c871", "#37c871", "#37c871", AMBER, AMBER, AMBER, RED, RED, RED];

/** The screen of a race bike: lamps that say when to shift, one large gear, and the speed beside it. */
const raceScreen: Face = {
  width: 0.16,
  height: 0.092,
  corners: [[-0.08, -0.046, 0.007], [0.08, -0.046, 0.007], [0.08, 0.046, 0.007], [-0.08, 0.046, 0.007]],
  draw(pen, shown) {
    if (shown.revs) {
      const share = shown.revs.lit / shown.revs.bars;
      SHIFT_LAMPS.forEach((ink, index) => {
        pen.fillStyle = share > SHIFT_FROM + ((1 - SHIFT_FROM) * index) / SHIFT_LAMPS.length ? ink : UNLIT;
        pen.beginPath();
        pen.arc(68 + index * 56, 34, 17, 0, Math.PI * 2);
        pen.fill();
      });
    }
    drawRevs(pen, shown.revs, [32, 116, 576, 44]);
    if (shown.gear !== undefined) write(pen, String(shown.gear), 320, 218, 190, AMBER, "800");
    write(pen, String(shown.kilometresPerHour), 142, 196, 116, INK, "800");
    write(pen, "km/h", 142, 264, 34, "#9aa7ad");
    if (shown.time) write(pen, shown.time, 506, 172, 50, INK);
    drawFuel(pen, shown, 434, 222, 16);
    drawArrow(pen, 48, 330, -1, shown.isLeftLit);
    drawLamps(pen, shown, 214, 330, 72);
    drawArrow(pen, 592, 330, 1, shown.isRightLit);
  },
};

const FACES: Readonly<Record<string, Face>> = {
  matic: dialAndLcd,
  "matic-sport": dialAroundLcd,
  adventure: wideScreen,
  chopper: roundDial,
  "ayam-jago": revCluster,
  elang: raceScreen,
  niaga: utilityCluster,
  raja: twinDials,
  tawon: singleDial,
  trail: trailScreen,
  kilat: chargeScreen,
  sepeda: bikeComputer,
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
