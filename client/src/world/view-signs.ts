import type * as THREE from "three";
import type { Road } from "../sim/road/road";
import type { PhotoSpot } from "../sim/road/route";
import { servesCoffee, stallOn, VIEW_HALF_LENGTH, viewLots } from "../sim/road/roadside";
import { createBoards } from "./boards";

/** Metres before a lot that riders read about it, and the steps to a free place for the sign. */
const LEAD = 100;
const STEP = 5;
const LATEST = 50;
/** Metres between a sign and a stall, a lot or a bridge. */
const GAP = 10;
/** Metres before a landmark that its own sign stands. */
export const NAME_SIGN_LEAD = 25;
const OFFSET = 6.3;
const PICTURE = [512, 224] as const;
const CREAM = "#f4efe2";
const STEEL = 0x6d757a;
const WOOD = 0x6b4a2e;

/** Where riders on the left side of the road read about a view, in metres along the road. Undefined without a free place. */
export function signBefore(road: Road, { s }: PhotoSpot): number | undefined {
  const { stops, landmarks = [], bridges = [] } = road.route;
  const taken = [
    ...stops.filter(({ side }) => side < 0).map((stop) => [stop.s, stop.s]),
    ...landmarks.map((landmark) => [landmark.s - NAME_SIGN_LEAD, landmark.s - NAME_SIGN_LEAD]),
    ...road.lots.filter(({ side }) => side < 0).map(({ start, end }) => [start, end]), ...bridges.map(({ start, end }) => [start, end]),
  ] as [number, number][];
  const start = s - VIEW_HALF_LENGTH;
  for (let step = 0; step * STEP <= LATEST; step++) {
    for (const at of [start - LEAD + step * STEP, start - LEAD - step * STEP]) {
      if (at > GAP && taken.every(([from, to]) => at < from - GAP || at > to + GAP)) return at;
    }
  }
  return undefined;
}

function camera(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.fillRect(x - 34, y - 20, 68, 46);
  context.fillRect(x - 14, y - 30, 28, 12);
  context.globalCompositeOperation = "destination-out";
  context.beginPath();
  context.arc(x, y + 3, 16, 0, Math.PI * 2);
  context.fill();
  context.globalCompositeOperation = "source-over";
  context.beginPath();
  context.arc(x, y + 3, 9, 0, Math.PI * 2);
  context.fill();
}

function cup(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.fillRect(x - 24, y - 16, 40, 36);
  context.fillRect(x - 32, y + 24, 56, 6);
  context.lineWidth = 7;
  context.beginPath();
  context.arc(x + 17, y, 11, -Math.PI / 2, Math.PI / 2);
  context.stroke();
}

function arrow(context: CanvasRenderingContext2D, x: number, y: number, side: number): void {
  context.beginPath();
  context.moveTo(x + side * 30, y);
  context.lineTo(x, y - 24);
  context.lineTo(x, y + 24);
  context.fill();
  context.fillRect(x - (side > 0 ? 30 : 0), y - 8, 30, 16);
}

/** A brown tourist sign well before every view, and a wooden board with its name where riders pull off. */
export function createViewSigns(road: Road): THREE.Mesh[] {
  const spots = road.route.photoSpots ?? [];
  const lots = viewLots(road.route);
  const symbols = (context: CanvasRenderingContext2D, index: number, x: number, y: number) => {
    const stall = stallOn(road.route, lots[index]!);
    const hasCoffee = stall !== undefined && servesCoffee(stall);
    camera(context, hasCoffee ? x - 42 : x, y);
    if (hasCoffee) cup(context, x + 46, y);
  };
  const begin = (context: CanvasRenderingContext2D, ground: string) => {
    context.fillStyle = ground;
    context.fillRect(0, 0, ...PICTURE);
    context.fillStyle = context.strokeStyle = CREAM;
  };
  const title = (context: CanvasRenderingContext2D, name: string, y: number) => {
    context.font = "800 82px 'Barlow Condensed', sans-serif";
    context.fillText(name, PICTURE[0] / 2, y, 460);
  };
  const before = spots.flatMap((spot, picture) => {
    const s = signBefore(road, spot);
    return s === undefined ? [] : [{ s, d: -OFFSET, turn: 0.2, picture }];
  });
  const atLots = lots.map(({ start, side }, picture) => ({ s: start - 1, d: side * OFFSET, turn: -side * 0.2, picture }));
  return [
    ...createBoards(road, { width: 2.5, height: 1.1, middle: 2.3, posts: [-0.9, 0.9] }, before, STEEL, [...PICTURE, spots.length], (context, index) => {
      const { name, s, side } = spots[index]!;
      begin(context, "#5b3218");
      context.lineWidth = 6;
      context.strokeRect(10, 10, PICTURE[0] - 20, PICTURE[1] - 20);
      title(context, name, 100);
      symbols(context, index, side < 0 ? 390 : 122, 160);
      context.font = "800 62px 'Barlow Condensed', sans-serif";
      const metres = Math.round((s - VIEW_HALF_LENGTH - (signBefore(road, spots[index]!) ?? s)) / 10) * 10;
      context.fillText(`${metres} m`, side < 0 ? 205 : 307, 180);
      arrow(context, side < 0 ? 72 : 440, 160, side);
    }),
    ...createBoards(road, { width: 2.1, height: 0.92, middle: 1.35, posts: [-0.95, 0.95] }, atLots, WOOD, [...PICTURE, spots.length], (context, index) => {
      begin(context, "#6f4a2b");
      context.fillStyle = "#54361e";
      for (const y of [72, 148]) context.fillRect(0, y, PICTURE[0], 4);
      context.fillStyle = CREAM;
      title(context, spots[index]!.name, 102);
      symbols(context, index, PICTURE[0] / 2, 168);
    }),
  ];
}
