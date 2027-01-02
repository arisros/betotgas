import "./hazard-sign.css";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, find, slots } from "../../game/shell";
import type { Hazard, HazardKind, Hazards } from "./hazards";

/** Off until a rider asks for it, because being surprised is part of the ride. */
const warnings = defineSetting("traffic-warnings", ["off", "on"]);

/** A warning stays this long after its cause is gone, or it would flicker at the edge of its reach. */
const LINGER_SECONDS = 0.6;
const METRES_STEP = 5;

/** Drawn in a box of 60 by 60, inside a road sign. */
const PICTURES: Record<HazardKind, string> = {
  bus: "M20 41V23q0-3 3-3h14q3 0 3 3v18zM20 32h20M24 41v4M36 41v4M25 37h1M34 37h1",
  car: "M18 39V30l3-9q1-2 3-2h12q2 0 3 2l3 9v9zM18 30h24M22 39v4M38 39v4M23 35h1M36 35h1",
  putu: "M18 27h20v11H18zM38 30l6-3M24 43a2 2 0 1 0 .1 0M33 43a2 2 0 1 0 .1 0M24 22q-3-3 0-6M31 22q-3-3 0-6",
  convoy: "M23 44V34q0-5 5-5h11M33 22l7 7-7 7M22 17l-6 5 6 5",
  oncoming: "M30 16v17M30 42v1",
  slow: "M30 16v17M30 42v1",
};

function createSign() {
  const root = build(`
    <div class="hazard" hidden>
      <svg viewBox="0 0 60 60" aria-hidden="true"><rect x="11" y="11" width="38" height="38" rx="5" transform="rotate(45 30 30)"/><path/></svg>
      <p><b></b><span><i></i> <output></output></span></p>
    </div>`);
  const [title, advice, distance] = [find(root, "b"), find(root, "i"), find(root, "output")];
  const picture = root.querySelector("path")!;
  let secondsLeft = 0;
  return {
    root,
    show(hazard: Hazard | null, seconds: number): void {
      secondsLeft = hazard ? LINGER_SECONDS : secondsLeft - seconds;
      root.hidden = secondsLeft <= 0;
      if (!hazard) return;
      if (title.textContent !== hazard.title) {
        title.textContent = hazard.title;
        picture.setAttribute("d", PICTURES[hazard.kind]);
      }
      if (advice.textContent !== hazard.advice) advice.textContent = hazard.advice;
      const metres = `${Math.ceil(hazard.metres / METRES_STEP) * METRES_STEP} m`;
      if (distance.textContent !== metres) distance.textContent = metres;
      root.classList.toggle("is-close", hazard.isClose);
    },
    hide(): void {
      secondsLeft = 0;
      root.hidden = true;
    },
  };
}

/** First in its section, because the last row is below the edge of a phone on its side. */
export function offerWarnings(): void {
  find(slots.settings.view, "h3").after(settingRow("Peringatan lalu lintas", warnings, [["on", "Nyala"], ["off", "Mati"]]));
}

/** Road signs that warn of what comes up ahead and from behind. */
export class HazardSigns {
  private readonly ahead = createSign();
  private readonly behind = createSign();

  constructor() {
    const signs = build(`<div id="hazards"></div>`);
    this.behind.root.classList.add("is-behind");
    signs.append(this.ahead.root, this.behind.root);
    slots.hud.append(signs);
  }

  get isOn(): boolean {
    return warnings.value === "on";
  }

  show({ ahead, behind }: Hazards, seconds: number): void {
    this.ahead.show(ahead, seconds);
    this.behind.show(behind, seconds);
  }

  hide(): void {
    this.ahead.hide();
    this.behind.hide();
  }
}
