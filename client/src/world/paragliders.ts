import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FORK_START } from "../sim/road/fork";
import type { Road } from "../sim/road/road";

/** Wings circle above every building with this model. */
const LAUNCH_HILL = "bukit_paralayang";
const WINGS = [
  { cloth: [0xd8341f, 0xf0b323], radius: 34, height: 27, speed: 8.5, start: 0 },
  { cloth: [0x1f6fb8, 0xf1ede0], radius: 50, height: 40, speed: 9.5, start: 2.2 },
  { cloth: [0x2f9a56, 0xf0b323], radius: 66, height: 54, speed: 10, start: 4.1 },
] as const;
/**
 * Places where wings circle with no model of a launch hill. Gunung Banyak, where they take off over Songgoriti, is
 * 270 m left of the Klemuk fork at its metre 1141 (OpenStreetMap). The haze hides that far, so they fly on the same
 * side but much nearer. The second place is put by hand, out over the valley, clear of the mist, for the main road.
 */
const LAUNCHES: Readonly<Record<string, readonly { s: number; d: number; height: number }[]>> = {
  batu: [{ s: FORK_START + 1120, d: -45, height: -4 }, { s: 3290, d: -40, height: -4 }],
};
const BANK = 0.32;
const BOB_METRES = 2.5;
const ARC_RADIUS = 6;
const ARC_HALF_ANGLE = 1.05;
const CELLS = 12;
const CHORD = 2.4;
const PILOT = 0x23262b;

function painted(geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const { r, g, b } = new THREE.Color(hex);
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  const colors = Array.from({ length: plain.getAttribute("position").count }, () => [r, g, b]).flat();
  plain.deleteAttribute("uv");
  return plain.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

/** Flies towards -Z, with the pilot at the origin. */
function wingGeometry([side, middle]: readonly [number, number]): THREE.BufferGeometry {
  const rib = (cell: number) => {
    const angle = (cell / CELLS - 0.5) * 2 * ARC_HALF_ANGLE;
    return { x: Math.sin(angle) * ARC_RADIUS, y: Math.cos(angle) * ARC_RADIUS, chord: CHORD * Math.cos(angle * 0.75) };
  };
  const parts: THREE.BufferGeometry[] = [];
  for (let cell = 0; cell < CELLS; cell++) {
    const [a, b] = [rib(cell), rib(cell + 1)];
    const turn = -((cell + 0.5) / CELLS - 0.5) * 2 * ARC_HALF_ANGLE;
    const panel = new THREE.BoxGeometry(Math.hypot(b.x - a.x, b.y - a.y) + 0.02, 0.24, (a.chord + b.chord) / 2);
    panel.rotateZ(turn).translate((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    parts.push(painted(panel, Math.abs(cell + 0.5 - CELLS / 2) < CELLS / 5 ? middle : side));
  }
  for (const cell of [1, 4, 8, 11]) {
    const { x, y } = rib(cell);
    const line = new THREE.CylinderGeometry(0.02, 0.02, Math.hypot(x, y), 3).rotateZ(-Math.atan2(x, y)).translate(x / 2, y / 2, 0);
    parts.push(painted(line, PILOT));
  }
  parts.push(
    painted(new THREE.BoxGeometry(0.5, 0.75, 0.45).translate(0, 0, 0), PILOT),
    painted(new THREE.BoxGeometry(0.4, 0.2, 0.9).translate(0, -0.35, -0.5), PILOT),
    painted(new THREE.SphereGeometry(0.19, 7, 5).translate(0, 0.55, 0), middle),
  );
  return mergeGeometries(parts);
}

/** Wings that circle in the wind over a launch hill. */
export class Paragliders {
  readonly root = new THREE.Group();
  private readonly flights: { mesh: THREE.Mesh; centre: THREE.Vector3; wing: (typeof WINGS)[number] }[] = [];
  private seconds = 0;

  constructor(road: Road) {
    const hills = [
      ...(road.route.buildings ?? []).filter(({ model }) => model === LAUNCH_HILL),
      ...(LAUNCHES[road.route.id] ?? []),
    ];
    if (hills.length === 0) return;
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const wings = WINGS.map((wing) => ({ wing, geometry: wingGeometry(wing.cloth) }));
    for (const { s, d, height } of hills) {
      const { x, y, z } = road.toWorld(s, d);
      for (const { wing, geometry } of wings) {
        const mesh = new THREE.Mesh(geometry, material);
        this.root.add(mesh);
        this.flights.push({ mesh, wing, centre: new THREE.Vector3(x, y + height + wing.height, z) });
      }
    }
    this.update(0);
  }

  update(seconds: number): void {
    this.seconds += seconds;
    for (const { mesh, centre, wing } of this.flights) {
      const angle = wing.start + (this.seconds * wing.speed) / wing.radius;
      mesh.position.set(
        centre.x + Math.cos(angle) * wing.radius, centre.y + Math.sin(this.seconds * 0.35 + wing.start) * BOB_METRES,
        centre.z + Math.sin(angle) * wing.radius,
      );
      mesh.rotation.set(0, Math.PI - angle, -BANK, "YXZ");
    }
  }
}
