import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/** Camera position, then the point it looks at, in metres. The rider faces -Z. */
const SHOTS = {
  side: [3.6, 1.25, 0.1, 0, 1.12, 0.1],
  back: [0.9, 1.75, 3.1, 0, 1.2, 0.1],
  front: [-1.5, 1.6, -2.7, 0, 1.2, 0],
  standing: [2.6, 1.9, 2.4, 0, 1.25, 0.05],
  head: [-0.85, 1.72, -1.05, 0, 1.58, 0.1],
  hands: [0.95, 1.5, -0.55, 0.15, 1.08, -0.1],
};
const [outDir = "screenshots/outfit", ...looks] = process.argv.slice(2);
if (looks.length === 0) {
  console.error("Usage: npm run outfit-studio -- <folder> <bike>:<body>:<jacket>:<helmet>:<gloves>[:<hair>[:<build>]] ...");
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, logLevel: "error" });
await vite.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
const errors = [];
page.on("pageerror", ({ message }) => errors.push(message));
await page.route("**/studio", (route) =>
  route.fulfill({
    contentType: "text/html",
    body: '<body style="margin:0"><canvas style="width:100vw;height:100vh;display:block"></canvas>',
  }),
);
await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/studio`);
await page.evaluate(async (shotPositions) => {
  const load = (path) => import(path);
  const THREE = await load("/@id/three");
  const { Stage } = await load("/src/render/stage.ts");
  const { Atmosphere } = await load("/src/render/atmosphere.ts");
  const { loadModels } = await load("/src/content/models.ts");
  const { OUTFITS } = await load("/src/content/catalog.ts");
  const { BikeView } = await load("/src/bike/bike-view.ts");

  const stage = new Stage(document.querySelector("canvas"));
  stage.setGraphics("realistic");
  const atmosphere = new Atmosphere(stage.scene, {}, (sky) => stage.reflectionsOf(sky));
  stage.onQuality((quality) => atmosphere.setQuality(quality));
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ color: 0x55524d, roughness: 0.8 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  stage.scene.add(ground);

  const models = await loadModels(() => {});
  const flatRoad = { route: { id: "puncak" }, at: () => ({ grade: 0, heading: 0 }), toWorld: () => ({ x: 0, y: 0, z: 0 }), bumpHeight: () => 0 };
  const parked = {
    s: 0, d: 0, heading: 0, lean: 0, speed: 0, steer: 0, frontHeight: 0, rearHeight: 0,
    wheelie: 0, standing: 0, isBraking: false, isFallen: false,
  };
  let bike;
  window.wear = (look) => {
    const [bikeId, body, jacket, helmet, gloves, hair, build] = look.split(":");
    OUTFITS.all.push({ id: look, name: look, body, jacket, helmet, gloves, hair, colors: {} });
    if (bike) stage.scene.remove(bike.root);
    bike = new BikeView(models, { name: "Rider", color: 0xc81e1a, bike: bikeId, outfit: look, build, plate: "B 1 BG" }, false);
    stage.scene.add(bike.root);
  };
  window.takeShot = (name) => {
    const [x, y, z, ...target] = shotPositions[name];
    stage.camera.fov = 34;
    stage.camera.position.set(x, y, z);
    stage.camera.updateProjectionMatrix();
    stage.camera.lookAt(...target);
    bike.update({ ...parked, standing: name === "standing" ? 1 : 0 }, flatRoad, 0.016, stage.camera.position);
    atmosphere.update(stage.camera.position, bike.root.position, 0);
    stage.render(0.016);
  };
}, SHOTS);

for (const look of looks) {
  await page.evaluate((look) => window.wear(look), look);
  for (const shot of Object.keys(SHOTS)) {
    await page.evaluate((shot) => new Promise((done) => requestAnimationFrame(() => done(window.takeShot(shot)))), shot);
    await page.screenshot({ path: `${outDir}/${look.replaceAll(":", "-")}-${shot}.png`, timeout: 60_000 });
  }
  console.log(look);
}

await browser.close();
await vite.close();
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
