import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/** Draws the small pictures of the menu from the game's own models. Run it again when a bike, helmet, outfit or build changes. */
const folder = fileURLToPath(new URL("../src/features/menu/pictures/", import.meta.url));

mkdirSync(folder, { recursive: true });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, logLevel: "error" });
await vite.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", ({ message }) => errors.push(message));
await page.route("**/studio", (route) => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/studio`);

const pictures = await page.evaluate(async () => {
  const load = (path) => import(path);
  const THREE = await load("/@id/three");
  const { RoomEnvironment } = await load("/@id/three/addons/environments/RoomEnvironment.js");
  const { loadModels } = await load("/src/content/models.ts");
  const { BIKES, OUTFITS } = await load("/src/content/catalog.ts");
  const { BUILDS } = await load("/src/content/builds.ts");
  const { BODIES, HELMETS, dressedAs } = await load("/src/content/rider-look.ts");
  const { BikeView } = await load("/src/bike/bike-view.ts");
  const { RiderView } = await load("/src/rider/rider-view.ts");

  const PAINT = 0xd8342b;
  const [WIDTH, HEIGHT] = [240, 180];
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.9;
  const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.6);
  keyLight.position.set(-3, 4, -4);
  const rimLight = new THREE.DirectionalLight(0xffc21a, 1.6);
  rimLight.position.set(3, 3, 3);
  scene.add(keyLight, rimLight);
  const camera = new THREE.PerspectiveCamera();
  const drawn = {};
  const draw = (name, subject, { from, at, fov, width = WIDTH, height = HEIGHT }) => {
    renderer.setSize(width, height);
    Object.assign(camera, { fov, aspect: width / height, near: 0.1, far: 30 });
    camera.position.set(...from);
    camera.lookAt(...at);
    camera.updateProjectionMatrix();
    scene.add(subject);
    renderer.render(scene, camera);
    scene.remove(subject);
    drawn[name] = renderer.domElement.toDataURL("image/webp", 0.86);
  };

  const models = await loadModels(() => {});
  const flatRoad = { route: { id: "puncak" }, at: () => ({ grade: 0, heading: 0 }), toWorld: () => ({ x: 0, y: 0, z: 0 }), bumpHeight: () => 0 };
  const parked = {
    s: 0, d: 0, heading: 0, lean: 0, speed: 0, steer: 0, frontHeight: 0, rearHeight: 0,
    wheelie: 0, standing: 0, isBraking: false, isFallen: false,
  };
  const profile = { name: "", color: PAINT, bike: "", outfit: "touring", plate: "BETOT", body: "", helmet: "", build: "" };

  const paint = new THREE.MeshStandardMaterial({ color: PAINT, roughness: 0.34, metalness: 0.2 });
  const fabric = new THREE.MeshStandardMaterial({ color: PAINT, roughness: 0.88 });
  const personalize = (source) => {
    const copy = source.clone(true);
    copy.traverse((node) => {
      if (node.material?.name === "paint") node.material = paint;
      if (node.material?.name === "fabric") node.material = fabric;
    });
    return copy;
  };
  /** Someone who stands upright on the ground with the arms down. */
  const standing = (look) => {
    const rider = new RiderView(models, dressedAs({ ...profile, ...look }), personalize);
    const pose = {
      leftHand: new THREE.Vector3(-0.3, 1.1, 0.1), rightHand: new THREE.Vector3(0.3, 1.1, 0.1),
      leftFoot: new THREE.Vector3(-0.13, 0, 0.3), rightFoot: new THREE.Vector3(0.13, 0, 0.24),
      standing: 0, lean: 0, look: 0,
    };
    rider.update(pose);
    const { position, armLength } = rider.joints;
    for (const side of ["left", "right"]) {
      const shoulder = position[`upper_arm_${side}`];
      const outward = side === "left" ? -1 : 1;
      pose[`${side}Hand`].set(shoulder.x + outward * 0.13, shoulder.y - (armLength.upper + armLength.lower) * 0.9, shoulder.z - 0.1);
    }
    rider.update(pose);
    return { figure: rider.root, neck: position.head.y };
  };

  for (const { id, color = PAINT } of BIKES.all) {
    const bike = new BikeView(models, { ...profile, bike: id, color }, false);
    bike.update(parked, flatRoad, 0.016, new THREE.Vector3(1, 1, 1));
    bike.rider.root.visible = false;
    // The glow of a lamp is added to what is behind it, and turns into a black square on a clear background.
    bike.root.traverse((node) => { if (node.isSprite) node.visible = false; });
    draw(`bike-${id}`, bike.root, { from: [4.4, 1.35, -3.1], at: [0, 0.6, 0], fov: 17.5 });
  }
  for (const { id } of HELMETS) {
    const { figure, neck } = standing({ helmet: id });
    for (const part of figure.children) part.visible = part === figure.children[0];
    const top = new THREE.Box3().setFromObject(figure.children[0]).max.y;
    const extra = Math.max(top - neck - 0.17, 0);
    draw(`helmet-${id}`, figure, {
      from: [-1.5, neck + 0.12, -1.6], at: [0, neck - 0.02 + extra / 2, 0.05], fov: 11.5 * (1 + extra / 0.44),
    });
  }
  for (const { id } of OUTFITS.all) {
    const { figure, neck } = standing({ outfit: id, body: "male", helmet: "" });
    draw(`outfit-${id}`, figure, { from: [-1.7, neck + 0.1, -3], at: [0, neck - 0.36, 0.2], fov: 17 });
  }
  for (const { id } of BODIES) {
    const { figure, neck } = standing({ body: id, helmet: "classic" });
    draw(`body-${id}`, figure, { from: [-2.8, neck + 0.05, 0.1], at: [0, neck - 0.16, 0.2], fov: 15 });
  }
  for (const { id } of BUILDS) {
    const { figure } = standing({ build: id, body: "male" });
    draw(`build-${id}`, figure, { from: [-1, 1.1, -5.3], at: [0, 1.13, 0.2], fov: 13, width: 130, height: 150 });
  }
  return drawn;
});

for (const [name, address] of Object.entries(pictures)) {
  const bytes = Buffer.from(address.split(",")[1], "base64");
  writeFileSync(`${folder}${name}.webp`, bytes);
  console.log(name, bytes.length);
}
await browser.close();
await vite.close();
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
