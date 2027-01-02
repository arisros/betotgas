import { Color, Vector3 } from "three";
import type { RouteSpec, SkyKind } from "../sim/road/route";

/** The colours of a clear day, when one can see far. Mist and rain hide them. */
export interface ClearView {
  /** The little haze there is, at the far end of the road and at the foot of the mountains. */
  distance: Color;
  zenith: Color;
  thinCloud: Color;
  thickCloud: Color;
  /** From the farthest row of mountains to the nearest: pale blue to blue-green. */
  ridges: readonly [Color, Color, Color];
  mountain: Color;
  /** The measured hills of a place, the nearest forest on the horizon. */
  forest: Color;
}

/** The colours and the sun of a time of day. */
export interface Air {
  clear: ClearView;
  haze: Color;
  mist: Color;
  zenith: Color;
  /** Towards the sun. */
  sunDirection: Vector3;
  sunlight: Color;
  sunStrength: number;
  glow: Color;
  glowStrength: number;
  /** Higher keeps the glow closer to the sun. */
  glowSharpness: number;
  fromSky: Color;
  fromGround: Color;
  skylight: number;
  thinCloud: Color;
  thickCloud: Color;
  /** From the farthest row of mountains to the nearest. */
  ridges: readonly [Color, Color, Color];
  /** How high those rows stand, where 1 is the height for the dusk. */
  ridgeHeight: number;
  mountain: Color;
  /** From 0, a few small clouds, to 1, a closed sky. */
  cloudiness: number;
  /** The disc of the sun and the light round it. Brighter than white, and black when clouds hide it. */
  sunDisc: Color;
  /** How dark cast shadows are. */
  shadows: number;
  /** How brightly paint and water mirror the sky. */
  reflections: number;
  /** How far lamps stand out, from 0 in bright daylight to 1 at dusk. */
  dim: number;
}

/** Mixed in the light the shaders work in, so these are not hex colours. */
const linear = (red: number, green: number, blue: number) => new Color().setRGB(red, green, blue);

const colors = (...hex: [number, number, number]) => hex.map((value) => new Color(value)) as [Color, Color, Color];

const DUSK: Air = {
  clear: {
    distance: new Color(0x9db2c8),
    zenith: new Color(0x3d74b8),
    thinCloud: linear(1, 0.88, 0.72),
    thickCloud: linear(0.42, 0.44, 0.58),
    ridges: colors(0x8ea6c2, 0x688a9c, 0x466b66),
    mountain: new Color(0x587599),
    forest: new Color(0x3c6058),
  },
  haze: new Color(0xdcbd92),
  mist: new Color(0xc6cac8),
  zenith: new Color(0x6f95b5),
  sunDirection: new Vector3(-0.22, 0.3, -1).normalize(),
  sunlight: new Color(0xffcb80),
  sunStrength: 3.2,
  glow: new Color(0xffb565),
  glowStrength: 0.45,
  glowSharpness: 8,
  fromSky: new Color(0xe9dfcf),
  fromGround: new Color(0x5d5a3c),
  skylight: 2.3,
  thinCloud: linear(1, 0.78, 0.52),
  thickCloud: linear(0.36, 0.33, 0.35),
  ridges: colors(0xb3a596, 0x9c9080, 0x837b69),
  ridgeHeight: 1,
  mountain: new Color(0xa89b8d),
  cloudiness: 0.5,
  sunDisc: linear(5, 3.6, 1.9),
  shadows: 0.8,
  reflections: 0.55,
  dim: 1,
};

const MORNING: Air = {
  clear: {
    distance: new Color(0x93b6d6),
    zenith: new Color(0x2a70c4),
    thinCloud: linear(1, 0.96, 0.92),
    thickCloud: linear(0.48, 0.57, 0.74),
    ridges: colors(0x82a8cc, 0x578da6, 0x357068),
    mountain: new Color(0x47709c),
    forest: new Color(0x2f6255),
  },
  haze: new Color(0xc9d3d8),
  mist: new Color(0xcfd8dc),
  zenith: new Color(0x5a8cc0),
  sunDirection: new Vector3(0.95, 0.3, -0.3).normalize(),
  sunlight: new Color(0xffc98c),
  sunStrength: 3.9,
  glow: new Color(0xffa566),
  glowStrength: 0.62,
  glowSharpness: 3.5,
  fromSky: new Color(0xd9e4ee),
  fromGround: new Color(0x4d5a45),
  skylight: 1.9,
  thinCloud: linear(1, 0.86, 0.76),
  thickCloud: linear(0.5, 0.54, 0.62),
  ridges: colors(0xa3b6c4, 0x829bac, 0x627d8c),
  ridgeHeight: 0.6,
  mountain: new Color(0x7f98ad),
  cloudiness: 0.5,
  sunDisc: linear(5, 3.6, 1.9),
  shadows: 0.8,
  reflections: 0.55,
  dim: 0.5,
};

