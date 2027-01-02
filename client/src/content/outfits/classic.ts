import type { OutfitSpec } from "../catalog";

export default {
  id: "classic", name: "Klasik", body: "male", jacket: "touring", helmet: "classic", gloves: "touring",
  colors: { jacket: "#4a2f1d", denim: "#7a6a4c", boot: "#3b2416", boot_trim: "#70432a", sole: "#9a7350" },
} satisfies OutfitSpec;
