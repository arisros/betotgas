/** An arm of a rider who is off the bike, in lengths of that arm from its shoulder. Aside is away from the body. */
export interface ArmStance {
  aside: number;
  up: number;
  ahead: number;
  /** Where the elbow points, in the same directions. */
  elbowAside: number;
  elbowUp: number;
  elbowAhead: number;
  /** Radians the hand rolls about the forearm. 0 has the palm to the back on a hanging arm, and a quarter turn to the leg. */
  roll: number;
  /** Radians the hand bends at the wrist, towards the thumb. */
  wrist: number;
  /** 0 is a fist and 1 a flat hand. */
  open: number;
  /** From 0 to 1, how much the hand makes each of these signs. */
  peace: number;
  metal: number;
  thumb: number;
}

/** A foot, in metres from the ground below the hips. */
export interface LegStance {
  aside: number;
  ahead: number;
  /** Of the sole. */
  up: number;
  /** Radians the heel is up. */
  heel: number;
  kneeAside: number;
}

/** A body that touches nothing of the bike. Angles are radians. */
export interface Stance {
  /** Height of the hips, where 1 has the legs straight. */
  hips: number;
  /** From 0 on the feet to 1 with the weight on a seat. */
  seated: number;
  /** Metres of the seat above the ground. */
  seat: number;
  hipsAhead: number;
  hipsRight: number;
  /** Forward, to the right and turned to the right. */
  lean: number;
  tilt: number;
  turn: number;
  /** How much further the chest goes than the hips. */
  chestLean: number;
  chestTilt: number;
  chestTurn: number;
  nod: number;
  headTilt: number;
  look: number;
  left: ArmStance;
  right: ArmStance;
  leftLeg: LegStance;
  rightLeg: LegStance;
}

type Numbers<Part> = { [Name in keyof Part]?: Part[Name] extends number ? number : Numbers<Part[Name]> };

const HANGING: ArmStance = { aside: 0.2, up: -0.95, ahead: 0.08, elbowAside: 0.35, elbowUp: 0, elbowAhead: -1, roll: 1.3, wrist: 0, open: 0.35, peace: 0, metal: 0, thumb: 0 };
const PLANTED: LegStance = { aside: 0.13, ahead: 0, up: 0, heel: 0, kneeAside: 0.12 };
export const STANDING: Stance = {
  hips: 1, seated: 0, seat: 0, hipsAhead: 0, hipsRight: 0,
  lean: 0, tilt: 0, turn: 0, chestLean: 0, chestTilt: 0, chestTurn: 0, nod: 0, headTilt: 0, look: 0,
  left: HANGING, right: HANGING, leftLeg: PLANTED, rightLeg: PLANTED,
};

const ON_HIP = { aside: -0.01, up: -0.66, ahead: 0.06, elbowAside: 1, elbowUp: 0.1, elbowAhead: -0.55, roll: 0.5, open: 0.3 };
const ON_KNEE = { aside: -0.04, up: -0.8, ahead: 0.5, elbowAside: 0.5, elbowUp: -0.5, elbowAhead: -0.5, roll: 0.2, open: 0.5 };

function change<Part extends object>(part: Part, by: Numbers<Part>): Part {
  const changed = { ...part } as Record<string, unknown>;
  for (const [name, value] of Object.entries(by)) {
    changed[name] = typeof value === "number" ? value : change(changed[name] as object, value as object);
  }
  return changed as Part;
}

const stance = (by: Numbers<Stance>, from = STANDING) => change(from, by);

/** The stance at `share` of the way from one to another. */
export function mixStances<Part extends object>(from: Part, to: Part, share: number): Part {
  const mixed = {} as Record<string, unknown>;
  for (const [name, start] of Object.entries(from)) {
    const end = (to as Record<string, unknown>)[name];
    mixed[name] = typeof start === "number" ? start + ((end as number) - start) * share : mixStances(start as object, end as object, share);
  }
  return mixed as Part;
}

const SITTING = stance({
  seated: 1, lean: 0.1, chestLean: 0.08, left: ON_KNEE, right: ON_KNEE,
  leftLeg: { aside: 0.16, ahead: 0.37, kneeAside: 0.25 }, rightLeg: { aside: 0.15, ahead: 0.3, kneeAside: 0.25 },
});
const CUP_IN_LAP = { aside: -0.12, up: -0.42, ahead: 0.55, elbowAside: 0.45, elbowUp: -0.9, elbowAhead: -0.2, roll: 1.45, open: 0 };
const CUP_AT_LIPS = { aside: -0.3, up: 0.24, ahead: 0.28, elbowAside: 0.55, elbowUp: -0.9, elbowAhead: 0.1, roll: 1.45, open: 0 };

