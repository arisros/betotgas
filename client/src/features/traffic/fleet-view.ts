import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import angkotUrl from "../../content/models/angkot.glb?url";
import busUrl from "../../content/models/bus.glb?url";
import suvUrl from "../../content/models/suv.glb?url";
import broadSuvUrl from "../../content/models/suv_garang.glb?url";
import ruggedSuvUrl from "../../content/models/suv_petualang.glb?url";
import scooterUrl from "../../content/models/motor_ibu.glb?url";
import motorbikeUrl from "../../content/models/motor_warga.glb?url";
import pigPickupUrl from "../../content/models/pikap_babi.glb?url";
import tofuPickupUrl from "../../content/models/pikap_tahu_bulat.glb?url";
import truckUrl from "../../content/models/truk.glb?url";
import chickenTruckUrl from "../../content/models/truk_ayam.glb?url";
import boxTruckUrl from "../../content/models/truk_boks.glb?url";
import { GRAVITY } from "../../sim/ride/crash";
import type { Road } from "../../sim/road/road";
import { MAX_CONVOY_BIKES } from "../../sim/traffic/convoy";
import { KINDS, type Vehicle, type VehicleKind } from "../../sim/traffic/fleet";
import { BusView } from "./bus-view";
import { ConvoyView } from "./convoy-view";
import { glowAsBrake } from "./lamp-glow";
import { SuvArt } from "./suv-art";
import { TofuSigns } from "./tofu-signs";
import { BRUSH_FONT, TruckArt } from "./truck-art";
import { keepSurface, vehicleMaterial } from "./vehicle-surface";

const MODEL_URLS: Record<Exclude<VehicleKind, "bus">, string> = {
  angkot: angkotUrl, truck: truckUrl, boxTruck: boxTruckUrl,
  chickenTruck: chickenTruckUrl, pigPickup: pigPickupUrl, tofuPickup: tofuPickupUrl, motorbike: motorbikeUrl, scooter: scooterUrl, suv: suvUrl,
};
/** Bodies an SUV can have besides the one above. They come later, and until then the one above is drawn. */
const MORE_SUV_URLS = { ruggedSuv: ruggedSuvUrl, broadSuv: broadSuvUrl };
type MoreSuv = keyof typeof MORE_SUV_URLS;
const SUV_SHAPES = ["suv", "ruggedSuv", "broadSuv"] as const;
/** One picture covers the paint and the glass of the bus. */
const BUS_SURFACE = { roughness: 0.42, metalness: 0.1 };
/** The bus and convoy scooters have their own views and lights, so they are not drawn in the fleet instances. */
type FleetKind = Exclude<VehicleKind, "bus" | "scooter">;
const PAINTS: Record<FleetKind, number[]> = {
  angkot: [0x2f6f9f, 0x2f7d4f, 0xb5402c, 0xd8a02a],
  truck: [0xc98b22, 0x3f6f8f, 0x9c3b2c, 0x4c7a4c],
  boxTruck: [0x2a5d86, 0xb23a2e, 0x2f7a63, 0xd07a1f],
  chickenTruck: [0x2f6f9f, 0xb23a2e, 0x3d7a48, 0xd9d6cc],
  pigPickup: [0xd9d6cc, 0x26282b, 0x3f6f8f, 0x8d9196],
  tofuPickup: [0xd9d6cc, 0x2f6f9f, 0x26282b],
  motorbike: [0x4f6b46, 0x26282b, 0x2b4f86, 0x8d9196],
  // The first with the third, or the second with the fourth, are on the road together.
  suv: [0x4a505c, 0xe2e4e6, 0x96201a, 0x17191c],
};
const SUVS = 2;
const TOFU_PICKUPS = 2;
/** Middle of the painted board on each truck: metres above the road and behind the middle of the truck. */
const ART_PLACES: Partial<Record<VehicleKind, { height: number; back: number }>> = {
  truck: { height: 1.41, back: 2.955 },
  boxTruck: { height: 1.86, back: 2.925 },
};
const LIT_BRAKE = 0xff2a18;
const DRAW_DISTANCE = 215;
/** The sun's shadow reaches no farther than this from the camera. */
const SHADOW_DISTANCE = 24;
const AXLE_SHARE = 0.3;
/** A slower vehicle is turned no further than at this speed. Metres per second. */
const SLANT_SPEED = 3;

const SOFT_SHADOW_EDGE = 0.35;
const SOFT_SHADOW_DARKNESS = 0.5;
const SOFT_SHADOW_HEIGHT = 0.03;

