import { build, find, icon } from "../../game/shell";

const MICROPHONE = `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>`;

export type TalkLook = "waiting" | "quiet" | "opening" | "live";

export interface TalkEvents {
  onPress(): void;
  onRelease(): void;
}

export interface TalkButton {
  readonly root: HTMLElement;
  show(look: TalkLook, label: string): void;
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
    show(look, label) {
      root.dataset.look = look;
      root.setAttribute("aria-pressed", String(look === "live"));
      root.setAttribute("aria-label", label);
      find(root, "span").textContent = label;
    },
  };
}
