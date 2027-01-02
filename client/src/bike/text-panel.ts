import * as THREE from "three";

/** A small sign drawn as text, such as the number plate. */
export class TextPanel {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly context: CanvasRenderingContext2D;
  private shown = "";

  constructor(width: number, height: number, private readonly ink: string, private readonly paper: string) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = Math.round((256 * height) / width);
    this.context = canvas.getContext("2d")!;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map }));
  }

  /** `below` is a smaller second line. */
  show(text: string, below = ""): void {
    const both = `${text}\n${below}`;
    if (both === this.shown) return;
    this.shown = both;
    const { context } = this;
    const { width, height } = context.canvas;
    context.fillStyle = this.paper;
    context.fillRect(0, 0, width, height);
    context.fillStyle = this.ink;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const line = (words: string, size: number, middle: number) => {
      context.font = `italic 800 ${height * size}px 'Barlow Condensed', sans-serif`;
      context.fillText(words, width / 2, height * middle, width * 0.9);
    };
    if (!below) line(text, 0.8, 0.54);
    else {
      line(text, 0.68, 0.37);
      line(below, 0.3, 0.82);
    }
    this.mesh.material.map!.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
  }
}
