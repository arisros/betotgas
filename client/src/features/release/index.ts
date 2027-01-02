import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, slots } from "../../game/shell";
import { releaseLabel } from "./release-label";

const { VITE_RELEASE_NUMBER, VITE_RELEASE_COMMIT, VITE_RELEASE_MERGED_AT } = import.meta.env;

export default {
  mount() {
    const label = releaseLabel({ number: VITE_RELEASE_NUMBER, commit: VITE_RELEASE_COMMIT, mergedAt: VITE_RELEASE_MERGED_AT });
    const createLine = () => {
      const line = build(`<p class="release"></p>`);
      line.textContent = label;
      return line;
    };
    find(slots.menu, "h1").after(createLine());
    slots.pause.append(createLine());
  },
} satisfies Feature;
