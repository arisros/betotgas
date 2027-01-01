import { build, find, icon, MICROPHONE } from "../../game/shell";
import type { TalkLook } from "./talk-look";

export interface TalkEvents {
  onPress(): void;
  onRelease(): void;
}

export interface TalkButton {
  readonly root: HTMLElement;
  show(talkLook: TalkLook, text: string): void;
}

/** A finger may slide off the button while it holds, and letting go anywhere counts. */
export function createTalkButton(id: string, { onPress, onRelease }: TalkEvents): TalkButton {
  const root = build(`<button type="button" class="intercom-talk">${icon(MICROPHONE)}<span></span></button>`);
  root.id = id;
  let pointer: number | null = null;
  root.addEventListener("pointerdown", (event) => {
    if (pointer !== null) return;
    event.preventDefault();
    root.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    onPress();
  });
  root.addEventListener("lostpointercapture", (event) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    onRelease();
  });
  root.addEventListener("keydown", (event) => {
    if ((event.key === " " || event.key === "Enter") && !event.repeat) onPress();
  });
  root.addEventListener("keyup", (event) => {
    if (event.key === " " || event.key === "Enter") onRelease();
  });
  return {
    root,
    show({ look, label, isReady }, text) {
      root.dataset.look = look;
      root.classList.toggle("is-ready", isReady);
      root.setAttribute("aria-pressed", String(look === "live"));
      root.setAttribute("aria-label", isReady ? `Mikrofon siap. ${label}` : label);
      find(root, "span").textContent = text;
    },
  };
}
