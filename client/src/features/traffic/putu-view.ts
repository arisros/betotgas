import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import putuUrl from "../../content/models/gerobak_putu.glb?url";
import type { Road } from "../../sim/road/road";
import { PUTU_CAKE_COUNT, type PutuVendor } from "../../sim/traffic/putu";

export const PUTU_SIGN_TEXT = "putu ne dewe di dol";

const DRAW_DISTANCE = 220;
const SHADOW_DISTANCE = 28;
const AXLE_REACH = 0.65;
/** Vendor mesh in gerobak_putu.sculta sits at y = +1.40 (Three.js z = -1.40). */
const VENDOR_MODEL_Z = -1.4;
const CART_SIDE_REST_HEIGHT = 0.38;

const SIGN_BOARDS = [
  // +X faces -s (straight toward oncoming touring riders as cart crosses right -> left)
  { width: 1.28, height: 0.52, at: [0.368, 0.77, 0] as const, turn: Math.PI / 2 },
  // -X faces +s (readable in mirrors and after passing)
  { width: 1.28, height: 0.52, at: [-0.368, 0.77, 0] as const, turn: -Math.PI / 2 },
] as const;

const LANTERN_AT = [0.32, 1.83, 0.64] as const;
const SPOUT_AT = [-0.11, 1.56, -0.36] as const;
const STEAM_PUFFS = 5;

export interface PutuModelGroups {
  cart: THREE.Object3D;
  putuStock: THREE.Object3D;
  vendor: THREE.Object3D;
  shadowCasters: THREE.Mesh[];
}

/** Separates the Sculta gerobak_putu GLTF scene into cart, display stock, and vendor groups. */
export function extractPutuParts(model: THREE.Object3D): PutuModelGroups {
  const cart = model.getObjectByName("cart") ?? new THREE.Group();
  const putuStock = model.getObjectByName("putu_stock") ?? new THREE.Group();
  const vendor = model.getObjectByName("vendor") ?? new THREE.Group();
  cart.removeFromParent();
  putuStock.removeFromParent();
  vendor.removeFromParent();
  vendor.position.z -= VENDOR_MODEL_Z;

  const shadowCasters: THREE.Mesh[] = [];
  for (const group of [cart, putuStock, vendor]) {
    group.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const mat = node.material as THREE.MeshStandardMaterial;
      if (mat.name === "glass") {
        mat.transparent = true;
        mat.opacity = 0.34;
        mat.depthWrite = false;
        mat.side = THREE.DoubleSide;
      } else {
        shadowCasters.push(node);
      }
    });
  }
  return { cart, putuStock, vendor, shadowCasters };
}

