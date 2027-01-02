import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, icon, slots } from "../../game/shell";

const SLIDERS = icon(`<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.8"/><circle cx="8" cy="17" r="2.8"/>`);

export default {
  mount() {
    const screen = build<HTMLDialogElement>(`
      <dialog id="settings" aria-labelledby="settings-title">
        <header>
          <h2 id="settings-title">Setelan</h2>
          <button type="button" id="settings-close" class="confirm">Beres</button>
          <div class="options" role="tablist" aria-label="Jenis setelan"></div>
        </header>
      </dialog>`);
    const { sound, controls, view } = slots.settings;
    const sections = [controls, sound, view];
    const tabs = sections.map((section, index) => {
      const tab = build<HTMLButtonElement>(`<button type="button" role="tab"></button>`);
      tab.textContent = find(section, "h3").textContent;
      tab.id = `settings-tab-${index}`;
      section.id = `settings-section-${index}`;
      section.setAttribute("role", "tabpanel");
      section.setAttribute("aria-labelledby", tab.id);
      tab.setAttribute("aria-controls", section.id);
      tab.addEventListener("click", () => open(index));
      tab.addEventListener("keydown", ({ key }) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[key];
        if (!step) return;
        const next = (index + step + sections.length) % sections.length;
        open(next);
        tabs[next]!.focus();
      });
      return tab;
    });
    const open = (shown: number) => sections.forEach((section, index) => {
      section.hidden = index !== shown;
      tabs[index]!.setAttribute("aria-selected", String(index === shown));
      tabs[index]!.tabIndex = index === shown ? 0 : -1;
    });
    find(screen, "[role=tablist]").append(...tabs);
    screen.append(...sections);
    open(0);
    // Escape closes the settings and must not also end the pause behind them.
    screen.addEventListener("keydown", (event) => event.stopPropagation());
    find(screen, "#settings-close").addEventListener("click", () => screen.close());

    const fromMenu = build(`<button type="button" id="settings-open" aria-label="Setelan">${SLIDERS}</button>`);
    const fromPause = build(`<button type="button" id="settings-open-paused">Setelan</button>`);
    for (const opener of [fromMenu, fromPause]) opener.addEventListener("click", () => screen.showModal());
    slots.pause.append(fromPause);
    slots.corner.append(fromMenu);
    slots.screens.append(screen);
  },
} satisfies Feature;
