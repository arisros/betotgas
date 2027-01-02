import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const args = process.argv.slice(2);
const isClean = args.includes("--clean");
const [outDir, route, ...places] = args.filter((arg) => arg !== "--clean");
if (places.length === 0) {
  console.error("Usage: npm run look -- <folder> <route> <metre> [<metre>...] [--clean]");
  process.exit(1);
}
const COUNTED_FRAMES = 4;

mkdirSync(outDir, { recursive: true });
const vite = await createServer({ server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }, logLevel: "error" });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu"] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
page.on("pageerror", ({ message }) => {
  console.error(message);
  process.exitCode = 1;
});
await page.addInitScript(() => {
  localStorage.setItem("betotgas-settings", JSON.stringify({ graphics: "realistic" }));
  window.drawn = { calls: 0, triangles: 0 };
  const count = (name, cornersOf) => {
    const draw = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...drawArgs) {
      if (drawArgs[0] === this.TRIANGLES) {
        window.drawn.calls++;
        window.drawn.triangles += cornersOf(drawArgs) / 3;
      }
      return draw.apply(this, drawArgs);
    };
  };
  count("drawElements", ([, corners]) => corners);
  count("drawArrays", ([, , corners]) => corners);
  count("drawElementsInstanced", ([, corners, , , copies]) => corners * copies);
  count("drawArraysInstanced", ([, , corners, copies]) => corners * copies);
});
const started = Date.now();
await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/?route=${route}`);
await page.waitForFunction(() => document.body.dataset.screen === "menu", null, { timeout: 45_000 });
console.log(`menu after ${Date.now() - started} ms`);
await page.click("#ride-alone");
await page.waitForFunction(() => document.body.dataset.screen !== "menu");
if (isClean) await page.addStyleTag({ content: "#hud, #controls { display: none !important; }" });

for (const place of places) {
  const { calls, triangles } = await page.evaluate(async ([s, frames]) => {
    const ride = async (count) => {
      for (let frame = 0; frame < count; frame++) {
        window.jumpTo(s, 11);
        await new Promise(requestAnimationFrame);
      }
    };
    await ride(20);
    window.drawn = { calls: 0, triangles: 0 };
    await ride(frames);
    return { calls: window.drawn.calls / frames, triangles: window.drawn.triangles / frames };
  }, [Number(place), COUNTED_FRAMES]);
  await page.screenshot({ path: `${outDir}/${route}-${place}.png` });
  console.log(`${place} m: ${Math.round(calls)} calls, ${Math.round(triangles / 1000)}k triangles`);
}
await browser.close();
await vite.close();
