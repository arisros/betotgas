import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Takes every screen of the menu in the sizes that matter, and puts them on one sheet.
 * node .claude/skills/ui-design/scripts/menu-screens.mjs <game address> [folder] [sizes] [screens]
 */
const SIZES = { landscape: [844, 390], upright: [390, 844], "small-landscape": [640, 300], "small-upright": [360, 600], desktop: [1280, 720] };
const SHEET_PICTURE_HEIGHT = 300;
const [address, folder = "menu-screens", sizes = "", screens = ""] = process.argv.slice(2);
if (!address) {
  console.error("Start `npm run dev` in client and a room server, then pass the address of the game.");
  process.exit(1);
}
const isWanted = (list, name) => list === "" || list.split(",").includes(name);
const { chromium } = createRequire(fileURLToPath(new URL("../../../../client/package.json", import.meta.url)))("playwright-core");
const outputFolder = resolve(folder);
mkdirSync(outputFolder, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const problems = [];
const taken = [];

async function takeScreens(size, [width, height]) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  const open = async (hash = "", isLoaded = true) => {
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.on("pageerror", ({ message }) => problems.push(`${size}: ${message}`));
    await page.addInitScript(() => localStorage.setItem("betotgas-settings", JSON.stringify({ "ride-buttons": "minimal" })));
    if (!isLoaded) await page.route(/\.glb/, () => {});
    await page.goto(`${address}${hash}`, { waitUntil: "commit" });
    await page.waitForFunction((screen) => document.body?.dataset.screen === screen, isLoaded ? "menu" : "loading", { timeout: 60_000 });
    return page;
  };
  const take = async (page, name) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(outputFolder, `${size}-${name}.png`) });
    taken.push(`${size}-${name}`);
  };
  const groups = {
    loading: async () => {
      const page = await open("", false);
      for (const photo of ["bend", "cockpit", "convoy"]) {
        await page.evaluate((name) => {
          document.body.dataset.photo = name;
          return Object.assign(new Image(), { src: `/loading/${name}.avif` }).decode();
        }, photo);
        await take(page, `loading-${photo}`);
      }
      await page.close();
    },
    home: async (page) => take(page, "home"),
    invited: async () => {
      const page = await open("#ABC234");
      await take(page, "invited");
      await page.close();
    },
    route: async (page) => {
      await page.click("#open-route");
      await take(page, "route");
      await page.click("#page-route .back");
    },
    bike: async (page) => {
      await page.click("#open-bike");
      await take(page, "bike");
      await page.click("#page-bike .confirm");
    },
    rider: async (page) => {
      await page.click("#open-rider");
      await take(page, "rider");
      await page.click("#page-rider .confirm");
    },
    settings: async (page) => {
      await page.click("#settings-open");
      await take(page, "settings");
      await page.click("#settings-close");
    },
    lobby: async (page) => {
      await page.click("#ride-room");
      await take(page, "name");
      await page.fill("#rider-name", "Rider");
      await page.click("#name-sheet .confirm");
      await page.waitForFunction(() => document.body.dataset.screen === "lobby");
      await take(page, "lobby");
      await page.click("#enter-code");
      await take(page, "code");
      await page.click("#code-sheet .cancel");
      await page.click("#lobby-leave");
    },
    pause: async (page) => {
      await page.click("#ride-alone");
      await page.waitForFunction(() => document.body.dataset.screen === "ride");
      await take(page, "ride");
      await page.keyboard.press("Escape");
      await take(page, "pause");
    },
  };
  const page = await open();
  for (const [name, run] of Object.entries(groups)) {
    if (!isWanted(screens, name)) continue;
    try {
      await run(page);
    } catch (error) {
      problems.push(`${size} ${name}: ${error.message.split("\n")[0]}`);
    }
  }
  await context.close();
}

for (const [size, viewport] of Object.entries(SIZES)) if (isWanted(sizes, size)) await takeScreens(size, viewport);

const sheet = await browser.newPage({ viewport: { width: 1800, height: 900 } });
const pictures = taken.map((name) => `<figure><img height="${SHEET_PICTURE_HEIGHT}" src="data:image/png;base64,${readFileSync(join(outputFolder, `${name}.png`)).toString("base64")}"><figcaption>${name}</figcaption></figure>`);
await sheet.setContent(`<style>body{margin:8px;display:flex;flex-wrap:wrap;gap:8px;background:#888;font:14px sans-serif}figure{margin:0}img{display:block}</style>${pictures.join("")}`);
await sheet.screenshot({ path: join(outputFolder, "sheet.png"), fullPage: true });
await browser.close();

console.log(`${taken.length} screens in ${outputFolder}, all of them on sheet.png`);
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
