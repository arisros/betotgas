import * as THREE from "three";

const BELOW_THE_WORLD = -1000;

interface Look {
  color: number;
  size: number;
  opacity: number;
}

/** A fixed number of small things thrown into the air. The oldest is thrown again when all are in use. */
export class FlyingDrops {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly velocities: THREE.Vector3[];
  private readonly secondsLeft: Float32Array;
  private nextDrop = 0;

  constructor(private readonly count: number, private readonly lifeSeconds: number, look: Look) {
    this.velocities = Array.from({ length: count }, () => new THREE.Vector3());
    this.secondsLeft = new Float32Array(count);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3).fill(BELOW_THE_WORLD), 3));
    geometry.setAttribute("velocity", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    // Many are small and few are large.
    const shares = Float32Array.from({ length: count }, (_, drop) => 0.35 + 1.25 * ((drop * 0.618034) % 1) ** 2.5);
    geometry.setAttribute("sizeShare", new THREE.BufferAttribute(shares, 1));
    const material = new THREE.PointsMaterial({ ...look, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.metres = { value: look.size };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", /* glsl */ `
          #include <common>
          attribute vec3 velocity;
          attribute float sizeShare;
          uniform float metres;
          varying vec2 way;
          varying float slim;
        `)
        .replace("#include <logdepthbuf_vertex>", /* glsl */ `
          #include <logdepthbuf_vertex>
          // As long as the drop flies while the shutter of a camera is open.
          vec4 later = projectionMatrix * modelViewMatrix * vec4(transformed + velocity * 0.014, 1.0);
          vec2 flown = later.xy / later.w - gl_Position.xy / gl_Position.w;
          flown *= vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0) * scale * size / metres;
          float trail = min(length(flown), 90.0);
          float round = max(gl_PointSize * sizeShare, 1.5);
          way = trail > 0.01 ? normalize(flown) : vec2(1.0, 0.0);
          gl_PointSize = round + trail;
          slim = round / gl_PointSize;
        `);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 way;\nvarying float slim;")
        .replace("vec4 diffuseColor = vec4( diffuse, opacity );", /* glsl */ `
          vec2 spot = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
          vec2 alongWay = vec2(dot(spot, way), dot(spot, vec2(-way.y, way.x)));
          float away = length(vec2(max(abs(alongWay.x) - 0.5 + 0.5 * slim, 0.0), alongWay.y));
          vec4 diffuseColor = vec4(diffuse, opacity * smoothstep(0.5 * slim, 0.22 * slim, away) * mix(0.55, 1.0, slim));
        `);
    };
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  /** Throws one drop back and to the side of something that moves along the heading. */
  throwFrom({ x, y, z }: { x: number; y: number; z: number },heading: number, back: number, side: number, up: number): void {
    const drop = this.nextDrop++ % this.count;
    this.positions.setXYZ(drop, x, y, z);
    this.velocities[drop]!.set(
      -Math.sin(heading) * back + Math.cos(heading) * side, up, Math.cos(heading) * back + Math.sin(heading) * side,
    );
    this.secondsLeft[drop] = this.lifeSeconds;
  }

  fall(seconds: number): void {
    const { positions } = this;
    this.points.visible = false;
    for (let drop = 0; drop < this.count; drop++) {
      if (this.secondsLeft[drop]! <= 0) continue;
      this.points.visible = true;
      this.secondsLeft[drop]! -= seconds;
      if (this.secondsLeft[drop]! <= 0) {
        positions.setY(drop, BELOW_THE_WORLD);
        continue;
      }
      const velocity = this.velocities[drop]!;
      velocity.y -= 9.8 * seconds;
      positions.setXYZ(
        drop, positions.getX(drop) + velocity.x * seconds,
        positions.getY(drop) + velocity.y * seconds, positions.getZ(drop) + velocity.z * seconds,
      );
    }
    if (!this.points.visible) return;
    const shown = this.points.geometry.getAttribute("velocity") as THREE.BufferAttribute;
    this.velocities.forEach((velocity, drop) => velocity.toArray(shown.array, drop * 3));
    positions.needsUpdate = shown.needsUpdate = true;
  }

  private get positions(): THREE.BufferAttribute {
    return this.points.geometry.getAttribute("position") as THREE.BufferAttribute;
  }
}
