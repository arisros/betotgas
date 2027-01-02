/** What rises or falls beside the road. Flat is level with it, as in fields and villages. */
export type Bank = "cliff" | "valley" | "flat";

/** An oval place on the tarmac, in metres. The middle is at `s` and `d`. */
export interface Patch {
  s: number;
  d: number;
  /** Along the road. */
  length: number;
  width: number;
}

/** A hole in the tarmac. */
export interface Pothole extends Patch {
  depth: number;
}

export interface Stretch {
  start: number;
  end: number;
}

/** A large building on level land of its own, with a lawn down to the road. */
export interface Building {
  /** The name of its model file. */
  model: string;
  s: number;
  d: number;
  /** Radians to the left, from facing the road. */
  turn: number;
  /** Metres of its floor above the road at `s`. */
  height: number;
  /** Metres of level land around it. */
  radius: number;
  /** Only a small plot of its own: the level land ends close around it, and no cliff makes way for a garden. */
  plot?: boolean;
  /** Two lines on a wall beside the road, before the building. */
  sign?: readonly [string, string];
}

/** Still water seen from the road, such as a reservoir. */
export interface Water {
  /** Metres of the surface above the road at the start, so below 0 for water lower than that. */
  level: number;
  /** The corners of the shore in order, as world x and z. The road starts at 0, 0 and heads towards -Z. */
  shore: readonly (readonly [x: number, z: number])[];
  /** Where the road runs on the dam that holds the water, and the side the water is on. */
  dam?: Stretch & { side: -1 | 1; sign?: HillSign };
}

/** Large letters standing on a hillside, facing riders who come from below `s`. */
export interface HillSign {
  text: string;
  s: number;
  d: number;
  /** Metres of their foot above the road at `s`. */
  height: number;
}

/**
 * A second way that leaves the road and comes back to it further on. The rider takes it by riding into it.
 * Metres in here, other than `at` and `rejoin`, count along the fork from where it leaves.
 */
export interface Fork {
  name: string;
  /** Metres along the road where it leaves and where it comes back. */
  at: number;
  rejoin: number;
  /** The side of the road it leaves on. 1 is right. */
  side: -1 | 1;
  /** Metres from the centre line to the edge of the tarmac. */
  halfWidth: number;
  /** As in `RouteSpec`. The shape is bent to meet the road at both ends, so it only has to come close. */
  segments: RouteSpec["segments"];
  slope: RouteSpec["slope"];
  banks?: RouteSpec["banks"];
  landmarks?: RouteSpec["landmarks"];
  stops?: readonly Stop[];
  potholes?: readonly Pothole[];
  gravel?: readonly Patch[];
}

/**
 * A race track that comes back to its own start. Nobody else is on it, and there is open ground to run off on.
 * The route ends a short straight before its start, and the road closes that gap by itself, so draw the lap to fit.
 */
export interface Circuit {
  /** Metres from the centre line to the edge of the tarmac. */
  halfWidth: number;
}

/** How the sky looks. "bright" has the sun high, and "overcast" is a closed grey sky that fits rain. */
export type SkyKind = "sunrise" | "morning" | "bright" | "cloudy" | "overcast" | "dusk" | "sunset";

/** What riders came to see, such as a river. Every camera at the spot is aimed at it. */
export interface Sight {
  s: number;
  d: number;
  /** Metres above the road at the spot, so below 0 for a valley. */
  height: number;
}

/** A place beside the road worth getting off the bike for, with a lot to pull off on. A warung on the lot serves coffee. */
export interface PhotoSpot {
  name: string;
  s: number;
  /** The side with the view. 1 is right. */
  side: -1 | 1;
  /** Straight off the road and below it without one. No tall plant grows before it. */
  sight?: Sight;
}

/** Everything that makes one road different from another. */
export interface RouteSpec {
  /** Lowercase letters, digits and dashes, at most 24. Sent to the server. */
  id: string;
  name: string;
  /** Who to credit for the shape of the road. Show it wherever the route is chosen. */
  credit?: string;
  /** Metres above the horizon at the start. */
  startHeight: number;
  /** [length, radius] in whole metres of length, where a positive radius bends right and 0 is straight. */
  segments: readonly (readonly [number, number])[];
  /** Rise over run, where each wave adds height * sin(s / length), or measured heights at an even spacing. */
  slope:
    | { average: number; waves: readonly { height: number; length: number }[] }
    | { spacing: number; heights: readonly number[] };
  /** Each entry holds from its start to the next one. Without it, the cliff is on the right and the valley on the left. */
  banks?: readonly { start: number; left: Bank; right: Bank }[];
  /**
   * What grows beside the road. The highland has pines instead of bananas and palms.
   * The mountain, above about 1,500 m, is a forest without bamboo and taro. Lowland without it.
   */
  climate?: "lowland" | "highland" | "mountain";
  /** The time of day. Warm late afternoon without it. */
  air?: "dusk" | "morning";
  /**
   * How the sky changes along the way, in the order it is passed. It reaches each one at its `s` and changes evenly
   * in between, so name a sky twice to hold it. It depends on the place only, so friends side by side see the same.
   */
  skies?: readonly { s: number; sky: SkyKind }[];
  /** A single mountain on the horizon. Both are radians: right of the direction the road starts in, and above the horizon. */
  mountain?: { bearing: number; rise: number };
  /**
   * The hills all round, measured from one place on the road. Radians above the horizon at even steps,
   * clockwise from the direction the road starts in. It takes the place of `mountain`.
   */
  skyline?: readonly number[];
  /** Where tall forest trees stand thick on both sides. */
  forest?: readonly Stretch[];
  /** Where tea covers the slopes on both sides. */
  tea?: readonly Stretch[];
  /** Rice terraces on one side. A side of 1 is right. A cliff, a building or a stop leaves a gap in them. */
  paddies?: readonly (Stretch & { side: -1 | 1 })[];
  /** Where mist closes in. It is thickest in the middle of a stretch. */
  mist?: readonly Stretch[];
  /** Known places and bends in the order they are passed. The map names them. */
  landmarks?: readonly { s: number; name: string }[];
  /** Where riders stop for a picture, in the order they are passed. */
  photoSpots?: readonly PhotoSpot[];
  buildings?: readonly Building[];
  water?: Water;
  /** Bridges, whose railings stand along both sides. */
  bridges?: readonly Stretch[];
  speedBumps: readonly number[];
  potholes?: readonly Pothole[];
  /** Loose stones on dry tarmac. The rain washes them away, so keep them out of `wetZone`. */
  gravel?: readonly Patch[];
  wetZone: Stretch;
  /** Black and white posts behind the rail, where the land falls away. */
  guidePosts?: boolean;
  stops: readonly Stop[];
  fork?: Fork;
  circuit?: Circuit;
}

/** A flat place beside the road with a warung, or with the stall that has this model file. A side of 1 is right. */
export interface Stop {
  s: number;
  side: -1 | 1;
  stall?: string;
}
