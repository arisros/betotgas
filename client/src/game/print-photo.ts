const LONGEST_SIDE = 1500;
const JPEG_QUALITY = 0.9;

/** Cuts a picture of this size out of the middle of the canvas. Call it right after drawing, before the next frame. */
export function printPhoto(canvas: HTMLCanvasElement, width: number, height: number, caption: string): Promise<Blob | null> {
  const scale = Math.min(LONGEST_SIDE / Math.max(width, height), 1);
  const print = document.createElement("canvas");
  print.width = Math.round(width * scale);
  print.height = Math.round(height * scale);
  const context = print.getContext("2d")!;
  context.drawImage(canvas, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height, 0, 0, print.width, print.height);

  const letter = print.height / 16;
  context.fillStyle = "#fff6dc";
  context.shadowColor = "rgb(0 0 0 / 0.6)";
  context.shadowBlur = letter / 4;
  context.font = `italic 800 ${letter}px 'Barlow Condensed', sans-serif`;
  context.fillText("BETOT GAS", letter * 0.7, print.height - letter * 0.8);
  context.textAlign = "right";
  context.font = `600 ${letter * 0.7}px 'Barlow Condensed', sans-serif`;
  context.fillText(caption, print.width - letter * 0.7, print.height - letter * 0.8);
  return new Promise((resolve) => print.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
}