/** The sun just over the hills in the east, with pink clouds over a pale sky. */
const SUNRISE: Air = {
  ...MORNING,
  clear: {
    distance: new Color(0xe3b59c),
    zenith: new Color(0x4c6fa8),
    thinCloud: linear(1, 0.66, 0.5),
    thickCloud: linear(0.5, 0.36, 0.46),
    ridges: colors(0xb99aa6, 0x86798f, 0x4d5a68),
    mountain: new Color(0x76708f),
    forest: new Color(0x42504f),
  },
  haze: new Color(0xe0bfa8),
  sunDirection: new Vector3(0.95, 0.25, -0.42).normalize(),
  sunlight: new Color(0xffb078),
  sunStrength: 3.7,
  glow: new Color(0xff8a4a),
  glowStrength: 1.9,
  glowSharpness: 5,
  fromSky: new Color(0xe4cdc4),
  fromGround: new Color(0x5a5048),
  skylight: 1.75,
  cloudiness: 0.56,
  sunDisc: linear(6, 3.2, 1.5),
  shadows: 0.7,
  dim: 0.85,
};

/** Before noon, with the sun high, crisp shadows and a few white clouds. */
const BRIGHT: Air = {
  ...MORNING,
  clear: {
    distance: new Color(0xa4c4de),
    zenith: new Color(0x1f63bd),
    thinCloud: linear(1.05, 1.03, 1),
    thickCloud: linear(0.62, 0.7, 0.82),
    ridges: colors(0x86aed2, 0x5591a8, 0x35745f),
    mountain: new Color(0x4a78a2),
    forest: new Color(0x2f6a50),
  },
  sunDirection: new Vector3(0.5, 0.74, -0.45).normalize(),
  sunlight: new Color(0xfff0d8),
  sunStrength: 4.3,
  glow: new Color(0xffe2b8),
  glowStrength: 0.4,
  glowSharpness: 5,
  fromSky: new Color(0xdcebf8),
  fromGround: new Color(0x5a6648),
  skylight: 2,
  cloudiness: 0.38,
  sunDisc: linear(6, 5.4, 4.2),
  shadows: 0.85,
  dim: 0.3,
};

/** Large clouds that let the sun through now and then. */
const CLOUDY: Air = {
  ...BRIGHT,
  clear: {
    distance: new Color(0xb2c2cf),
    zenith: new Color(0x4f7fb4),
    thinCloud: linear(0.98, 0.97, 0.96),
    thickCloud: linear(0.44, 0.49, 0.57),
    ridges: colors(0x93abbf, 0x6b8b98, 0x476b62),
    mountain: new Color(0x607f97),
    forest: new Color(0x3c6155),
  },
  haze: new Color(0xc4cdd2),
  sunDirection: new Vector3(0.28, 0.68, -0.68).normalize(),
  sunlight: new Color(0xfff0dc),
  sunStrength: 2.7,
  glowStrength: 0.25,
  skylight: 2.2,
  cloudiness: 0.72,
  sunDisc: linear(3, 2.8, 2.4),
  shadows: 0.6,
  dim: 0.5,
};

