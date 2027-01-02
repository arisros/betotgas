import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { pickScenes } from "./pick-scenes.mjs";

const [outDir = "screenshots", ...onlyNames] = process.argv.slice(2);
const FRAME_MS = 100;
const SETTLE_FRAMES = 6;
/** The browser here has a mouse, and the scenes show a phone. */
const PHONE_SETTINGS = { "ride-buttons": "minimal" };
/** SHARD=2/3 takes the second of three equal parts of the scenes. */
const [part, parts] = (process.env.SHARD ?? "1/1").split("/").map(Number);
/** SINCE=origin/main takes only the scenes that the commits since then need. Names on the command line win. */
const since = onlyNames.length === 0 ? process.env.SINCE : undefined;
const all = JSON.parse(readFileSync(new URL("./scenes.json", import.meta.url), "utf8"));
let chosen = all.filter(({ name }) => onlyNames.length === 0 || onlyNames.includes(name));
if (since) {
  // Without rename detection a moved file counts at its old place too.
  const diff = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", since, "HEAD", "--"], { encoding: "utf8" });
  const picks = pickScenes(diff.split("\0").filter(Boolean), all);
  console.log(`Taking ${picks.length} of ${all.length} scenes:`);
  for (const { scene, why } of picks) console.log(`  ${scene.name}: ${why}`);
  chosen = picks.map(({ scene }) => scene);
} else {
  console.log(`Taking ${chosen.length} of ${all.length} scenes, without picking by changed files.`);
}
const scenes = chosen.filter((_, index) => index % parts === part - 1);

mkdirSync(outDir, { recursive: true });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, logLevel: "error" });
await vite.listen();
const address = `http://127.0.0.1:${vite.httpServer.address().port}/`;
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const errors = [];

for (const { name, s, speed, keys = [], taps = [], settings = {}, profile = {}, bike = "matic", route = "", feature = "", hold, steer, thumbSteer, frames = SETTLE_FRAMES, seed = 1, width = 844, height = 390 } of scenes) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
  // One frame can take many seconds without a graphics card.
  page.setDefaultTimeout(90_000);
  page.on("pageerror", ({ message }) => errors.push(`${name}: ${message}`));
  // A fixed clock and fixed random numbers make two runs of the same code look the same.
  await page.addInitScript((firstSeed) => {
    let clock = 0;
    let seed = firstSeed;
    performance.now = () => clock;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    window.advanceClock = (milliseconds) => (clock += milliseconds);
  }, seed);
  await page.addInitScript((choices) => localStorage.setItem("betotgas-settings", JSON.stringify(choices)), { ...PHONE_SETTINGS, ...settings });
  await page.addInitScript((look) => localStorage.setItem("betotgas-profile", JSON.stringify(look)), profile);
  await page.goto(`${address}?route=${route}&with=${feature}`);
  await page.waitForFunction(() => document.body.dataset.screen === "menu", null, { timeout: 90_000 });
  await page.fill("#rider-name", "Aris");
  await page.click("#tab-bike");
  await page.check(`#bikes input[value="${bike}"]`, { force: true });
  await page.click("#ride-alone");
  // Another bike than the one that loads first is downloaded before the ride.
  await page.waitForFunction(() => document.body.dataset.screen === "ride", null, { timeout: 60_000 });
  for (const key of keys) await page.keyboard.press(key);
  for (const selector of taps) await page.click(selector);
  for (const key of [hold, steer]) if (key) await page.keyboard.down(key);
  if (thumbSteer) {
    const pad = await page.locator("#steer-pad").boundingBox();
    const [x, y] = [pad.x + pad.width / 2, pad.y + pad.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + thumbSteer, y);
  }
  await page.evaluate(([s, speed]) => window.jumpTo(s, speed), [s, speed]);
  for (let frame = 0; frame < frames; frame++) {
    await page.evaluate((milliseconds) => new Promise((done) => {
      window.advanceClock(milliseconds);
      requestAnimationFrame(() => requestAnimationFrame(done));
    }), FRAME_MS);
  }
  await page.screenshot({ path: `${outDir}/${name}.png`, timeout: 60_000 });
  await page.close();
  console.log(name);
}

await browser.close();
await vite.close();
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
