import { writeFileSync } from "node:fs";

const [id, way, firstMetre, gapMetres = "160"] = process.argv.slice(2);
if (!firstMetre) {
  console.error("Usage: npm run import-circuit -- <id> <OpenStreetMap way> <first metre> [<metres from the finish to the start>]");
  process.exit(1);
}
const FIRST = Number(firstMetre);
const GAP = Number(gapMetres);
const HEADERS = { "User-Agent": "touring-route-import/1.0" };

const LINE_SMOOTHING = 6;
const SEGMENT = 10;
const TIGHTEST_RADIUS = 22;
const STRAIGHT_RADIUS = 3000;
/** Metres over which the game eases bends. See `CURVE_BLEND` in road.ts. */
const CURVE_BLEND = 14;
const ROUNDS = 40;

const query = `[out:json];way(${way});out geom;`;
const response = await fetch("https://overpass-api.de/api/interpreter", {
  method: "POST", headers: HEADERS, body: new URLSearchParams({ data: query }),
});
if (!response.ok) throw new Error(`${response.status} from OpenStreetMap`);
const [{ geometry }] = (await response.json()).elements;
const [origin] = geometry;
const metresPerLat = 110_540;
const metresPerLon = 111_320 * Math.cos((origin.lat * Math.PI) / 180);
const corners = geometry.map(({ lat, lon }) => ({ x: (lon - origin.lon) * metresPerLon, y: (lat - origin.lat) * metresPerLat }));
if (Math.hypot(corners[0].x - corners.at(-1).x, corners[0].y - corners.at(-1).y) > 1) throw new Error("the way is not a loop");

/** One point for each metre of the loop. */
function everyMetre(points) {
  const line = [];
  let walked = 0;
  for (let index = 1; index < points.length; index++) {
    const [a, b] = [points[index - 1], points[index]];
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    for (let next = Math.ceil(walked); next < walked + step; next++) {
      const share = (next - walked) / step;
      line.push({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });
    }
    walked += step;
  }
  return line;
}

const around = (items, index) => items[((index % items.length) + items.length) % items.length];
function smoothLoop(line, sigma) {
  return line.map((_, index) => {
    const sum = { x: 0, y: 0, weight: 0 };
    for (let shift = -sigma * 3; shift <= sigma * 3; shift++) {
      const weight = Math.exp(-((shift / sigma) ** 2) / 2);
      const point = around(line, index + shift);
      sum.x += weight * point.x;
      sum.y += weight * point.y;
      sum.weight += weight;
    }
    return { x: sum.x / sum.weight, y: sum.y / sum.weight };
  });
}

const smooth = smoothLoop(everyMetre(corners), LINE_SMOOTHING);
const line = everyMetre([...smooth, smooth[0]]);
const length = line.length - GAP;
const headingAt = (s) => {
  const [a, b] = [around(line, FIRST + s - 2), around(line, FIRST + s + 2)];
  return Math.atan2(b.x - a.x, b.y - a.y);
};
const between = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const lengths = Array.from({ length: Math.ceil(length / SEGMENT) }, (_, index) => Math.min(SEGMENT, length - index * SEGMENT));
const measured = lengths.map((metres, index) => between(headingAt(index * SEGMENT), headingAt(index * SEGMENT + metres)) / metres);
const wantedTurn = Math.round(measured.reduce((sum, bend, index) => sum + bend * lengths[index], 0) / (2 * Math.PI)) * 2 * Math.PI;

const radiusOf = (bend) => {
  const radius = 1 / bend;
  return Math.abs(radius) > STRAIGHT_RADIUS ? 0 : Number((Math.sign(radius) * Math.max(Math.abs(radius), TIGHTEST_RADIUS)).toFixed(2));
};

/** Where the game ends up after these segments, from 0, 0 heading up. */
function endOf(bends) {
  const raw = bends.flatMap((bend, index) => Array(lengths[index]).fill(radiusOf(bend) ? 1 / radiusOf(bend) : 0));
  raw.unshift(raw[0]);
  const curvature = raw.map((_, index) => {
    let [sum, weightSum] = [0, 0];
    for (let shift = -CURVE_BLEND; shift <= CURVE_BLEND; shift++) {
      const weight = 1 + Math.cos((Math.PI * shift) / (CURVE_BLEND + 1));
      sum += weight * raw[Math.min(Math.max(index + shift, 0), raw.length - 1)];
      weightSum += weight;
    }
    return sum / weightSum;
  });
  let [x, y, heading] = [0, 0, 0];
  for (let s = 1; s < curvature.length; s++) {
    const turn = (curvature[s] + curvature[s - 1]) / 2;
    x += Math.sin(heading + turn / 2);
    y += Math.cos(heading + turn / 2);
    heading += turn;
  }
  return [x, y + GAP, (heading - wantedTurn) * 1000];
}

/** Bends the lap a little everywhere, until it ends right behind its start and in line with it. */
const shapes = [() => 1, (share) => Math.sin(2 * Math.PI * share), (share) => Math.cos(2 * Math.PI * share)];
const bent = (amounts) => measured.map((bend, index) =>
  // Straights stay straight.
  bend + Math.min(Math.abs(bend) * 200, 1) * shapes.reduce((sum, shape, at) => sum + amounts[at] * shape(index / measured.length), 0));
function solve(rows) {
  for (let column = 0; column < 3; column++) {
    const pivot = rows.slice(column).reduce((best, row) => (Math.abs(row[column]) > Math.abs(best[column]) ? row : best));
    rows.splice(rows.indexOf(pivot), 1);
    rows.splice(column, 0, pivot);
    for (const row of rows) {
      if (row === pivot) continue;
      const share = row[column] / pivot[column];
      row.forEach((_, at) => (row[at] -= share * pivot[at]));
    }
  }
  return rows.map((row, index) => row[3] / row[index]);
}
const NUDGE = 1e-4;
let amounts = [0, 0, 0];
let best = { miss: Infinity, amounts };
for (let round = 0; round < ROUNDS; round++) {
  const miss = endOf(bent(amounts));
  const size = Math.hypot(...miss);
  if (size < best.miss) best = { miss: size, amounts };
  const nudged = amounts.map((_, at) => endOf(bent(amounts.map((amount, index) => amount + (index === at ? NUDGE : 0)))));
  const steps = solve(miss.map((value, row) => [...nudged.map((end) => (end[row] - value) / NUDGE), -value]));
  amounts = amounts.map((amount, at) => amount + steps[at]);
}
if (best.miss > 1) throw new Error(`the lap misses its start by ${best.miss.toFixed(1)}`);

const segments = [];
bent(best.amounts).forEach((bend, index) => {
  const radius = radiusOf(bend);
  const last = segments.at(-1);
  if (last && last[1] === radius) last[0] += lengths[index];
  else segments.push([lengths[index], radius]);
});
const rows = [];
for (let index = 0; index < segments.length; index += 8) {
  rows.push(`    ${segments.slice(index, index + 8).map(([metres, radius]) => `[${metres}, ${radius}]`).join(", ")},`);
}
writeFileSync(new URL(`../src/content/routes/shapes/${id}.ts`, import.meta.url), `import type { RouteSpec } from "../../../sim/road/route";

/** Made by \`npm run import-circuit\`. Shape: © OpenStreetMap contributors, ODbL 1.0. */
export default {
  segments: [
${rows.join("\n")}
  ],
} satisfies Pick<RouteSpec, "segments">;
`);
console.log(`${id}: a lap of ${line.length} m, ridden for ${length} m, closed to ${best.miss.toFixed(2)}, bends changed by`, best.amounts);
