import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-700.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-800-italic.css";
import { loadModels } from "./content/models";
import { chosenRoute } from "./game/chosen-route";
import { mountFeatures } from "./game/feature";
import { Game } from "./game/game";
import { loadProfile } from "./game/profile";
import { preventZoom } from "./input/no-zoom";
import { clickWithEveryFinger } from "./input/second-finger";
import { Stage } from "./render/stage";
import { startingState } from "./sim/ride/bike";

async function start(): Promise<void> {
  const stage = new Stage(document.querySelector<HTMLCanvasElement>("#view")!);
  const profile = loadProfile();
  const models = await loadModels((share) => {
    const percent = String(Math.round(share * 100));
    document.querySelector("#loading-share")!.textContent = percent;
    document.querySelector<HTMLElement>("#loading")!.style.setProperty("--loaded", `${percent}%`);
  }, chosenRoute(), profile);
  await document.fonts.load("italic 800 40px 'Barlow Condensed'").catch(() => []);
  const game = new Game(stage, models, profile);
  preventZoom();
  clickWithEveryFinger();
  mountFeatures(game);
  if (import.meta.env.DEV) {
    Object.assign(window, {
      jumpTo: (s: number, speed = 12) => (game.ride = { ...startingState(s), speed }),
      readRide: () => game.ride,
    });
  }
  game.run();
}

start().catch((error: unknown) => {
  console.error(error);
  document.querySelector("#loading")!.textContent = "Gagal memuat game. Cek koneksi, lalu muat ulang halaman.";
});