/** What the rider does with the cup, which the right hand holds. */
const HOLDING_CUP = stance({ right: CUP_IN_LAP }, SITTING);
const DRINKING = stance({ right: CUP_AT_LIPS, nod: -0.16, lean: 0.03 }, SITTING);

interface Key {
  /** Seconds to get here from the stance before, and then to stay. */
  reach: number;
  hold: number;
  stance: Stance;
}

const HANDS_ON_HIPS = stance({ left: ON_HIP, right: ON_HIP });
const ARMS_UP = { aside: -0.1, up: 0.96, ahead: 0.02, elbowAside: 1, elbowUp: 0, elbowAhead: 0.1, roll: -1.2, open: 0.9 };

/** Loosens what hurts after hours on the saddle: the neck, the back, the sides and the knees. */
const STRETCHES: readonly Key[] = [
  { reach: 0.7, hold: 0.2, stance: HANDS_ON_HIPS },
  { reach: 0.7, hold: 0.5, stance: stance({ headTilt: 0.42 }, HANDS_ON_HIPS) },
  { reach: 1, hold: 0.5, stance: stance({ headTilt: -0.42 }, HANDS_ON_HIPS) },
  { reach: 0.9, hold: 0.9, stance: stance({ hipsAhead: 0.09, lean: -0.12, chestLean: -0.24, nod: -0.25 }, HANDS_ON_HIPS) },
  { reach: 1, hold: 0.5, stance: stance({ left: ARMS_UP, right: ARMS_UP, chestLean: -0.08, nod: -0.15 }) },
  { reach: 0.8, hold: 0.7, stance: stance({ left: ARMS_UP, right: ARMS_UP, hipsRight: -0.05, tilt: 0.1, chestTilt: 0.24, headTilt: 0.1 }) },
  { reach: 1.1, hold: 0.7, stance: stance({ left: ARMS_UP, right: ARMS_UP, hipsRight: 0.05, tilt: -0.1, chestTilt: -0.24, headTilt: -0.1 }) },
  {
    reach: 1, hold: 1.1,
    stance: stance({
      hipsRight: -0.07, lean: 0.06, left: { aside: 0.75, up: -0.35, ahead: 0.25, roll: 0.2, open: 0.8 },
      right: { aside: 0.04, up: -0.86, ahead: -0.42, elbowAside: 0.6, elbowAhead: -1, roll: 1.2, open: 0 },
      leftLeg: { aside: 0.05 }, rightLeg: { aside: 0.12, ahead: -0.3, up: 0.45, heel: 1.5, kneeAside: 0.05 },
    }),
  },
  { reach: 0.9, hold: 0, stance: STANDING },
];
const DRINKS: readonly Key[] = [
  { reach: 0, hold: 2.6, stance: HOLDING_CUP },
  { reach: 0.9, hold: 1.3, stance: DRINKING },
  { reach: 1, hold: 2.2, stance: stance({ look: 0.5 }, HOLDING_CUP) },
  { reach: 1, hold: 0, stance: HOLDING_CUP },
];

const secondsOf = (keys: readonly Key[]) => keys.reduce((sum, { reach, hold }) => sum + reach + hold, 0);
export const STRETCH_SECONDS = secondsOf(STRETCHES);
const DRINK_SECONDS = secondsOf(DRINKS);

const eased = (share: number) => share * share * (3 - 2 * share);

function along(keys: readonly Key[], from: Stance, seconds: number): Stance {
  let before = from;
  let left = seconds;
  for (const { reach, hold, stance } of keys) {
    if (left < reach) return mixStances(before, stance, eased(left / reach));
    if (left < reach + hold) return stance;
    left -= reach + hold;
    before = stance;
  }
  return before;
}

const SPREAD = { aside: 0.85, up: 0.38, ahead: 0.12, elbowAside: 0, elbowUp: -1, elbowAhead: -0.3, roll: 1, open: 1 };
const CROSSED = { aside: -0.42, up: -0.12, ahead: 0.5, elbowAside: 0.7, elbowUp: -1, elbowAhead: 0, roll: 2.15, metal: 1 };

