import { chromium } from "playwright-core";
import { preview } from "vite";

/** Rides a whole route by itself in a desktop Chrome and prints what every frame cost. Build the client first. */
const options = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")));
const { route = "puncak", speed = "25", slow = "4", graphics = "auto", view = "chase" } = options;
const LONGEST_RIDE_MS = 30 * 60_000;

const server = await preview({ preview: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--use-angle=metal", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true });
const errors = [];
page.on("pageerror", ({ message }) => errors.push(message));
await page.addInitScript((choice) => {
  // The traffic comes from random numbers and the time of day. Both start over at the ride, so two builds meet the same one.
  let seed = 1;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let offset = 0;
  Date.now = () => Math.round(offset + performance.now());
  window.startOver = () => {
    seed = 1;
    offset = 1_800_000_000_000 - performance.now();
  };
  localStorage.setItem("betotgas-settings", JSON.stringify({ graphics: choice }));
}, graphics);
const session = await page.context().newCDPSession(page);
await session.send("Emulation.setCPUThrottlingRate", { rate: Number(slow) });

const opened = Date.now();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?route=${route}&with=frame-meter&ride-itself=${speed}`);
await page.waitForFunction(() => document.body.dataset.screen === "menu", null, { timeout: 180_000 });
const menuAfter = Date.now() - opened;
await page.fill("#rider-name", "Meter");
await browser.startTracing(page, { categories: ["devtools.timeline"] });
const pressed = Date.now();
await page.evaluate(() => window.startOver());
await page.click("#ride-alone");
await page.waitForFunction(() => document.body.dataset.screen === "ride", null, { timeout: 180_000 });
const rideAfter = Date.now() - pressed;
if (view === "cockpit") await page.keyboard.press("KeyC");
await page.waitForFunction(() => window.frameSummary, null, { timeout: LONGEST_RIDE_MS, polling: 1000 });
const summary = await page.evaluate(() => window.frameSummary);
const crashes = await page.textContent("#finish-crashes");
const { traceEvents } = JSON.parse(await browser.stopTracing());
const pauses = traceEvents.filter(({ name, dur }) => (name === "MinorGC" || name === "MajorGC") && dur !== undefined).map(({ dur }) => dur / 1000);
const renderer = await page.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
});
await browser.close();
await server.close();

const { worst, ...numbers } = summary;
console.log(JSON.stringify({
  route, speed: Number(speed), slow: Number(slow), graphics, view, renderer, menuAfter, rideAfter, crashes, ...numbers,
  gcPauses: pauses.length, longestGcPause: Math.max(0, ...pauses),
}, (_, value) => (typeof value === "number" ? Math.round(value * 10) / 10 : value)));
for (const { ms, s, programs, textures, geometries, hasNewQuality } of worst) {
  console.log(`  ${Math.round(ms)} ms at ${Math.round(s)} m: ${programs} shaders, ${textures} textures, ${geometries} shapes${hasNewQuality ? ", new quality" : ""}`);
}
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
