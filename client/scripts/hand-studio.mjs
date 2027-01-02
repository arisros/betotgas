import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const VIEWS = ["left", "right", "outside", "cockpit"];
const HANDS_ON_GRIPS = { engineLoad: 0, clutch: 0, gearPedal: 0, frontBrake: 0, rearBrake: 0 };
const POSES = {
  rest: {},
  reach: { isBraking: true, controls: { ...HANDS_ON_GRIPS, clutch: 0.05, frontBrake: 0.05, rearBrake: 0.05 } },
  brake: { isBraking: true, controls: { ...HANDS_ON_GRIPS, clutch: 1, frontBrake: 1, rearBrake: 1 } },
  throttle: { controls: { ...HANDS_ON_GRIPS, engineLoad: 1 } },
  standing: { standing: 1 },
  steer: { steer: 1, speed: 3 },
};
const [outDir = "screenshots/hands", poseList = "", ...looks] = process.argv.slice(2);
const poses = poseList === "all" ? Object.keys(POSES) : poseList.split(",");
if (looks.length === 0 || poses.some((pose) => !POSES[pose])) {
  console.error("Usage: npm run hand-studio -- <folder> <pose>[,<pose>] <bike>:<body>:<jacket>:<helmet>:<gloves>[:<hair>[:<build>]] ...");
  console.error(`Poses: all, ${Object.keys(POSES).join(", ")}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, logLevel: "error" });
await vite.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
const errors = [];
page.on("pageerror", ({ message }) => errors.push(message));
await page.route("**/studio", (route) =>
  route.fulfill({
    contentType: "text/html",
    body: '<body style="margin:0"><canvas style="width:100vw;height:100vh;display:block"></canvas>',
  }),
);
await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/studio`);
await page.evaluate(async () => {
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
  // At a standstill the rider lets go of the grip to wave.
  const riding = {
    s: 0, d: 0, heading: 0, lean: 0, speed: 8, steer: 0, frontHeight: 0, rearHeight: 0,
    wheelie: 0, standing: 0, isBraking: false, isFallen: false,
  };
  const STEPS_TO_SETTLE = 60;
  let bike;
  window.wear = (look) => {
    const [bikeId, body, jacket, helmet, gloves, hair, build] = look.split(":");
    OUTFITS.all.push({ id: look, name: look, body, jacket, helmet, gloves, hair, colors: {} });
    if (bike) stage.scene.remove(bike.root);
    bike = new BikeView(models, { name: "Rider", color: 0xc81e1a, bike: bikeId, outfit: look, build, plate: "B 1 BG" }, false);
    stage.scene.add(bike.root);
  };
  window.takeShot = (view, pose) => {
    const { camera } = stage;
    camera.position.set(0, 1.5, 1);
    bike.showFromCockpit(view !== "outside");
    for (let step = 0; step < STEPS_TO_SETTLE; step++) bike.update({ ...riding, ...pose }, flatRoad, 0.016, camera.position);
    bike.root.updateMatrixWorld(true);
    const wristOf = (side) => bike.rider.root.localToWorld(bike.rider.joints.position[`hand_${side}`].clone());
    bike.eyePosition(camera.position);
    if (view === "cockpit") {
      camera.fov = 74;
      camera.rotation.set(-0.27, 0, 0, "YXZ");
    } else if (view === "outside") {
      const wrist = wristOf("left");
      camera.fov = 26;
      camera.position.copy(wrist).add(new THREE.Vector3(-0.55, 0.12, 0.1));
      camera.lookAt(wrist);
    } else {
      camera.fov = 19;
      camera.lookAt(wristOf(view));
    }
    camera.updateProjectionMatrix();
    atmosphere.update(camera.position, bike.root.position, 0);
    stage.render(0.016);
  };
});

for (const look of looks) {
  await page.evaluate((look) => window.wear(look), look);
  for (const pose of poses) {
    for (const view of VIEWS) {
      await page.evaluate(
        ([view, pose]) => new Promise((done) => requestAnimationFrame(() => done(window.takeShot(view, pose)))),
        [view, POSES[pose]],
      );
      await page.screenshot({ path: `${outDir}/${look.replaceAll(":", "-")}-${pose}-${view}.png`, timeout: 60_000 });
    }
  }
  console.log(look);
}

await browser.close();
await vite.close();
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