/** How riders stand for a picture, as people do on tour in Indonesia. */
const PICTURES = {
  wide: stance({ chestLean: -0.1, nod: -0.1, leftLeg: { aside: 0.2 }, rightLeg: { aside: 0.2 }, left: SPREAD, right: SPREAD }),
  folded: stance({
    chestLean: -0.05, leftLeg: { aside: 0.17 }, rightLeg: { aside: 0.17 },
    left: { aside: -0.44, up: -0.34, ahead: 0.44, elbowAside: 1, elbowUp: -0.8, elbowAhead: 0.3, roll: 1.55, open: 0.45 },
    right: { aside: -0.4, up: -0.43, ahead: 0.34, elbowAside: 1, elbowUp: -0.8, elbowAhead: 0.3, roll: 1.5, open: 0.3 },
  }),
  behind: stance({
    chestLean: -0.08, leftLeg: { aside: 0.16 }, rightLeg: { aside: 0.16 },
    left: { aside: -0.28, up: -0.74, ahead: -0.34, elbowAside: 1, elbowUp: 0, elbowAhead: -0.5, roll: 0.85, open: 0.5 },
    right: { aside: -0.28, up: -0.66, ahead: -0.38, elbowAside: 1, elbowUp: 0, elbowAhead: -0.5, roll: 0.9, open: 0.1 },
  }),
  peace: stance({
    hipsRight: 0.03, headTilt: 0.06,
    right: { aside: 0.2, up: 0.14, ahead: 0.45, elbowAside: 0.5, elbowUp: -1, elbowAhead: 0, roll: -0.3, peace: 1 },
  }),
  peaceBack: stance({
    hipsRight: -0.03, headTilt: -0.06,
    right: { aside: 0.1, up: 0.02, ahead: 0.48, elbowAside: 0.7, elbowUp: -1, elbowAhead: 0, roll: 2.6, peace: 1 },
  }),
  thumbChest: stance({
    hipsRight: 0.02,
    right: { aside: -0.22, up: -0.3, ahead: 0.52, elbowAside: 0.8, elbowUp: -0.8, elbowAhead: 0, roll: 1.6, wrist: -0.3, thumb: 1 },
  }),
  thumbAhead: stance({
    lean: 0.03, chestTurn: -0.12,
    right: { aside: 0.02, up: -0.12, ahead: 0.9, elbowAside: 0.3, elbowUp: -1, elbowAhead: 0, roll: 1.55, wrist: -0.35, thumb: 1 },
  }),
  metal: stance({ chestLean: -0.06, nod: -0.06, leftLeg: { aside: 0.18 }, rightLeg: { aside: 0.18 }, left: CROSSED, right: { ...CROSSED, ahead: 0.62 } }),
} satisfies Record<string, Stance>;
export type PicturePose = keyof typeof PICTURES;
export const PICTURE_POSES = Object.keys(PICTURES) as PicturePose[];

/** On one knee, so those behind can be seen. */
const KNEELING = {
  hips: 0.56, leftLeg: { aside: 0.14, ahead: 0.34, kneeAside: 0.15 }, rightLeg: { aside: 0.12, ahead: -0.36, up: 0.1, heel: 1.25, kneeAside: 0.1 },
};

/** What a rider does off the bike. Everything follows from these numbers, so every phone shows the same. */
export type Rest =
  | { act: "stand" | "stretch"; seconds: number }
  | { act: "sit" | "drink"; seconds: number; seat: number }
  | { act: "picture"; seconds: number; pose: PicturePose; isLow: boolean };

const BREATHS_PER_SECOND = 0.26;

function breathing(still: Stance, seconds: number): Stance {
  const breath = Math.sin(seconds * BREATHS_PER_SECOND * 2 * Math.PI);
  return { ...still, chestLean: still.chestLean - 0.012 * breath, nod: still.nod + 0.01 * breath };
}

export function stanceOf(rest: Rest): Stance {
  const { seconds } = rest;
  switch (rest.act) {
    case "stand":
      return breathing(stance({ hipsRight: 0.035 * Math.sin(seconds * 0.5), look: 0.25 * Math.sin(seconds * 0.37) }), seconds);
    case "stretch":
      return breathing(along(STRETCHES, STANDING, seconds), seconds);
    case "sit":
      return breathing({ ...SITTING, seat: rest.seat, look: 0.3 * Math.sin(seconds * 0.4) }, seconds);
    case "drink":
      return breathing({ ...along(DRINKS, HOLDING_CUP, seconds % DRINK_SECONDS), seat: rest.seat }, seconds);
    case "picture":
      return breathing(rest.isLow ? stance(KNEELING, PICTURES[rest.pose]) : PICTURES[rest.pose], seconds);
  }
}