const FULL_SIZE = new THREE.Vector3(1, 1, 1);

interface Parts {
  body: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  brake: THREE.BufferGeometry;
  signalLeft: THREE.BufferGeometry;
}

type Meshes = Record<"body" | "paint" | "brake", THREE.InstancedMesh>;

/** A model may have no part of one sort, and merging nothing throws. */
const merged = (geometries: THREE.BufferGeometry[]) => (geometries.length > 0 ? mergeGeometries(geometries) : new THREE.BufferGeometry());

/** The files store corners in small integers, which cannot be moved into place. */
function floats(source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const values = Array.from({ length: source.count }, (_, at) => [source.getX(at), source.getY(at), source.getZ(at)]).flat();
  return new THREE.Float32BufferAttribute(values, 3);
}

/** One geometry for each part that has its own colour. The rest keeps its colours in the corners. */
export function partsOf(model: THREE.Object3D): Parts {
  const found: Record<keyof Parts, THREE.BufferGeometry[]> = { body: [], paint: [], brake: [], signalLeft: [] };
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const material = node.material as THREE.MeshStandardMaterial;
    const { name, color } = material;
    const source: THREE.BufferGeometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
    const part = new THREE.BufferGeometry();
    part.setAttribute("position", floats(source.getAttribute("position")));
    part.setAttribute("normal", floats(source.getAttribute("normal")));
    part.applyMatrix4(node.matrixWorld);
    if (name === "paint") {
      keepSurface(part, material);
      found.paint.push(part);
      return;
    }
    if (name === "brake") found.brake.push(part.clone());
    if (name === "signal_left") found.signalLeft.push(part.clone());
    const colors = Array.from({ length: part.getAttribute("position").count }, () => [color.r, color.g, color.b]).flat();
    part.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    keepSurface(part, material);
    found.body.push(part);
  });
  return {
    body: merged(found.body), paint: merged(found.paint),
    brake: merged(found.brake), signalLeft: merged(found.signalLeft),
  };
}

