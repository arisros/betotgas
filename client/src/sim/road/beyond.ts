export interface Tracks {
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  heading: Float64Array;
  curvature: Float64Array;
  grade: Float64Array;
}

/** Metres of road that nobody rides, before the start and after the end. */
const BEYOND = 190;
/** The bend that hides the end of the road starts after this. */
const STRAIGHT = 72;
const EASE = 30;
const HIDING_CURVATURE = 1 / 58;
/** Points of the route closer than this along the road are always near. */
const NEARBY = 150;

const eased = (share: number) => {
  const inside = Math.min(Math.max(share, 0), 1);
  return inside * inside * (3 - 2 * inside);
};

/** The road from one end of the route onwards. A direction of -1 goes back from the start. */
function onwards(route: Tracks, direction: 1 | -1, bend: number, metres = BEYOND): Tracks {
  const last = direction > 0 ? route.x.length - 1 : 0;
  const make = () => new Float64Array(metres + 1);
  const beyond: Tracks = { x: make(), y: make(), z: make(), heading: make(), curvature: make(), grade: make() };
  for (const name of Object.keys(beyond) as (keyof Tracks)[]) beyond[name][0] = route[name][last]!;
  const { x, y, z, heading, curvature, grade } = beyond;
  for (let step = 1; step <= metres; step++) {
    const leaving = 1 - eased(step / EASE);
    curvature[step] = curvature[0]! * leaving + bend * eased((step - STRAIGHT) / EASE);
    grade[step] = grade[0]! * leaving;
    heading[step] = heading[step - 1]! + (direction * (curvature[step]! + curvature[step - 1]!)) / 2;
    const middle = (heading[step]! + heading[step - 1]!) / 2;
    x[step] = x[step - 1]! + direction * Math.sin(middle);
    z[step] = z[step - 1]! - direction * Math.cos(middle);
    y[step] = y[step - 1]! + (direction * (grade[step]! + grade[step - 1]!)) / 2;
  }
  return beyond;
}

function clearance(route: Tracks, beyond: Tracks, direction: 1 | -1): number {
  const last = route.x.length - 1;
  let nearest = Infinity;
  for (let step = STRAIGHT; step <= BEYOND; step += 6) {
    for (let far = NEARBY; far <= last; far += 6) {
      const index = direction > 0 ? last - far : far;
      nearest = Math.min(nearest, Math.hypot(route.x[index]! - beyond.x[step]!, route.z[index]! - beyond.z[step]!));
    }
  }
  return nearest;
}

/** Both ends of a circuit go straight on and meet halfway. */
function closeLoop(route: Tracks): Tracks[] {
  const last = route.x.length - 1;
  const gap = Math.hypot(route.x[last]! - route.x[0]!, route.z[last]! - route.z[0]!);
  return ([-1, 1] as const).map((direction) => onwards(route, direction, 0, Math.round(gap / 2)));
}

/** Lets the road come from somewhere and go on after the route. Each end bends away from the rest of the road. */
export function extendRoad(route: Tracks, isLoop = false): { tracks: Tracks; beyond: number } {
  const [before, after] = isLoop ? closeLoop(route) : ([-1, 1] as const).map((direction) => {
    const [left, right] = [-HIDING_CURVATURE, HIDING_CURVATURE].map((bend) => onwards(route, direction, bend));
    return clearance(route, left!, direction) > clearance(route, right!, direction) ? left! : right!;
  });
  const join = (name: keyof Tracks) =>
    Float64Array.from([...before![name].slice(1).reverse(), ...route[name], ...after![name].slice(1)]);
  return {
    tracks: {
      x: join("x"), y: join("y"), z: join("z"), heading: join("heading"), curvature: join("curvature"), grade: join("grade"),
    },
    beyond: before!.x.length - 1,
  };
}
