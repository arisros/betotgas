import { build, find, icon } from "../../game/shell";
import type { Choices } from "./choices";

interface Tab {
  id: string;
  name: string;
  iconPaths: string;
  rows: readonly Choices[];
}

/** One group of cards at a time, so everything fits on a phone held sideways. */
export function createTabs(tabs: readonly Tab[]): Choices {
  const element = build(`<div id="garage"><div role="tablist" aria-label="Pilihan rider"></div></div>`);
  const list = find(element, "[role=tablist]");
  const pages = tabs.map(({ id, name, iconPaths, rows }) => {
    const button = build<HTMLButtonElement>(`<button type="button" role="tab">${icon(iconPaths)}<span></span></button>`);
    find(button, "span").textContent = name;
    button.id = `tab-${id}`;
    const panel = build(`<div role="tabpanel" class="cards"></div>`);
    panel.id = `cards-${id}`;
    panel.setAttribute("aria-labelledby", button.id);
    button.setAttribute("aria-controls", panel.id);
    panel.append(...rows.map((row) => row.element));
    list.append(button);
    element.append(panel);
    return { button, panel, rows };
  });

  const open = (index: number) => pages.forEach(({ button, panel, rows }, at) => {
    const isOpen = at === index;
    button.setAttribute("aria-selected", String(isOpen));
    button.tabIndex = isOpen ? 0 : -1;
    panel.hidden = !isOpen;
    if (!isOpen) return;
    for (const row of rows) row.refresh();
    panel.querySelector("input:checked")?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  pages.forEach(({ button }, index) => {
    button.addEventListener("click", () => open(index));
    button.addEventListener("keydown", ({ key }) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[key];
      if (!step) return;
      const next = (index + step + pages.length) % pages.length;
      open(next);
      pages[next]!.button.focus();
    });
  });
  open(0);
  return { element, refresh: () => tabs.forEach(({ rows }) => rows.forEach((row) => row.refresh())) };
}