/** A dark patch of one square metre that fades at its edge. The lowest quality has no other shadow. */
function softShadow(): THREE.BufferGeometry {
  const steps = [-0.5 - SOFT_SHADOW_EDGE / 2, -0.5 + SOFT_SHADOW_EDGE / 2, 0.5 - SOFT_SHADOW_EDGE / 2, 0.5 + SOFT_SHADOW_EDGE / 2];
  const geometry = new THREE.PlaneGeometry(1, 1, 3, 3);
  const position = geometry.getAttribute("position");
  const colors: number[] = [];
  for (let index = 0; index < position.count; index++) {
    const [column, row] = [index % 4, Math.floor(index / 4)];
    position.setXY(index, steps[column]!, -steps[row]!);
    const isInside = column % 3 !== 0 && row % 3 !== 0;
    colors.push(0, 0, 0, isInside ? SOFT_SHADOW_DARKNESS : 0);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  return geometry.rotateX(-Math.PI / 2);
}

function instances(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

/** Every vehicle on the road, drawn in a few calls for each kind. */
export class FleetView {
  readonly root = new THREE.Group();
  private readonly shadow: THREE.InstancedMesh;
  private readonly art: TruckArt;
  private readonly suvArt = new SuvArt(SUVS);
  private readonly tofuSigns = new TofuSigns(TOFU_PICKUPS);
  private readonly artPlace = new THREE.Matrix4();
  private readonly bus: BusView;
  private readonly convoy: ConvoyView;
  private readonly kinds: Record<FleetKind, Meshes> & Partial<Record<MoreSuv, Meshes>>;
  private readonly meshesOf: (shape: FleetKind | MoreSuv, parts: Parts) => Meshes;
  private readonly matrix = new THREE.Matrix4();
  private readonly size = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly turn = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly color = new THREE.Color();

  static async load(road: Road, mostVehicles: number): Promise<FleetView> {
    const loader = new GLTFLoader();
    const load = async (kind: keyof typeof MODEL_URLS) => partsOf((await loader.loadAsync(MODEL_URLS[kind])).scene);
    const [angkot, truck, boxTruck, chickenTruck, pigPickup, tofuPickup, motorbike, scooter, suv, bus] = await Promise.all([
      load("angkot"), load("truck"), load("boxTruck"), load("chickenTruck"), load("pigPickup"), load("tofuPickup"), load("motorbike"), load("scooter"), load("suv"),
      loader.loadAsync(busUrl),
    ]);
    await document.fonts.load(BRUSH_FONT).catch(() => []);
    const view = new FleetView(road, { angkot, truck, boxTruck, chickenTruck, pigPickup, tofuPickup, motorbike, scooter, suv }, bus.scene, mostVehicles);
    for (const shape of Object.keys(MORE_SUV_URLS) as MoreSuv[]) {
      loader.loadAsync(MORE_SUV_URLS[shape]).then(
        ({ scene }) => view.addSuv(shape, partsOf(scene)),
        (error: unknown) => console.warn(`${shape} did not load`, error),
      );
    }
    return view;
  }

  private constructor(private readonly road: Road, parts: Record<keyof typeof MODEL_URLS, Parts>, bus: THREE.Object3D, mostVehicles: number) {
    const body = new THREE.MeshLambertMaterial({ vertexColors: true });
    const paint = new THREE.MeshLambertMaterial();
    const brake = new THREE.MeshBasicMaterial({ color: LIT_BRAKE, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const glossyBody = vehicleMaterial({ vertexColors: true });
    const glossyPaint = vehicleMaterial({});
    this.meshesOf = (shape, { body: bodyPart, paint: paintPart, brake: brakePart }) => {
      const meshes = {
        body: instances(bodyPart, body, mostVehicles), paint: instances(paintPart, paint, mostVehicles), brake: instances(brakePart, brake, mostVehicles),
      };
      glowAsBrake(meshes.brake);
      const { width, length } = KINDS[shape in MORE_SUV_URLS ? "suv" : shape as FleetKind];
      const isTwoWheeler = shape === "motorbike";
      Object.assign(meshes.body.userData, {
        takesShadow: true, plainMaterial: body, glossyMaterial: glossyBody,
        grounding: {
          halfWidth: isTwoWheeler ? 0.16 : width / 2, halfLength: length / 2,
          touchX: isTwoWheeler ? 0 : width * 0.44, touchZ: length * (isTwoWheeler ? 0.33 : 0.3), darkness: isTwoWheeler ? 0.5 : 0.85,
        },
      });
      Object.assign(meshes.paint.userData, { takesShadow: true, plainMaterial: paint, glossyMaterial: glossyPaint });
      return meshes;
    };
    const meshesOf = (kind: FleetKind) => this.meshesOf(kind, parts[kind]);
    this.kinds = {
      angkot: meshesOf("angkot"), truck: meshesOf("truck"), boxTruck: meshesOf("boxTruck"),
      chickenTruck: meshesOf("chickenTruck"), pigPickup: meshesOf("pigPickup"), tofuPickup: meshesOf("tofuPickup"), motorbike: meshesOf("motorbike"),
      suv: meshesOf("suv"),
    };
    this.shadow = instances(softShadow(), new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), mostVehicles + 1 + SUVS + MAX_CONVOY_BIKES);
    this.shadow.userData.isSoftBlob = true;
    this.bus = new BusView(bus, brake);
    const busPaint = this.bus.body.material as THREE.MeshLambertMaterial;
    keepSurface(this.bus.body.geometry, BUS_SURFACE);
    this.convoy = new ConvoyView(parts.scooter, body, brake);
    Object.assign(this.bus.body.userData, {
      takesShadow: true, plainMaterial: busPaint, glossyMaterial: vehicleMaterial({ map: busPaint.map }),
      grounding: { halfWidth: 1.2, halfLength: 5.5, touchX: 0.95, touchZ: 2.75, darkness: 0.85 },
    });
    for (const scooter of this.convoy.bodies) {
      Object.assign(scooter.userData, {
        takesShadow: true, plainMaterial: body, glossyMaterial: glossyBody,
        grounding: { halfWidth: 0.16, halfLength: 0.95, touchX: 0, touchZ: 0.63, darkness: 0.5 },
      });
    }
    this.art = new TruckArt(mostVehicles);
    this.root.add(this.shadow, this.art.mesh, this.suvArt.names, this.suvArt.tailNames, this.suvArt.glows, this.tofuSigns.mesh, this.bus.root, this.convoy.root);
    for (const meshes of Object.values(this.kinds)) this.root.add(meshes.body, meshes.paint, meshes.brake);
  }

  private addSuv(shape: MoreSuv, parts: Parts): void {
    const meshes = this.meshesOf(shape, parts);
    this.kinds[shape] = meshes;
    this.root.add(meshes.body, meshes.paint, meshes.brake);
  }

  /** The meshes that draw a vehicle. */
  private shapeOf(kind: FleetKind, sticker: number): Meshes {
    return (kind === "suv" && this.kinds[SUV_SHAPES[sticker]!]) || this.kinds[kind];
  }

  /** `places` is where each vehicle is, in metres along the road. */
  update(vehicles: readonly Vehicle[], places: readonly number[], camera: THREE.Vector3, isBusFlashing: boolean, isConvoyBlinking = false,
    flashing: ReadonlySet<Vehicle> = new Set()): void {
    this.bus.hide();
    this.suvArt.clear();
    this.tofuSigns.mesh.count = 0;
    this.convoy.hide();
    this.shadow.count = this.art.mesh.count = 0;
    for (const meshes of Object.values(this.kinds)) {
      for (const mesh of Object.values(meshes)) {
        mesh.count = 0;
        mesh.castShadow = false;
      }
    }
    vehicles.forEach((vehicle, index) => {
      if (vehicle.isOnRoad) this.draw(vehicle, places[index]!, camera, isBusFlashing, isConvoyBlinking, flashing.has(vehicle));
    });
    this.art.finish();
    this.suvArt.finish();
    this.tofuSigns.finish();
    for (const mesh of [this.shadow, ...Object.values(this.kinds).flatMap((meshes) => Object.values(meshes))]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private draw(vehicle: Vehicle, s: number, camera: THREE.Vector3, isBusFlashing: boolean, isConvoyBlinking: boolean, isFlashing: boolean): void {
    const { kind, direction, d, speed, isBraking, sideSpeed } = vehicle;
    const { length, width } = KINDS[kind];
    const reach = length * AXLE_SHARE * direction;
    // The nose points where it is going while it moves aside.
    const slant = (sideSpeed / Math.max(speed, SLANT_SPEED)) * length * AXLE_SHARE;
    const front = this.road.toWorld(s + reach, d + slant);
    const rear = this.road.toWorld(s - reach, d - slant);
    this.position.set((front.x + rear.x) / 2, (front.y + rear.y) / 2, (front.z + rear.z) / 2);
    const distance = this.position.distanceTo(camera);
    if (distance > DRAW_DISTANCE) return;

    front.y += this.road.bumpHeight(s + reach, d);
    rear.y += this.road.bumpHeight(s - reach, d);
    this.position.y = (front.y + rear.y) / 2;
    const along = Math.hypot(front.x - rear.x, front.z - rear.z) || 1;
    const lean = kind === "motorbike" || kind === "scooter"
      ? Math.atan((speed * speed * this.road.at(s).curvature * direction) / GRAVITY)
      : 0;
    this.turn.set(-Math.atan((front.y - rear.y) / along), Math.atan2(front.x - rear.x, front.z - rear.z), lean);
    this.matrix.compose(this.position, this.rotation.setFromEuler(this.turn), FULL_SIZE);

    if (kind === "bus") {
      this.bus.show(this.matrix, isBraking, isBusFlashing, distance < SHADOW_DISTANCE);
    } else if (kind === "scooter") {
      this.convoy.showNext(this.matrix, vehicle.look, isBraking, isConvoyBlinking, distance < SHADOW_DISTANCE);
    } else {
      this.drawInstance(kind, vehicle);
      if (kind === "suv") this.suvArt.add(this.matrix, isFlashing, this.shapeOf(kind, vehicle.sticker) === this.kinds.suv);
      if (kind === "tofuPickup") this.tofuSigns.add(this.matrix);
      if (distance < SHADOW_DISTANCE) {
        const { body, paint } = this.shapeOf(kind, vehicle.sticker);
        body.castShadow = paint.castShadow = true;
      }
    }

    this.turn.z = 0;
    this.position.y += SOFT_SHADOW_HEIGHT;
    this.matrix.compose(this.position, this.rotation.setFromEuler(this.turn), this.size.set(width, 1, length));
    this.shadow.setMatrixAt(this.shadow.count++, this.matrix);
  }

  private drawInstance(kind: FleetKind, { look, sticker, isBraking }: Vehicle): void {
    const { body, paint, brake } = this.shapeOf(kind, sticker);
    const paints = PAINTS[kind];
    paint.setColorAt(paint.count, this.color.set(paints[Math.floor(look * paints.length)]!));
    paint.setMatrixAt(paint.count++, this.matrix);
    body.setMatrixAt(body.count++, this.matrix);
    if (isBraking) brake.setMatrixAt(brake.count++, this.matrix);
    const artPlace = ART_PLACES[kind];
    if (artPlace) this.art.add(sticker, this.artPlace.makeTranslation(0, artPlace.height, -artPlace.back).premultiply(this.matrix));
  }
}
