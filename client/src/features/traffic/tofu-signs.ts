import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTexture } from "./canvas-texture";

/** Metres in the model's frame, where forward is +Z. */
const TAILGATE = { width: 1.46, height: 0.37, up: 1, back: 2.256 };
const SIDE = { width: 2.2, height: 0.27, up: 0.8, back: 0.9, out: 0.829 };
const [WIDTH, HEIGHT, TAILGATE_HEIGHT] = [1024, 384, 256];
const FONT = "'Barlow Condensed', sans-serif";

/** Shows the rows of the picture from `top` to `bottom`, as shares counted from its upper edge. */
function board(width: number, height: number, top: number, bottom: number): THREE.BufferGeometry {
  const plane = new THREE.PlaneGeometry(width, height);
  const uv = plane.getAttribute("uv");
  for (let corner = 0; corner < uv.count; corner++) uv.setY(corner, 1 - (uv.getY(corner) > 0.5 ? top : bottom));
  return plane;
}

function boards(): THREE.BufferGeometry {
  const split = TAILGATE_HEIGHT / HEIGHT;
  return mergeGeometries([
    board(TAILGATE.width, TAILGATE.height, 0, split).rotateY(Math.PI).translate(0, TAILGATE.up, -TAILGATE.back),
    ...[1, -1].map((side) => board(SIDE.width, SIDE.height, split, 1).rotateY(side * Math.PI / 2).translate(side * SIDE.out, SIDE.up, -SIDE.back)),
  ]);
}

function lettering(): THREE.Texture {
  return canvasTexture(WIDTH, HEIGHT, (context) => {
    const write = (text: string, x: number, y: number, size: number, color: string, widest: number) => {
      context.font = `italic 800 ${size}px ${FONT}`;
      context.fillStyle = color;
      context.fillText(text, x, y, widest);
    };
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#f6c526";
    context.fillRect(0, 0, WIDTH, TAILGATE_HEIGHT);
    context.fillStyle = "#b3201a";
    context.fillRect(0, 170, WIDTH, TAILGATE_HEIGHT - 170);
    write("TAHU BULAT", WIDTH / 2, 92, 176, "#b3201a", 980);
    write("DIGORENG DADAKAN • Rp500", WIDTH / 2, 216, 78, "#fff6dc", 980);
    context.fillStyle = "#b3201a";
    context.fillRect(0, TAILGATE_HEIGHT, WIDTH, HEIGHT - TAILGATE_HEIGHT);
    write("TAHU BULAT • GURIH-GURIH NYOI!", WIDTH / 2, 324, 92, "#ffd23c", 980);
  });
}

/** The painted boards on the tahu bulat pickups, in one draw call. */
export class TofuSigns {
  readonly mesh: THREE.InstancedMesh;

  constructor(count: number) {
    this.mesh = new THREE.InstancedMesh(boards(), new THREE.MeshLambertMaterial({ map: lettering() }), count);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  add(matrix: THREE.Matrix4): void {
    this.mesh.setMatrixAt(this.mesh.count++, matrix);
  }

  finish(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
