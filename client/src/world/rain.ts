import * as THREE from "three";
import type { RouteSpec } from "../sim/road/route";

const RAIN_DROPS = 900;
const RAIN_BOX = 16;
/** Metres over which a drizzle becomes a downpour, and dries up again. */
const FADE_LENGTH = 130;
const FULL_OPACITY = 0.6;
const FALL_SPEED = 9;
/** How long the eye sees one drop, which makes it a streak. */
const SEEN_SECONDS = 0.035;
const LONGEST_STREAK = 0.9;
/** The camera moved further than this in a frame because it was put somewhere else. */
const JUMP = 6;
const WIND = new THREE.Vector3(1.4, 0, 0.6);

const { clamp, smoothstep } = THREE.MathUtils;
const wrap = (value: number) => value - RAIN_BOX * Math.round(value / RAIN_BOX);

/** From 0 on a dry road to 1 in the middle of the rain. */
export const rainAt = (s: number, { start, end }: RouteSpec["wetZone"]) =>
  smoothstep(s, start - FADE_LENGTH, start + FADE_LENGTH / 3) * (1 - smoothstep(s, end - FADE_LENGTH / 3, end + FADE_LENGTH));

/** Drops that hang in the world around the camera, so the rider drives into them. */
export class Rain {
  readonly lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly drops = Float32Array.from({ length: RAIN_DROPS * 3 }, () => (Math.random() - 0.5) * RAIN_BOX);
  private readonly lastCamera = new THREE.Vector3();
  private readonly moved = new THREE.Vector3();
  private readonly streak = new THREE.Vector3();

  constructor() {
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.Float32BufferAttribute(new Float32Array(RAIN_DROPS * 6), 3);
    position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", position);
    // A streak is clear at its tail, so it has no hard end.
    const colors = Float32Array.from({ length: RAIN_DROPS * 8 }, (_, at) => (at % 8 === 7 ? 0 : 1));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
    this.lines = new THREE.LineSegments(
      geometry, new THREE.LineBasicMaterial({ color: 0xe6eef2, transparent: true, vertexColors: true, depthWrite: false }),
    );
    this.lines.frustumCulled = false;
    this.lines.userData.isRain = true;
  }

  update(camera: THREE.Vector3, wetZone: RouteSpec["wetZone"], s: number, seconds: number): void {
    const { lines, drops, moved, streak } = this;
    const strength = rainAt(s, wetZone);
    lines.visible = strength > 0.01;
    moved.subVectors(camera, this.lastCamera);
    this.lastCamera.copy(camera);
    if (!lines.visible) return;
    if (moved.length() > JUMP) moved.set(0, 0, 0);
    lines.material.opacity = strength * FULL_OPACITY;
    lines.position.copy(camera);
    // A drizzle has fewer drops, and not only fainter ones.
    lines.geometry.setDrawRange(0, 2 * Math.ceil(RAIN_DROPS * clamp(0.15 + 0.85 * strength, 0, 1)));

    const fall = FALL_SPEED * seconds;
    streak.copy(WIND).setY(-FALL_SPEED);
    if (seconds > 0) streak.addScaledVector(moved, -1 / seconds);
    streak.multiplyScalar(SEEN_SECONDS).clampLength(0, LONGEST_STREAK);
    const position = lines.geometry.getAttribute("position") as THREE.BufferAttribute;
    const points = position.array as Float32Array;
    for (let drop = 0; drop < RAIN_DROPS; drop++) {
      const at = drop * 3;
      const x = (drops[at] = wrap(drops[at]! + WIND.x * seconds - moved.x));
      const y = (drops[at + 1] = wrap(drops[at + 1]! - fall - moved.y));
      const z = (drops[at + 2] = wrap(drops[at + 2]! + WIND.z * seconds - moved.z));
      points.set([x, y, z, x - streak.x, y - streak.y, z - streak.z], drop * 6);
    }
    position.needsUpdate = true;
  }
}
