import * as THREE from "three";
import { BIKES, type BikeFit } from "../content/catalog";
import type { Models } from "../content/models";
import { dressedAs } from "../content/rider-look";
import type { RiderProfile } from "../content/rider-profile";
import { finishBikePart } from "../content/surfaces";
import { Poise } from "../rider/poise";
import { RiderView, type RiderPose } from "../rider/rider-view";
import type { Fall } from "../sim/ride/crash";
import { hasClutch } from "../sim/ride/engine";
import type { Solid } from "../sim/ride/ragdoll";
import type { Rub } from "../sim/ride/rub";
import type { Telemetry } from "../sim/ride/telemetry";
import type { Road } from "../sim/road/road";
import { Clock } from "./clock";
import { BodyShade } from "./body-shade";
import { forkAngle, holdGrips, lookIntoBend, placeDashboard, restingRider } from "./contacts";
import { ControlParts, type Controls } from "./controls";
import { Dashboard } from "./dashboard";
import { faceOf } from "./dashboard-faces";
import { HandsFree } from "./hands-free";
import { Lights } from "./lights";
import { mergeParts } from "./merge-parts";
import { createMirrorGlass } from "./mirror-glass";
import { Rubs } from "./rubs";
import { Pedals } from "./pedals";
import { RunningGear } from "./running-gear";
import { Suspension } from "./suspension";
import { Tank } from "./tank";
import { plateText } from "./plate";
import { TextPanel } from "./text-panel";
import { Thrown } from "./thrown";

const USUAL_WHEELBASE = 1.32;
/** Radians a bicycle rocks to each side while its rider sprints. */
const SPRINT_ROCK = 0.085;
const FAR_DISTANCE = 45;
/** Beyond this the instruments of a friend are too small to read. */
const READABLE_DISTANCE = 6;
const FALLEN_LEAN = 1.35;
const GETS_UP_PER_SECOND = 8;
const HANDS_OFF: Controls = { engineLoad: 0, clutch: 0, gearPedal: 0, frontBrake: 0, rearBrake: 0 };
const FRIEND_BRAKES: Controls = { ...HANDS_OFF, frontBrake: 0.7, rearBrake: 0.7 };
const SLIDE_LAMP_FROM = 0.1;
const TAIL_BLOOM = 0.1;
const BRAKE_BLOOM = 0.7;

/** The bloom behind a tail lamp, dim until the brake is on. */
function brakeBloom(lamp: THREE.Mesh): THREE.Object3D {
  lamp.geometry.computeBoundingBox();
  const { min, max } = lamp.geometry.boundingBox!;
  const marker = new THREE.Object3D();
  marker.userData.glow = { points: [(min.x + max.x) / 2, (min.y + max.y) / 2, min.z - 0.03, 0, 0, -1], color: 0xff1408, width: 0.8, height: 0.8, strength: TAIL_BLOOM };
  lamp.add(marker);
  return marker;
}
/** Kept apart from the scene, because a name is unreadable in a mirror. */
export const NAME_LAYER = 1;

export interface BikePose {
  s: number;
  d: number;
  heading: number;
  lean: number;
  speed: number;
  steer: number;
  frontHeight: number;
  rearHeight: number;
  wheelie: number;
  standing: number;
  isBraking: boolean;
  isFallen: boolean;
  /** How hard the last bump hit each wheel, from 0 to 1. Only known for the rider's own bike. */
  frontJolt?: number;
  rearJolt?: number;
  /** From 0 to 1, and 0 for the first gear. Only known for the rider's own bike. */
  engineSpeed?: number;
  gear?: number;
  /** From 0 with full grip to 1 for a lost tyre. Only known for the rider's own bike. */
  frontSlide?: number;
  rearSlide?: number;
  /** Only known for the rider's own bike. Friends just show that they brake. */
  controls?: Controls;
  /** Only known for the rider's own bike. */
  fall?: Fall | null;
  /** Radians a fallen bike has turned from the way it slides. */
  spin?: number;
}

function shadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(32, 32, 4, 32, 32, 32);
  gradient.addColorStop(0, "rgba(0,0,0,0.6)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

let sharedShadow: THREE.MeshBasicMaterial | undefined;

function nameTag(name: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const context = canvas.getContext("2d")!;
  context.font = "italic 800 42px 'Barlow Condensed', sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineWidth = 7;
  context.strokeStyle = "rgba(20,24,26,0.85)";
  context.strokeText(name, 128, 32);
  context.fillStyle = "#fff6dc";
  context.fillText(name, 128, 32);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthWrite: false }),
  );
  sprite.scale.set(2, 0.5, 1);
  sprite.position.y = 2.35;
  sprite.layers.set(NAME_LAYER);
  return sprite;
}

export class BikeView {
  readonly root = new THREE.Group();
  private readonly leaning = new THREE.Group();
  /** Turns about the rear axle, which is where a wheelie pivots. */
  private readonly pitching = new THREE.Group();
  private readonly rider: RiderView;
  private readonly fit: BikeFit;
  private readonly riderPose: RiderPose;
  private readonly poise = new Poise();
  private readonly handsFree = new HandsFree();
  private readonly plate = new TextPanel(0.23, 0.092, "#15181a", "#f4f1e6");
  private readonly dashboard: Dashboard;
  /** The rider's own words, and what a made up number grows from. */
  private readonly chosenPlate: { number: string; name: string };
  private plateRoute: string | undefined;
  private readonly tank = new Tank();
  private readonly clock = new Clock();
  readonly lights: Lights;
  private readonly near: THREE.Object3D;
  private readonly far: THREE.Object3D;
  private readonly fork: THREE.Object3D;
  private readonly runningGear: RunningGear;
  private readonly suspension: Suspension;
  private readonly wheelbase: number;
  private readonly pedals: Pedals | null;
  private readonly ownMaterials: THREE.Material[] = [];
  private readonly brakeLight: THREE.MeshStandardMaterial;
  private readonly brakeBlooms: THREE.Object3D[] = [];
  private readonly tag: THREE.Sprite | null;
  private readonly mirrorGlass: THREE.MeshBasicMaterial | null = null;
  private readonly bodyShade: BodyShade | null = null;
  /** Looks back from behind the tail, so the bike itself is out of the picture. */
  private readonly rearViewPoint = new THREE.Object3D();
  private isCockpit = false;
  private leftoverLean = 0;
  private readonly thrown: Thrown;
  private readonly rubs: Rubs;
  private readonly controls: ControlParts;

