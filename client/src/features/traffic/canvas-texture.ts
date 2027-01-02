import * as THREE from "three";

export function canvasTexture(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A round headlight flare. */
export const glowTexture = () => canvasTexture(64, 64, (context) => {
  const light = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, "rgba(255,255,255,1)");
  light.addColorStop(0.3, "rgba(255,244,200,0.8)");
  light.addColorStop(1, "rgba(255,220,140,0)");
  context.fillStyle = light;
  context.fillRect(0, 0, 64, 64);
});