/** Draws the kue putu illustration and the bold sign "putu ne dewe di dol" onto a 2D canvas. */
export function drawPutuSign(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  // Warm cream sign board background
  ctx.fillStyle = "#fff4d4";
  ctx.fillRect(0, 0, width, height);

  // Pandan-green outer frame and warm gold inner trim
  ctx.strokeStyle = "#165c29";
  ctx.lineWidth = 18;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  ctx.strokeStyle = "#e09a24";
  ctx.lineWidth = 6;
  ctx.strokeRect(26, 26, width - 52, height - 52);

  // --- Left panel: Kue Putu illustration on a banana leaf ---
  const leafX = width * 0.2;
  const leafY = height * 0.72;
  ctx.save();
  ctx.translate(leafX, leafY);

  // Banana leaf plate
  ctx.fillStyle = "#1e7a34";
  ctx.strokeStyle = "#0e401b";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(0, 18, 138, 48, -0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Leaf midrib line
  ctx.strokeStyle = "#3ba84c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-118, 24);
  ctx.quadraticCurveTo(0, 8, 118, 10);
  ctx.stroke();

  const drawUprightPutu = (cx: number, cy: number, tilt: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.fillStyle = "#2db83d";
    ctx.strokeStyle = "#0f4719";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(-27, -80, 54, 84, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#5ed666";
    ctx.fillRect(-16, -70, 10, 64);

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#d9d1bc";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -78, 31, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#8c3d12";
    ctx.beginPath();
    ctx.ellipse(0, -79, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawUprightPutu(-46, -2, -0.14);
  drawUprightPutu(44, -6, 0.14);
  drawUprightPutu(-2, 10, 0.02);

  // Tilted piece showing palm-sugar core
  ctx.save();
  ctx.translate(20, 26);
  ctx.rotate(0.45);
  ctx.fillStyle = "#2ca83b";
  ctx.strokeStyle = "#0f4719";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(-40, -18, 76, 36, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#853810";
  ctx.beginPath();
  ctx.ellipse(34, 0, 8, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Grated coconut flakes
  ctx.fillStyle = "#fffdf6";
  for (const [fx, fy] of [[-78, 18], [-55, 32], [-18, 36], [56, 34], [84, 16], [68, 4]]) {
    ctx.beginPath();
    ctx.ellipse(fx!, fy!, 7, 3.5, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rising steam wisps
  ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  for (const sx of [-32, 6, 40]) {
    ctx.beginPath();
    ctx.moveTo(sx, -110);
    ctx.bezierCurveTo(sx - 18, -140, sx + 18, -164, sx - 4, -194);
    ctx.stroke();
  }
  ctx.restore();

  // --- Right panel: Large high-contrast "putu ne dewe di dol" ---
  const textX = width * 0.66;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  ctx.font = "900 116px 'Barlow Condensed', system-ui, sans-serif";
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#ffffff";
  ctx.strokeText("putu ne dewe", textX, 146, width * 0.59);
  ctx.fillStyle = "#105922";
  ctx.fillText("putu ne dewe", textX, 146, width * 0.59);

  ctx.font = "900 144px 'Barlow Condensed', system-ui, sans-serif";
  ctx.lineWidth = 16;
  ctx.strokeStyle = "#1b140d";
  ctx.strokeText("di dol", textX, 294, width * 0.55);
  ctx.fillStyle = "#e52d20";
  ctx.fillText("di dol", textX, 294, width * 0.55);
}

function signBoardMesh(): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 424;
  drawPutuSign(canvas.getContext("2d")!, canvas.width, canvas.height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const boards = SIGN_BOARDS.map(({ width, height, at, turn }) =>
    new THREE.PlaneGeometry(width, height).rotateY(turn).translate(at[0], at[1], at[2]),
  );
  return new THREE.Mesh(
    mergeGeometries(boards),
    new THREE.MeshStandardMaterial({
      map, color: 0x787878, roughness: 0.88, metalness: 0,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.22,
    }),
  );
}

function lanternGlowSprite(): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,250,210,1)");
  grad.addColorStop(0.35, "rgba(255,220,120,0.75)");
  grad.addColorStop(1, "rgba(255,190,80,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  sprite.scale.set(0.5, 0.5, 1);
  sprite.userData.glow = { points: [0, 0, 0, 0, 0, 0], color: 0xffdc78, width: 3, height: 3 };
  sprite.position.set(LANTERN_AT[0], LANTERN_AT[1], LANTERN_AT[2]);
  return sprite;
}

/** Draws the crossing kue putu pushcart, signboards, steam puffs, vendor, and scattered flying cakes. */
export class PutuView {
  readonly root = new THREE.Group();
  private readonly cartRoot = new THREE.Group();
  private readonly vendorRoot = new THREE.Group();
  private readonly putuStock: THREE.Object3D;
  private readonly shadowCasters: THREE.Mesh[];
  private readonly steamPuffs: THREE.Mesh[] = [];
  private readonly cakeBodies: THREE.InstancedMesh;
  private readonly cakeTops: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly topOffset = new THREE.Matrix4().makeTranslation(0, 0.068, 0);
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly scale = new THREE.Vector3(1, 1, 1);

  static async load(road: Road): Promise<PutuView> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(putuUrl);
    return new PutuView(road, extractPutuParts(gltf.scene));
  }

  constructor(private readonly road: Road, parts: PutuModelGroups) {
    this.putuStock = parts.putuStock;
    this.shadowCasters = parts.shadowCasters;
    this.cartRoot.add(parts.cart, this.putuStock, signBoardMesh(), lanternGlowSprite());

    const puffGeo = new THREE.SphereGeometry(0.085, 6, 5);
    for (let i = 0; i < STEAM_PUFFS; i++) {
      const puffMat = new THREE.MeshBasicMaterial({ color: 0xf4f7f8, transparent: true, opacity: 0.45, depthWrite: false });
      const puff = new THREE.Mesh(puffGeo, puffMat);
      this.steamPuffs.push(puff);
      this.cartRoot.add(puff);
    }

    this.vendorRoot.add(parts.vendor);

    // 24 flying / scattered kue putu cakes (pandan green cylinder + white grated coconut cap)
    const cakeGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.125, 7);
    const topGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.032, 7);
    this.cakeBodies = new THREE.InstancedMesh(cakeGeo, new THREE.MeshStandardMaterial({ color: 0x2cb83a, roughness: 0.8 }), PUTU_CAKE_COUNT);
    this.cakeTops = new THREE.InstancedMesh(topGeo, new THREE.MeshStandardMaterial({ color: 0xfaf7ee, roughness: 0.88 }), PUTU_CAKE_COUNT);
    this.cakeBodies.frustumCulled = this.cakeTops.frustumCulled = false;
    this.cakeBodies.visible = this.cakeTops.visible = false;

    Object.assign(this.cartRoot.userData, {
      takesShadow: true, grounding: { halfWidth: 0.35, halfLength: 0.75, touchX: 0.29, touchZ: 0.1, darkness: 0.7 },
    });
    Object.assign(this.vendorRoot.userData, {
      takesShadow: true, grounding: { halfWidth: 0.12, halfLength: 0.1, touchX: 0.1, touchZ: 0.04, darkness: 0.6 },
    });
    this.root.add(this.cartRoot, this.vendorRoot, this.cakeBodies, this.cakeTops);
    this.root.visible = false;
  }

  update(putu: PutuVendor, camera: THREE.Vector3): void {
    if (!putu.isActive) {
      this.root.visible = false;
      return;
    }

    // Cart faces from right (+d) to left (-d)
    const front = this.road.toWorld(putu.s, putu.d - AXLE_REACH);
    const rear = this.road.toWorld(putu.s, putu.d + AXLE_REACH);
    this.position.set((front.x + rear.x) / 2, (front.y + rear.y) / 2, (front.z + rear.z) / 2);
    const distance = this.position.distanceTo(camera);
    if (distance > DRAW_DISTANCE) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    const along = Math.hypot(front.x - rear.x, front.z - rear.z) || 1;
    const yaw = Math.atan2(front.x - rear.x, front.z - rear.z);
    const pitch = -Math.atan((front.y - rear.y) / along);

    // Cart pose (rolls ~90 deg onto its side when hit)
    const walkSway = putu.phase === "crossing" ? Math.sin(putu.walkSeconds * 5.2) * 0.018 : 0;
    const roll = putu.phase === "fallen" ? putu.tipDirection * putu.tipAngle : walkSway;
    const tipLift = putu.phase === "fallen" ? Math.sin(putu.tipAngle) * CART_SIDE_REST_HEIGHT : 0;
    this.cartRoot.position.set(this.position.x, this.position.y + tipLift, this.position.z);
    this.euler.set(pitch, yaw, roll);
    this.cartRoot.quaternion.setFromEuler(this.euler);

    const castsShadow = distance < SHADOW_DISTANCE;
    for (const mesh of this.shadowCasters) mesh.castShadow = castsShadow;
    this.putuStock.visible = putu.phase !== "fallen";

    // Rising white steam puffs from kettle whistle spout while upright
    const showSteam = putu.isWhistling;
    for (let i = 0; i < this.steamPuffs.length; i++) {
      const puff = this.steamPuffs[i]!;
      puff.visible = showSteam;
      if (!showSteam) continue;
      const life = ((putu.steamSeconds * 1.15 + i / this.steamPuffs.length) % 1 + 1) % 1;
      puff.position.set(
        SPOUT_AT[0] + Math.sin(life * 5 + i) * 0.05,
        SPOUT_AT[1] + life * 0.85,
        SPOUT_AT[2] + life * 0.08,
      );
      const size = 0.55 + life * 1.45;
      puff.scale.set(size, size, size);
      (puff.material as THREE.MeshBasicMaterial).opacity = (1 - life) * 0.48;
    }

    // Vendor pose (steps smoothly while pushing, hops back surprised on crash)
    const vendorPos = this.road.toWorld(putu.vendorS, putu.vendorD);
    const stepBob = putu.phase === "crossing" ? Math.abs(Math.sin(putu.walkSeconds * 5.2)) * 0.035 : 0;
    const surpriseTilt = putu.phase === "fallen" ? -Math.min(putu.fallSeconds * 1.2, 0.25) : 0;
    this.vendorRoot.position.set(vendorPos.x, vendorPos.y + stepBob + putu.vendorJump, vendorPos.z);
    this.euler.set(pitch + surpriseTilt, yaw, 0);
    this.vendorRoot.quaternion.setFromEuler(this.euler);

    // Scattered flying kue putu cakes after impact
    const hasCakes = putu.phase === "fallen" && putu.cakes.length > 0;
    this.cakeBodies.visible = this.cakeTops.visible = hasCakes;
    if (hasCakes) {
      this.cakeBodies.count = this.cakeTops.count = putu.cakes.length;
      for (let i = 0; i < putu.cakes.length; i++) {
        const cake = putu.cakes[i]!;
        const ground = this.road.toWorld(cake.s, cake.d);
        this.position.set(ground.x, ground.y + cake.y, ground.z);
        this.euler.set(cake.rotX, cake.rotY, cake.rotZ);
        this.matrix.compose(this.position, this.rotation.setFromEuler(this.euler), this.scale);
        this.cakeBodies.setMatrixAt(i, this.matrix);
        this.matrix.multiply(this.topOffset);
        this.cakeTops.setMatrixAt(i, this.matrix);
      }
      this.cakeBodies.instanceMatrix.needsUpdate = true;
      this.cakeTops.instanceMatrix.needsUpdate = true;
    }
  }
}