/** A closed grey sky, with soft light from everywhere. */
const OVERCAST: Air = {
  ...CLOUDY,
  clear: {
    distance: new Color(0xa3adb3),
    zenith: new Color(0x7b8a98),
    thinCloud: linear(0.62, 0.66, 0.7),
    thickCloud: linear(0.2, 0.23, 0.28),
    ridges: colors(0x8c9ba5, 0x6b7f84, 0x4c6460),
    mountain: new Color(0x66798a),
    forest: new Color(0x40594f),
  },
  haze: new Color(0xa9b2b7),
  mist: new Color(0xbac3c7),
  zenith: new Color(0x76848f),
  sunDirection: new Vector3(0.05, 0.6, -0.8).normalize(),
  sunlight: new Color(0xe6ecf0),
  sunStrength: 1.1,
  glow: new Color(0xdfe6ea),
  glowStrength: 0.08,
  fromSky: new Color(0xcfd9e1),
  fromGround: new Color(0x50564c),
  skylight: 2.1,
  thinCloud: linear(0.6, 0.64, 0.67),
  thickCloud: linear(0.19, 0.22, 0.26),
  ridges: colors(0x97a3aa, 0x7d8b91, 0x647377),
  mountain: new Color(0x7d8b95),
  cloudiness: 1,
  sunDisc: linear(0, 0, 0),
  shadows: 0.25,
  reflections: 0.45,
  dim: 0.85,
};

/** The sun on the hills, with a burning sky under deep blue. */
const SUNSET: Air = {
  ...DUSK,
  clear: {
    distance: new Color(0xcf9580),
    zenith: new Color(0x3a4f8c),
    thinCloud: linear(1, 0.5, 0.28),
    thickCloud: linear(0.38, 0.24, 0.36),
    ridges: colors(0xa97f86, 0x705f78, 0x40495a),
    mountain: new Color(0x6a587a),
    forest: new Color(0x3c4747),
  },
  haze: new Color(0xd99c74),
  mist: new Color(0xbfb0aa),
  zenith: new Color(0x5d6590),
  sunDirection: new Vector3(-0.3, 0.24, -1).normalize(),
  sunlight: new Color(0xff9a58),
  sunStrength: 3.6,
  glow: new Color(0xff6a2c),
  glowStrength: 2.1,
  glowSharpness: 7,
  fromSky: new Color(0xe2bfae),
  fromGround: new Color(0x54483e),
  skylight: 1.8,
  cloudiness: 0.58,
  sunDisc: linear(6, 2.6, 1),
  shadows: 0.7,
};

export const AIRS: Record<SkyKind, Air> = {
  sunrise: SUNRISE, morning: MORNING, bright: BRIGHT, cloudy: CLOUDY, overcast: OVERCAST, dusk: DUSK, sunset: SUNSET,
};

export interface SkyBlend {
  from: SkyKind;
  to: SkyKind;
  /** From 0, all `from`, to 1, all `to`. */
  share: number;
}

/** The sky over a place on the road. */
export function skyAt({ air = "dusk", skies = [] }: Pick<RouteSpec, "air" | "skies">, s: number): SkyBlend {
  const next = skies.findIndex((stop) => stop.s > s);
  if (next <= 0) {
    const only = (next === 0 ? skies[0] : skies.at(-1))?.sky ?? air;
    return { from: only, to: only, share: 0 };
  }
  const [before, after] = [skies[next - 1]!, skies[next]!];
  const share = (s - before.s) / (after.s - before.s);
  return { from: before.sky, to: after.sky, share: share * share * (3 - 2 * share) };
}

type Mixed = Color | Vector3 | number | readonly Mixed[] | { [name: string]: Mixed };

function mixed(out: Mixed, from: Mixed, to: Mixed, share: number): Mixed {
  if (typeof from === "number") return from + ((to as number) - from) * share;
  if (from instanceof Color) return (out as Color).lerpColors(from, to as Color, share);
  if (from instanceof Vector3) return (out as Vector3).lerpVectors(from, to as Vector3, share).normalize();
  const [target, start, end] = [out, from, to] as [Record<string, Mixed>, Record<string, Mixed>, Record<string, Mixed>];
  for (const name in start) target[name] = mixed(target[name]!, start[name]!, end[name]!, share);
  return target;
}

/** Paints the sky between two others into `out`, whose colours keep their identity so that shaders can hold on to them. */
export const mixAirs = (out: Air, { from, to, share }: SkyBlend): Air =>
  mixed(out as never, AIRS[from] as never, AIRS[to] as never, share) as never;

/** An air of its own, to mix others into. */
export function copyOfAir(kind: SkyKind): Air {
  const copy = (value: Mixed): Mixed => {
    if (typeof value === "number") return value;
    if (value instanceof Color || value instanceof Vector3) return value.clone();
    if (Array.isArray(value)) return value.map(copy);
    return Object.fromEntries(Object.entries(value).map(([name, part]) => [name, copy(part)]));
  };
  return copy(AIRS[kind] as never) as never;
}
