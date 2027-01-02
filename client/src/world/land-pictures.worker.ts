import { DRAW_PICTURE, LAND_PICTURES } from "./land-pictures";

for (const name of LAND_PICTURES) {
  const bytes = DRAW_PICTURE[name]();
  self.postMessage({ name, bytes }, { transfer: [bytes.buffer] });
}
