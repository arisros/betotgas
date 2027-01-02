import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/** Camera position, then the point it looks at, in metres. The bike faces -Z. */
const SHOTS = {
  front: [-1.5, 1, -1.9, 0, 0.62, -0.1],
  rear: [1.5, 1.15, 2, 0, 0.65, 0.2],
  left: [-2.6, 0.75, 0, 0, 0.6, 0],
  right: [2.6, 0.75, 0, 0, 0.6, 0],
  nose: [-0.45, 0.95, -1.65, 0, 0.8, -0.6],
  engine: [-1.05, 0.55, 0.95, 0, 0.42, 0.5],
  bars: [0.35, 1.5, 0.35, 0, 1.05, -0.4],
  seat: [0.75, 1.35, 0.75, 0, 0.75, -0.3],
  chase: [0, 1.6, 3.4, 0, 0.8, 0],
  plate: [0.3, 0.95, 1.9, 0, 0.62, 0.9],
  oncoming: [0, 1.3, -3.6, 0, 0.8, 0],
  "right-hand": [0.75, 1.45, -0.75, 0.3, 1.06, -0.24],
  "left-hand": [-0.75, 1.45, -0.75, -0.3, 1.06, -0.24],
  "right-foot": [1, 0.6, -0.45, 0.17, 0.4, 0.05],
  "left-foot": [-1, 0.6, -0.45, -0.17, 0.4, 0.05],
};
const CONTROLS = {
  touching: { frontBrake: 0.05, rearBrake: 0.05, clutch: 0.05 },
  braking: { frontBrake: 1, rearBrake: 1 },
  clutch: { clutch: 1 },
  throttle: { engineLoad: 1 },
  "gear-up": { gearPedal: 1 },
  "gear-down": { gearPedal: -1 },
};
const EXTRAS = ["rider", "bend-left", "bend-right", "standing", ...Object.keys(CONTROLS)];
const [bikeId = "matic", outDir = "screenshots/bike", ...requested] = process.argv.slice(2);
const shots = requested.length > 0 ? requested : ["front", "rear", "right", "seat"];

mkdirSync(outDir, { recursive: true });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, logLevel: "error" });
await vite.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
const errors = [];
page.on("pageerror", ({ message }) => errors.push(message));
await page.route("**/studio", (route) =>
  route.fulfill({
    contentType: "text/html",
    body: '<body style="margin:0"><canvas style="width:100vw;height:100vh;display:block"></canvas>',
  }),
);
await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/studio`);
await page.evaluate(async ([bikeId, shotPositions, heldControls]) => {
  const load = (path) => import(path);
  const THREE = await load("/@id/three");
  const { Stage } = await load("/src/render/stage.ts");
  const { Atmosphere } = await load("/src/render/atmosphere.ts");
  const { loadModels } = await load("/src/content/models.ts");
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

  const profile = { name: "Aris", color: 0xc81e1a, bike: bikeId, route: "bukit-kopi", outfit: "touring", plate: "D 4321 BG" };
  const bike = new BikeView(await loadModels(() => {}), profile, false);
  stage.scene.add(bike.root);
  const parked = {
    s: 0, d: 0, heading: 0, lean: 0, speed: 0, steer: 0.3, frontHeight: 0, rearHeight: 0,
    wheelie: 0, standing: 0, isBraking: false, isFallen: false,
  };

  window.takeShot = (name, extras) => {
    const bend = extras.includes("bend-right") ? 1 : extras.includes("bend-left") ? -1 : 0;
    const road = { route: { id: "puncak" }, at: (s) => ({ grade: 0, heading: (bend * s) / 48 }), toWorld: () => ({ x: 0, y: 0, z: 0 }), bumpHeight: () => 0 };
    const pose = { ...parked, standing: extras.includes("standing") ? 1 : 0, ...(bend && { lean: bend * 0.65, steer: bend * 0.9, speed: 16 }) };
    pose.controls = Object.assign(
      { engineLoad: 0, clutch: 0, gearPedal: 0, frontBrake: 0, rearBrake: 0 }, ...extras.map((extra) => heldControls[extra]),
    );
    const [x, y, z, ...target] = shotPositions[name];
    stage.camera.fov = 38;
    stage.camera.position.set(x, y, z);
    stage.camera.updateProjectionMatrix();
    stage.camera.lookAt(...target);
    bike.update(pose, road, 1, stage.camera.position);
    bike.rider.root.visible = extras.includes("rider");
    atmosphere.update(stage.camera.position, bike.root.position, 0);
    stage.render(0.016);
  };
}, [bikeId, SHOTS, CONTROLS]);

for (const request of shots) {
  const [name, ...extras] = request.split("+");
  const unknown = [...(SHOTS[name] ? [] : [name]), ...extras.filter((extra) => !EXTRAS.includes(extra))];
  if (unknown.length > 0) {
    throw new Error(`Unknown: ${unknown.join(", ")}. Choose from ${Object.keys(SHOTS).join(", ")}, each with +${EXTRAS.join(", +")}`);
  }
  await page.evaluate(
    ([name, extras]) => new Promise((done) => requestAnimationFrame(() => done(window.takeShot(name, extras)))),
    [name, extras],
  );
  await page.screenshot({ path: `${outDir}/${request}.png`, timeout: 60_000 });
  console.log(request);
}

await browser.close();
await vite.close();
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
