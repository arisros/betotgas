const byId = (id: string) => document.getElementById(id)!;

/** Turns one element of fixed markup into a node. Set names and other typed text with textContent instead. */
export function build<T extends HTMLElement = HTMLElement>(markup: string): T {
  const template = document.createElement("template");
  template.innerHTML = markup.trim();
  return template.content.firstElementChild as T;
}

export const find = <T extends HTMLElement = HTMLElement>(parent: HTMLElement, selector: string) =>
  parent.querySelector<T>(selector)!;

function settingsSection(title: string): HTMLElement {
  const section = build(`<section class="settings-section"><h3></h3></section>`);
  find(section, "h3").textContent = title;
  return section;
}

/** Places a feature can add its own elements to. */
export const slots = {
  menu: byId("menu"),
  /** Small buttons at the top right of the menu and the lobby. */
  corner: byId("corner"),
  hud: byId("hud"),
  tools: byId("tools"),
  controls: byId("controls"),
  /** Sections of the settings screen. Build their rows with `setting-rows.ts`. */
  settings: { sound: settingsSection("Suara"), controls: settingsSection("Kendali"), view: settingsSection("Tampilan") },
  /** Shown in the lobby, above its buttons. */
  lobby: Object.assign(document.createElement("div"), { id: "lobby-extras" }),
  /** Shown inside the pause menu. */
  pause: Object.assign(document.createElement("div"), { id: "pause-extras" }),
  /** Shown with the results after the finish. */
  finish: Object.assign(document.createElement("div"), { id: "finish-extras" }),
  screens: byId("screens"),
};

export const MICROPHONE = `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>`;

export const icon = (paths: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;

const NOTICE_MS = 3500;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export function showNotice(text: string, isSticky = false): void {
  const notice = byId("notice");
  notice.textContent = text;
  clearTimeout(noticeTimer);
  if (!isSticky) noticeTimer = setTimeout(() => (notice.textContent = ""), NOTICE_MS);
}