  constructor(models: Models, look: RiderProfile, isFriend: boolean) {
    const { color, name } = look;
    const { fit, sound, tuning } = BIKES.get(look.bike);
    this.fit = fit;
    this.wheelbase = fit.wheelbase ?? USUAL_WHEELBASE;
    this.suspension = new Suspension(this.wheelbase, fit.suspension);
    this.dashboard = new Dashboard(faceOf(look.bike, tuning.hasSteplessGearbox), { ...sound, gears: tuning.hasSteplessGearbox ? 0 : tuning.gearSpeeds.length });
    this.riderPose = restingRider(this.fit);
    const paint = isFriend
      ? new THREE.MeshStandardMaterial({ color, roughness: 0.16, metalness: 0.25 })
      : new THREE.MeshPhysicalMaterial({ color, roughness: 0.16, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
    const fabric = new THREE.MeshStandardMaterial({ color, roughness: 0.88 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x9fb0b6, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false,
    });
    this.brakeLight = new THREE.MeshStandardMaterial({ color: 0x7a0808, emissive: 0xff1408 });
    paint.name = "paint";
    this.ownMaterials.push(paint, fabric, glass, this.brakeLight);
    const personalize = (source: THREE.Object3D) => {
      const copy = source.clone(true);
      copy.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        node.castShadow = node.material.name !== "glass";
        if (node.material.name === "glass") {
          // A model with a smoked screen brings its own shade.
          if (node.material.transparent) glass.color.copy(node.material.color), (glass.opacity = node.material.opacity);
          node.material = glass;
        }
        if (node.material.name === "paint") node.material = paint;
        if (node.material.name === "fabric") node.material = fabric;
        if (node.material.name === "brake") node.material = this.brakeLight;
      });
      const lamps: THREE.Mesh[] = [];
      copy.traverse((node) => {
        if (node instanceof THREE.Mesh && node.material === this.brakeLight) lamps.push(node);
      });
      this.brakeBlooms.push(...lamps.map(brakeBloom));
      return copy;
    };

    const bikeModels = models.bikes.get(BIKES.get(look.bike).id) ?? [...models.bikes.values()][0]!;
    this.near = personalize(bikeModels.near);
    this.far = personalize(bikeModels.far);
    for (const model of [this.near, this.far]) {
      model.traverse((node) => {
        if (node instanceof THREE.Mesh) finishBikePart(node);
      });
    }
    this.lights = new Lights(this.near);
    this.ownMaterials.push(...this.lights.materials);
    this.controls = new ControlParts(this.near, !hasClutch(tuning));
    this.riderPose.hold = this.controls.hold;
    this.riderPose.posture = this.poise.posture;
    this.runningGear = new RunningGear(this.near, this.fit);
    this.fork = this.runningGear.fork;
    this.pedals = fit.pedals ? new Pedals(this.near, fit.pedals, sound) : null;
    this.ownMaterials.push(...this.runningGear.materials);

    if (!isFriend) {
      this.mirrorGlass = createMirrorGlass(this.near);
      this.ownMaterials.push(this.mirrorGlass);
    }
    mergeParts(this.near);
    mergeParts(this.far);
    this.rearViewPoint.position.set(0, 1.3, 1.3);
    this.rearViewPoint.rotation.set(-0.05, Math.PI, 0, "YXZ");

    const facingForward = (...parts: THREE.Object3D[]) => {
      const group = new THREE.Group();
      group.rotation.y = Math.PI;
      group.add(...parts);
      return group;
    };
    this.rider = new RiderView(models, dressedAs(look), personalize);

    const { plate, wheelRadius } = this.fit;
    this.plate.mesh.position.set(...plate.position);
    this.plate.mesh.rotation.x = plate.tilt;
    this.chosenPlate = { number: look.plate, name };

    const bike = new THREE.Group();
    bike.position.set(0, -wheelRadius, -this.wheelbase / 2);
    bike.add(
      facingForward(this.near, this.far, this.lights.beam), this.rider.root, this.plate.mesh, this.dashboard.mesh,
      this.rearViewPoint,
    );
    if (!isFriend) {
      this.bodyShade = new BodyShade(bikeModels.near, this.near, bike, this.rider, this.ownMaterials, this.runningGear.materials);
      this.ownMaterials.push(...this.bodyShade.materials);
      this.root.userData.bodyShade = this.bodyShade.strength;
    }
    // Added last, so nothing above merges or shades it as a part of the model.
    const { frontPlate } = this.fit;
    if (frontPlate) {
      const front = new THREE.Mesh(this.plate.mesh.geometry, this.plate.mesh.material);
      const [x, y, z] = frontPlate.position;
      front.position.set(-x, y, -z);
      front.rotation.x = frontPlate.tilt;
      this.near.add(front);
      this.runningGear.carryInFront(front);
    }
    this.thrown = new Thrown(this.rider, bike);
    this.rubs = new Rubs(this.root, this.leaning, this.fit, this.wheelbase / 2, this.thrown);
    this.pitching.position.set(0, wheelRadius, this.wheelbase / 2);
    this.pitching.add(bike);
    this.leaning.add(this.pitching);

    sharedShadow ??= new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.4), sharedShadow);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    shadow.userData.isSoftBlob = true;
    Object.assign(this.root.userData, {
      takesShadow: true,
      grounding: { halfWidth: 0.16, halfLength: this.wheelbase / 2 + 0.2, touchX: 0, touchZ: this.wheelbase / 2, darkness: 0.75 },
    });
    this.root.rotation.order = "YXZ";
    this.root.add(this.leaning, shadow);

    this.tag = isFriend ? nameTag(name) : null;
    if (this.tag) this.root.add(this.tag);
  }

  update(pose: BikePose, road: Road, seconds: number, camera: THREE.Vector3, solids: readonly Solid[] = []): void {
    if (road.route.id !== this.plateRoute) {
      this.plateRoute = road.route.id;
      const { number, validUntil } = plateText(this.chosenPlate.number, this.chosenPlate.name, this.plateRoute);
      // A bicycle has no registration, so its board only carries the name.
      if (this.fit.frontPlate) this.plate.show(number, validUntil);
      else this.plate.show(this.chosenPlate.number || this.chosenPlate.name || "BETOT");
    }
    const point = road.at(pose.s);
    const { x, y, z } = road.toWorld(pose.s, pose.d);
    this.root.position.set(x, y, z);
    this.root.rotation.set(Math.atan(point.grade), -(point.heading + pose.heading + (pose.spin ?? 0)), 0);

    this.leftoverLean = pose.isFallen ? pose.lean : this.leftoverLean * Math.max(1 - seconds * GETS_UP_PER_SECOND, 0);
    const lean = pose.isFallen ? pose.lean : pose.lean + this.leftoverLean;
    this.leaning.rotation.z = -lean;
    this.suspension.update({
      frontHeight: pose.frontHeight, rearHeight: pose.rearHeight,
      frontRoad: road.bumpHeight(pose.s + this.wheelbase / 2, pose.d), rearRoad: road.bumpHeight(pose.s - this.wheelbase / 2, pose.d),
      wheelie: pose.wheelie, isFallen: pose.isFallen,
    }, seconds);
    const { travel } = this.suspension;
    const frontHeight = pose.frontHeight + travel.frontBody;
    const rearHeight = pose.rearHeight + travel.rearBody;
    this.leaning.rotation.x = (frontHeight - rearHeight) / this.wheelbase;
    this.leaning.position.y = (frontHeight + rearHeight) / 2 +Math.abs(this.leftoverLean / FALLEN_LEAN) * 0.15;

    this.pitching.rotation.x = pose.wheelie;
    this.root.userData.grounding.frontLift = this.wheelbase * Math.sin(Math.max(pose.wheelie, 0));
    this.fork.rotation.y = forkAngle(pose.steer, pose.speed);
    placeDashboard(this.dashboard.mesh, this.fit, this.fork.rotation.y);
    holdGrips(this.riderPose, this.fit, this.fork.rotation.y);
    const friendControls = pose.isBraking ? FRIEND_BRAKES : HANDS_OFF;
    this.controls.update(pose.isFallen ? HANDS_OFF : pose.controls ?? friendControls, seconds);
    this.riderPose.standing = pose.standing;
    this.riderPose.lean = pose.lean;
    this.handsFree.update(pose, seconds);
    this.riderPose.aim = this.handsFree.share;
    this.riderPose.look = lookIntoBend(road, pose.s, pose.heading, pose.speed);
    const { engineLoad, clutch, frontBrake, rearBrake } = pose.controls ?? friendControls;
    const isPedalling = pose.controls ? engineLoad > 0 : !pose.isBraking;
    this.pedals?.turn(pose.isFallen ? 0 : pose.speed, isPedalling, pose.engineSpeed, seconds);
    this.pedals?.carryFeet(this.riderPose);
    if (this.pedals && !this.isCockpit && !pose.isFallen) this.leaning.rotation.z += this.pedals.tip * pose.standing * SPRINT_ROCK;
    this.poise.update({
      speed: pose.speed, throttle: engineLoad, brake: Math.max(frontBrake, rearBrake * 0.5),
      jolt: Math.max(pose.frontJolt ?? 0, pose.rearJolt ?? 0),
      wheelie: pose.wheelie, windUp: clutch * engineLoad,
    }, seconds);
    if (!this.thrown.update(pose, road, seconds, solids)) this.rider.update(this.riderPose);
    this.lights.update(pose.isFallen, seconds, camera);
    const isOwn = pose.engineSpeed !== undefined;
    if (isOwn) this.tank.burn(pose.s, pose.speed, engineLoad, seconds);
    const distance = this.root.position.distanceTo(camera);
    this.dashboard.mesh.visible = isOwn || distance < READABLE_DISTANCE;
    if (this.dashboard.mesh.visible) this.dashboard.show({
      fuel: isOwn ? this.tank.level : undefined,
      isFuelLow: isOwn && this.tank.isLow,
      time: isOwn ? this.clock.read() : undefined,
      hasStalled: pose.isFallen,
      isSliding: Math.max(pose.frontSlide ?? 0, pose.rearSlide ?? 0) > SLIDE_LAMP_FROM,
      kilometresPerHour: Math.round(Math.abs(pose.speed) * 3.6),
      engineSpeed: pose.engineSpeed,
      gear: pose.gear === undefined ? undefined : pose.gear + 1,
      isLeftLit: this.lights.isLit.left,
      isRightLit: this.lights.isLit.right,
      isHighBeam: this.lights.isPassing,
    });

    const isNear = distance < FAR_DISTANCE;
    this.near.visible = isNear;
    this.far.visible = !isNear;
    if (isNear) {
      this.runningGear.roll(pose.speed * seconds);
      this.runningGear.move(travel, pose.wheelie);
    }
    this.bodyShade?.update();
    const { isOn } = this.lights;
    this.brakeLight.emissiveIntensity = !isOn ? 0 : pose.isBraking ? 2.5 : 0.4;
    for (const bloom of this.brakeBlooms) bloom.userData.glow.strength = !isOn ? 0 : pose.isBraking ? BRAKE_BLOOM : TAIL_BLOOM;
    this.dashboard.mesh.material.emissiveIntensity = isOn ? 1 : 0;
  }

  /** Without its rider the bike stands by itself with everything off, as while they walk around. */
  showRider(isShown: boolean): void {
    this.lights.isOn = isShown;
    this.rider.root.visible = isShown;
    if (this.tag) this.tag.visible = isShown;
  }

  showFromCockpit(isCockpit: boolean): void {
    this.isCockpit = isCockpit;
    this.rider.showFromCockpit(isCockpit);
  }

  /** Where the thrown rider is, or nothing while they sit on the bike. */
  get fallenRider(): { s: number; d: number; middle: THREE.Vector3 } | null {
    const { sliding } = this.thrown;
    if (!sliding) return null;
    const { place, hips, height } = sliding;
    return { ...place, middle: hips.setY(hips.y + height) };
  }

  /** Where the mirrors look from, or nothing while nobody can see into them. */
  get rearView(): THREE.Object3D | null {
    return this.isCockpit ? this.rearViewPoint : null;
  }

  showInMirrors(view: THREE.Texture): void {
    if (!this.mirrorGlass || this.mirrorGlass.map === view) return;
    this.mirrorGlass.map = view;
    this.mirrorGlass.needsUpdate = true;
  }

  /** Moves the eyes back for the cockpit view, by the metres that `stepBackToShow` gives for the right grip. */
  moveEyesBack(stepBackToShow: (grip: THREE.Vector3) => number): void {
    this.rider.eyesBack = stepBackToShow(this.rider.fromEyes(new THREE.Vector3(...this.fit.rightGrip)));
  }

  eyePosition(target: THREE.Vector3): THREE.Vector3 {
    return this.rider.eyePosition(target);
  }

  rearWheelPosition(target: THREE.Vector3): THREE.Vector3 {
    return target.set(0, 0, this.wheelbase / 2).applyMatrix4(this.root.matrixWorld);
  }

  /** Where the bike and its rider rub over the road or the barrier. Call once a frame, after `update`. */
  rubsOf(pose: BikePose, telemetry: Telemetry, road: Road): Rub[] {
    return this.rubs.read(pose, telemetry, road);
  }

  dispose(): void {
    this.plate.dispose();
    this.dashboard.dispose();
    this.rider.dispose();
    this.lights.beam.dispose();
    this.root.removeFromParent();
    for (const material of this.ownMaterials) material.dispose();
    this.tag?.material.map?.dispose();
    this.tag?.material.dispose();
  }
}
