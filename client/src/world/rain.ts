import * as THREE from "three";
import type { RouteSpec } from "../sim/road/route";

const RAIN_DROPS = 420;
const RAIN_BOX = 16;
const FADE_LENGTH = 40;

export class Rain {
  readonly lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;

  constructor() {
    const inBox = () => (Math.random() - 0.5) * RAIN_BOX;
    const positions: number[] = [];
    for (let drop = 0; drop < RAIN_DROPS; drop++) {
      const [x, y, z] = [inBox(), inBox(), inBox()];
      positions.push(x, y, z, x, y - 0.45, z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xfff8ec, transparent: true }));
    this.lines.frustumCulled = false;
    this.lines.userData.isRain = true;
  }

  update(camera: THREE.Vector3, wetZone: RouteSpec["wetZone"], s: number, seconds: number): void {
    const { lines } = this;
    const { smoothstep } = THREE.MathUtils;
    const wetness =
      smoothstep(s, wetZone.start - FADE_LENGTH, wetZone.start) *
      (1 - smoothstep(s, wetZone.end, wetZone.end + FADE_LENGTH));
    lines.visible = wetness > 0.01;
    if (!lines.visible) return;
    lines.material.opacity = wetness * 0.45;
    lines.position.copy(camera);
    const position = lines.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let drop = 0; drop < position.count; drop += 2) {
      let y = position.getY(drop) - 17 * seconds;
      if (y < -RAIN_BOX / 2) y += RAIN_BOX;
      position.setY(drop, y);
      position.setY(drop + 1, y - 0.45);
    }
    position.needsUpdate = true;
  }
}
