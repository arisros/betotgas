import { build, find, icon, MICROPHONE } from "../../game/shell";
import type { TalkLook } from "./talk-look";

export interface TalkButton {
  readonly root: HTMLElement;
  show(talkLook: TalkLook, text: string): void;
}

const SLASH = `<path class="slash" d="M4 4l16 16"/>`;

export function createTalkButton(id: string, onPress: () => void): TalkButton {
  const root = build(`<button type="button" class="intercom-talk">${icon(MICROPHONE + SLASH)}<span></span></button>`);
  root.id = id;
  // A focused button would take the space bar, which is the rear brake.
  root.addEventListener("pointerdown", (event) => event.preventDefault());
  // A click does not come while another finger holds the throttle.
  root.addEventListener("pointerup", onPress);
  root.addEventListener("keydown", (event) => {
    if ((event.key === " " || event.key === "Enter") && !event.repeat) onPress();
  });
  return {
    root,
    show({ look, label }, text) {
      root.dataset.look = look;
      root.setAttribute("aria-pressed", String(look === "live"));
      root.setAttribute("aria-label", label);
      find(root, "span").textContent = text;
    },
  };
}
