import * as THREE from "three";
import { Halo } from "./halo";

export type Signal = "off" | "left" | "right" | "hazard";

const FLASHES_PER_SECOND = 1.4;
const SIDES = ["left", "right"] as const;
type LampSide = (typeof SIDES)[number];

/** Seen from the bike, whose model faces +Z. Higher than the lamp, or it would only skim the road. */
const BEAM_FROM = new THREE.Vector3(0, 1.5, 1);
const BEAM_REACH = 60;
const BEAMS = {
  low: { intensity: 90, angle: 0.5, aim: 9 },
  high: { intensity: 420, angle: 0.4, aim: 20 },
  spots: { intensity: 300, angle: 0.6, aim: 14 },
  highAndSpots: { intensity: 620, angle: 0.55, aim: 18 },
};

/** A lamp on the bike: the glass, and the glow around it. */
class Lamp {
  readonly lens: THREE.MeshStandardMaterial;
  readonly halo: Halo;

  constructor(private readonly clear: number, private readonly lit: number, glow: number, hasReflector: boolean) {
    this.lens = new THREE.MeshStandardMaterial({ color: clear, roughness: 0.2, emissive: glow, emissiveIntensity: 0 });
    this.halo = new Halo(glow, hasReflector);
  }

  add(mesh: THREE.Mesh): void {
    mesh.material = this.lens;
    // Daytime running lights glow too faintly for a halo.
    if (!mesh.name.startsWith("day_lights")) this.halo.addTo(mesh);
  }

  shine(strength: number, haloSize: number, camera: THREE.Vector3): void {
    this.lens.color.set(strength > 0 ? this.lit : this.clear);
    this.lens.emissiveIntensity = strength;
    this.halo.show(haloSize, camera);
  }
}

/** The headlamp, the turn signals and the bolt-on driving lamps of one bike. */
export class Lights {
  signal: Signal = "off";
  /** Held to flash the high beam, and the driving lamps with it. */
  isPassing = false;
  /** False once the engine is off, and then nothing shines. */
  isOn = true;
  readonly isLit: Record<LampSide, boolean> = { left: false, right: false };
  /** What the headlamp throws on the road. It is one light for all lamps, because every light costs each pixel. */
  readonly beam = new THREE.SpotLight(0xffedcc, 0, BEAM_REACH, BEAMS.low.angle, 0.7, 1.5);
  private readonly head = new Lamp(0xfff5db, 0xfff5db, 0xffedbf, true);
  private readonly spots = new Lamp(0xe9dfcf, 0xfff1c9, 0xffd98a, true);
  private readonly signals: Record<LampSide, Lamp> = {
    left: new Lamp(0xe9dfcf, 0xff8a10, 0xff7a00, false), right: new Lamp(0xe9dfcf, 0xff8a10, 0xff7a00, false),
  };
  private readonly spotLamps: THREE.Object3D | undefined;
  private areSpotsOn = false;
  private shown: Signal = "off";
  private flash = 0;

  constructor(bike: THREE.Object3D) {
    bike.updateMatrixWorld(true);
    const groups = new Map<THREE.Object3D | undefined, Lamp>([
      [bike.getObjectByName("signal_left"), this.signals.left],
      [bike.getObjectByName("signal_right"), this.signals.right],
      [this.spotLamps = bike.getObjectByName("spot_lamps"), this.spots],
    ]);
    const meshes: THREE.Mesh[] = [];
    bike.traverse((node) => {
      if (node instanceof THREE.Mesh && node.material.name === "lamp") meshes.push(node);
    });
    for (const mesh of meshes) (groups.get(mesh.parent ?? undefined) ?? this.head).add(mesh);
    this.beam.position.copy(BEAM_FROM);
    this.beam.visible = false;
    this.beam.add(this.beam.target);
    this.fitSpotLamps(false);
  }

  get materials(): THREE.Material[] {
    return [this.head, this.spots, this.signals.left, this.signals.right].flatMap(({ lens, halo }) => [lens, halo.material]);
  }

  fitSpotLamps(isFitted: boolean, isOn = false): void {
    if (this.spotLamps) this.spotLamps.visible = isFitted;
    this.areSpotsOn = isFitted && isOn;
  }

  /** A fallen bike flashes both sides. */
  update(isFallen: boolean, seconds: number, camera: THREE.Vector3): void {
    const signal = !this.isOn ? "off" : isFallen ? "hazard" : this.signal;
    this.flash = signal === this.shown ? (this.flash + seconds * FLASHES_PER_SECOND) % 1 : 0;
    this.shown = signal;
    for (const side of SIDES) {
      const isLit = (signal === side || signal === "hazard") && this.flash < 0.5;
      this.isLit[side] = isLit;
      this.signals[side].shine(isLit ? 2.2 : 0, isLit ? 0.3 : 0, camera);
    }

    const haveSpots = this.spotLamps?.visible === true;
    const areSpotsLit = this.isOn && haveSpots && (this.areSpotsOn || this.isPassing);
    const isPassing = this.isOn && this.isPassing;
    this.head.shine(isPassing ? 5 : this.isOn ? 0.9 : 0, isPassing ? 0.5 : this.isOn ? 0.05 : 0, camera);
    this.spots.shine(areSpotsLit ? 4 : 0, areSpotsLit ? 0.55 : 0, camera);
    this.throwBeam(this.isPassing ? (areSpotsLit ? "highAndSpots" : "high") : areSpotsLit ? "spots" : "low");
  }

  private throwBeam(name: keyof typeof BEAMS): void {
    const { intensity, angle, aim } = BEAMS[name];
    this.beam.intensity = this.isOn ? intensity : 0;
    this.beam.angle = angle;
    this.beam.target.position.set(0, -BEAM_FROM.y, aim);
  }
}
