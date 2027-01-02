import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/** Draws the logo in both colours and every app icon. Run it again after a change to a shape or a colour here. */
const repository = new URL("../../../../", import.meta.url);
const inRepository = (path) => fileURLToPath(new URL(path, repository));
const { chromium } = createRequire(inRepository("client/package.json"))("playwright-core");

const ASPHALT = "#1c1416";
const CREAM = "#ffe9cf";
const CREAM_ON_TANK = "#fff4e6";
const TANK = "#e4361f";
const TANK_ON_DARK = "#ff4a2e";
const PNG_COLORS = 24;

// Letters are 100 high. White shows and black cuts through.
const B = {
  body: "M6 0H54C76 0 88 10 88 26C88 37 87 45 84 48C90 52 95 61 95 74C95 91 81 100 58 100H-36C-42 100 -42 94 -38 91C-14 76 0 48 0 6Q0 0 6 0Z",
  sun: "M28 43A19.500 19.500 0 0 1 67 43Z",
  wave: "M17 85C31 80 31 54 54 52C68 51 78 59 77 72C72 64 62 62 59 68C56 75 64 79 84 77V85Z",
  lanes: "M9 10H14.500L13.500 30H7Z M5.500 41H12.500L7.500 62H-1.500Z M-7 74H3L-10 92H-25Z",
};
const G_RING_RADIUS = 38;
const G_MOUNTAIN = "M28 74L47 34L57 50L63 42L70 50H100A50 50 0 0 1 90 80H40Z";
const G_SLOPE = "M49 46L55.500 61";
const B_LEFT = 40;
const G_LEFT = 126;
const MARK_WIDTH = 226;

/** `opening` is how far up, in degrees, the end of the G stops. Small icons open wider and leave out the fine lines. */
const FULL = { opening: 25, hasFineLines: true };
const SMALL = { opening: 36, hasFineLines: false };

function mark([bColor, gColor], { opening, hasFineLines }) {
  const angle = (-opening * Math.PI) / 180;
  const end = [Math.cos(angle), Math.sin(angle)].map((side) => (50 + G_RING_RADIUS * side).toFixed(2)).join(" ");
  const area = `maskUnits="userSpaceOnUse" x="-10" y="-10" width="260" height="120"`;
  const paint = (color, mask) => `<rect x="-10" y="-10" width="260" height="120" fill="${color}" mask="url(#${mask})"/>`;
  const cuts = [B.sun, B.wave, ...(hasFineLines ? [B.lanes] : [])].map((path) => `<path d="${path}"/>`).join("");
  const slope = hasFineLines ? `<path d="${G_SLOPE}" stroke="#000" stroke-width="2.600" stroke-linecap="round"/>` : "";
  return `<mask id="b" ${area}><g transform="translate(${B_LEFT} 0)"><path d="${B.body}" fill="#fff"/>${cuts}</g><circle cx="${G_LEFT + 50}" cy="50" r="55.5"/></mask>`
    + `<mask id="g" ${area}><g transform="translate(${G_LEFT} 0)"><path d="M${end}A${G_RING_RADIUS} ${G_RING_RADIUS} 0 1 0 88 50" fill="none" stroke="#fff" stroke-width="24"/><path fill="#fff" d="${G_MOUNTAIN}"/>${slope}</g></mask>`
    + paint(bColor, "b") + paint(gColor, "g");
}

const currentLogo = readFileSync(inRepository("client/public/logo.svg"), "utf8");
// The name is kept as outlines of Kanit 800 italic, so nobody needs the font.
const nameOutline = currentLogo.match(/<path fill="#[0-9a-f]{6}" d="([^"]+)"\/><\/svg>/)[1];
const viewBox = currentLogo.match(/viewBox="([^"]+)"/)[1];

const logo = (dark, bright) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${mark([dark, bright], FULL)}<path fill="${dark}" d="${nameOutline}"/></svg>\n`;

/** `share` is the part of the width that the mark fills. */
function tile(detail, share, radius) {
  const scale = (200 * share) / MARK_WIDTH;
  const place = `translate(${(100 * (1 - share)).toFixed(2)} ${(100 - 50 * scale).toFixed(2)}) scale(${scale.toFixed(4)})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" rx="${radius}" fill="${TANK}"/><g transform="${place}">${mark([CREAM_ON_TANK, CREAM_ON_TANK], detail)}</g></svg>\n`;
}

writeFileSync(inRepository("client/public/logo.svg"), logo(CREAM, TANK_ON_DARK));
writeFileSync(inRepository("docs/images/logo-on-light.svg"), logo(ASPHALT, TANK));
writeFileSync(inRepository("client/public/icons/app.svg"), tile(FULL, 0.88, 44));
writeFileSync(inRepository("client/public/icons/favicon.svg"), tile(SMALL, 0.94, 36));

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
for (const [name, size, svg] of [
  ["app-192", 192, tile(FULL, 0.88, 44)],
  ["app-512", 512, tile(FULL, 0.88, 44)],
  ["app-maskable-512", 512, tile(FULL, 0.66, 0)],
  ["apple-touch-icon", 180, tile(FULL, 0.86, 0)],
]) {
  const path = inRepository(`client/public/icons/${name}.png`);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px}</style>${svg}`);
  await page.screenshot({ path, omitBackground: true });
  execFileSync("magick", [path, "-colors", String(PNG_COLORS), "-strip", "-define", "png:compression-level=9", `PNG8:${path}`]);
}

const sheetPath = process.argv[2];
if (sheetPath) {
  const show = (path, width) => `<img width="${width}" src="data:image/svg+xml;base64,${readFileSync(inRepository(path)).toString("base64")}">`;
  await page.setViewportSize({ width: 900, height: 620 });
  await page.setContent(`<body style="margin:0;background:${ASPHALT}"><div style="padding:24px">${show("client/public/logo.svg", 560)} ${show("client/public/logo.svg", 150)}</div>
    <div style="padding:24px;background:#fff">${show("docs/images/logo-on-light.svg", 320)}</div>
    <div style="padding:24px">${[180, 64, 32].map((width) => show("client/public/icons/app.svg", width)).join(" ")} ${[64, 32, 16].map((width) => show("client/public/icons/favicon.svg", width)).join(" ")}</div></body>`);
  await page.screenshot({ path: sheetPath });
}
await browser.close();
