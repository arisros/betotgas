import type { BikeTuning } from "../sim/ride/tuning";
import type { RouteSpec } from "../sim/road/route";

/** What makes one engine sound unlike another. Single cylinder engines share a recording, which `tone` reshapes. */
export interface EngineSound {
  cylinders: number;
  /** Four without it. A two stroke fires on every turn, and never pops when the throttle shuts. */
  strokes?: 2 | 4;
  /** The size of the engine. A larger one sounds deeper. Missing on a bike without an engine. */
  cubicCentimetres?: number;
  /** Degrees the crank turns from the first firing of a twin to the second. 360 without it, which is even. */
  secondFiringDegrees?: number;
  /** Without it a single cylinder four stroke has its own recording, and every other engine is synthesized. */
  recording?: "commuter-single" | "inline-four" | "scooter-two-stroke" | "sport-single" | "sport-two-stroke" | "trail-single" | "v-twin";
  /** What the silencer does to the sharp tones. -6 without it, which is a quiet bike, and above 0 is an open pipe. */
  trebleDecibels?: number;
  idleRpm: number;
  limiterRpm: number;
  /** Tones the exhaust rings with at every firing. Phone speakers play nothing below about 250 hertz. */
  exhaust: readonly { hertz: number; decaySeconds: number; gain: number }[];
  /** What the muffler adds to the recording or takes from it, around each frequency. Empty plays it as recorded. */
  tone: readonly { hertz: number; sharpness: number; decibels: number }[];
  /** 0 to 1 each. */
  crackle: number;
  intake: number;
  valves: number;
  beltWhine: number;
  /** Set on a bicycle, which is heard by its chain, freewheel and gears. The rpm are then those of the cranks. */
  isPedalled?: true;
  /** Set on an electric bike, whose idle is 0 rpm. It sounds like a motor, and the dashboard shows a battery instead of fuel. */
  isElectric?: true;
}

export interface HornSound {
  /** Notes that sound together. One is a small scooter horn, two that nearly agree sound larger. */
  hertz: readonly number[];
  /** Tones above this many hertz are dulled. */
  brightness: number;
}

type Point = readonly [x: number, y: number, z: number];

/** Where the rider and the panels meet the model, in metres. Forward is -Z and the left side mirrors the right. */
export interface BikeFit {
  /** Of both wheels, or of the rear one when `frontWheelRadius` is set. */
  wheelRadius: number;
  frontWheelRadius?: number;
  rightGrip: Point;
  rightFootrest: Point;
  /** Set on a flat floor, where a rider stands straight up, and aims along a straight road, instead of crouching on the pegs. */
  standsUpright?: boolean;
  /** Metres the seat is lower than the usual 0.77, as on a chopper. */
  seatDrop?: number;
  /** Radians the seated rider leans further ahead than on a motorbike, to reach the bars of a racing bicycle. */
  leansAhead?: number;
  /** Radians the hands turn their thumbs up, on the hoods of a racing bicycle. */
  gripRoll?: number;
  /** Metres between the axles of the model, when it is not the usual 1.32. */
  wheelbase?: number;
  /** On a bicycle, where the feet go round instead of resting. */
  pedals?: PedalFit;
  /** Set `turnsWithBars` when the model's instruments sit on the handlebar instead of the body. */
  dashboard: { position: Point; tilt: number; turnsWithBars?: boolean };
  plate: { position: Point; tilt: number };
  /** On the front, carried up and down with the front wheel. A bicycle has none. */
  frontPlate?: { position: Point; tilt: number };
  suspension: SuspensionFit;
}

/** The middle of the cranks, how long they are, and how far the middle of each pedal is to the side. */
export interface PedalFit {
  cranks: readonly [y: number, z: number];
  length: number;
  side: number;
}

type SidePoint = readonly [y: number, z: number];

/** How the springs of the detailed model move. Points are seen from the side in the model's own frame, where forward is +Z. */
export interface SuspensionFit {
  /** Radians the fork leans back. */
  rake: number;
  armPivot: SidePoint;
  /** Names of the parts that swing with the rear wheel. On a scooter that includes the engine. */
  armParts: readonly string[];
  /** The end of the shock on the body and the one on the swing arm. */
  shockTop: SidePoint;
  shockFoot: SidePoint;
  shockParts: readonly string[];
  /** Set without any springs, so the whole bike goes over a bump. */
  isRigid?: true;
  /** How far the springs can move, as a share of a road bike's. 1 without it, and more on a trail bike. */
  travel?: number;
}

/** Ids are lowercase letters, digits and dashes, at most 24, because other phones receive them. */
export interface BikeSpec {
  id: string;
  name: string;
  /** The paint it comes in, one of the menu's colours. The rider can still pick another. */
  color?: string;
  /** Addresses of the detailed model and the one for a distance. */
  near: string;
  far: string;
  fit: BikeFit;
  tuning: BikeTuning;
  sound: EngineSound;
  horn: HornSound;
}

export interface OutfitSpec {
  id: string;
  name: string;
  body: "male" | "female";
  /** Names from the wardrobe, such as `touring` for `jaket_touring.glb`. */
  jacket: string;
  helmet: string;
  gloves: string;
  /** What shows below the helmet. */
  hair?: string;
  /** Replaces the colour of a rider material, by its name in the model. */
  colors: Partial<Record<"jacket" | "helmet" | "visor" | "denim" | "dark" | "skin" | "boot" | "boot_trim" | "sole", string>>;
}

export interface Catalog<Spec> {
  all: readonly Spec[];
  /** Falls back to the first entry, since a friend may own something this version does not know. */
  get(id: string | undefined): Spec;
}

function catalogOf<Spec extends { id: string }>(files: Record<string, { default: Spec }>, firstId: string): Catalog<Spec> {
  const all = Object.values(files).map((file) => file.default).sort((a, b) => Number(b.id === firstId) - Number(a.id === firstId));
  return { all, get: (id) => all.find((spec) => spec.id === id) ?? all[0]! };
}

/** Every file in these folders is found by itself, so adding one needs no other change. */
export const BIKES = catalogOf<BikeSpec>(import.meta.glob("./bikes/*.ts", { eager: true }), "matic");
export const ROUTES = catalogOf<RouteSpec>(import.meta.glob("./routes/*.ts", { eager: true }), "bukit-kopi");
export const OUTFITS = catalogOf<OutfitSpec>(import.meta.glob("./outfits/*.ts", { eager: true }), "touring");
