import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/** Riders side by side in one picture: the name of the sheet, then what each of them does. */
const SEAT = 0.55;
const at = (act, seconds) => ({ act, seconds, seat: SEAT });
const SHEETS = {
  stretch: [0.8, 1.9, 3.4, 5, 6.6, 8, 9.8, 11.8].map((seconds) => at("stretch", seconds)),
  walk: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1.05].map((metres) => ({ act: "walk", metres })),
  seat: [at("stand", 0), at("sit", 0), at("drink", 1), at("drink", 4), at("drink", 7)],
  picture: ["squat", "kneel", "proud", "cheer", "wave", "wide", "selfie"].map((pose) => ({ act: "picture", seconds: 0, pose })),
};
const [outDir = "screenshots/rest", names = "all", outfits = "touring,classic"] = process.argv.slice(2);
const sheets = names === "all" ? Object.keys(SHEETS) : names.split(",");
if (sheets.some((name) => !SHEETS[name])) {
  console.error(`Usage: npm run rest-studio -- <folder> [<sheet>,...] [<outfit>,...]\nSheets: all, ${Object.keys(SHEETS).join(", ")}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, logLevel: "error" });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 480 } });
const errors = [];
page.on("pageerror", ({ message }) => errors.push(message));
await page.route("**/studio", (route) =>
  route.fulfill({ contentType: "text/html", body: '<body style="margin:0"><canvas style="width:100vw;height:100vh;display:block"></canvas>' }),
);
await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/studio`);
await page.evaluate(async ({ seat, outfits }) => {
  const load = (path) => import(path);
  const THREE = await load("/@id/three");
  const { Stage } = await load("/src/render/stage.ts");
  const { Atmosphere } = await load("/src/render/atmosphere.ts");
  const { loadModels } = await load("/src/content/models.ts");
  const { OUTFITS } = await load("/src/content/catalog.ts");
  const { dressedAs } = await load("/src/content/rider-look.ts");
  const { RiderView } = await load("/src/rider/rider-view.ts");
  const { onFoot, standOnFoot } = await load("/src/rider/on-foot.ts");
  const { stanceOf } = await load("/src/rider/stances.ts");
  const { createCrown } = await load("/src/rider/crown.ts");

  const stage = new Stage(document.querySelector("canvas"));
  stage.setGraphics("realistic");
  const atmosphere = new Atmosphere(stage.scene, {}, (sky) => stage.reflectionsOf(sky));
  stage.onQuality((quality) => atmosphere.setQuality(quality));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x55524d, roughness: 0.8 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  stage.scene.add(ground);
  const models = await loadModels(() => {});
  for (const id of outfits) await models.looks.addClothes(OUTFITS.get(id));

  const shown = new THREE.Group();
  stage.scene.add(shown);
  const bench = new THREE.MeshStandardMaterial({ color: 0x5c3b24, roughness: 0.85 });
  window.takeSheet = (acts, turn) => {
    shown.clear();
    acts.forEach((rest, index) => {
      const x = (index - (acts.length - 1) / 2) * 1.15;
      const rider = new RiderView(models, dressedAs({ outfit: outfits[index % outfits.length], body: index % 2 ? "female" : "male", helmet: "half" }), (part) => part.clone(), onFoot);
      if (rest.act === "drink") rider.takeOffHelmet(createCrown);
      standOnFoot(rider, stanceOf(rest));
      rider.root.position.x = x;
      rider.root.rotation.y = Math.PI + turn;
      shown.add(rider.root);
      if (rest.act !== "sit" && rest.act !== "drink") return;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.28), bench);
      plank.position.set(x, seat - 0.025, 0);
      plank.rotation.y = turn;
      shown.add(plank);
    });
    stage.camera.fov = 16;
    stage.camera.position.set(0, 1.5, 10.5);
    stage.camera.updateProjectionMatrix();
    stage.camera.lookAt(0, 0.95, 0);
    atmosphere.update(stage.camera.position, shown.position, 0);
    stage.render(0.016);
  };
}, { seat: SEAT, outfits: outfits.split(",") });

for (const name of sheets) {
  for (const [view, turn] of [["front", 0.35], ["side", 1.45]]) {
    await page.evaluate(([acts, turn]) => new Promise((done) => requestAnimationFrame(() => done(window.takeSheet(acts, turn)))), [SHEETS[name], turn]);
    await page.screenshot({ path: `${outDir}/${name}-${view}.png` });
  }
  console.log(name);
}
await browser.close();
await vite.close();
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
