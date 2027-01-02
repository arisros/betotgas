import { build, find, icon, slots } from "../../game/shell";

const BACK = icon(`<path d="M14.500 5.500L8 12l6.500 6.500" />`);

export interface Page {
  element: HTMLElement;
  open(): void;
}

interface PageOptions {
  id: string;
  title: string;
  /** The button that takes what is chosen. The back button keeps it too. */
  done: { text: string; press(): void };
  onOpen(): void;
}

export interface Pages {
  create(options: PageOptions): Page;
  goHome(): void;
  isHome(): boolean;
}

/** The home screen and one full screen for each choice. Only one shows at a time. */
export function createPages(onHome: () => void): Pages {
  let opener: Element | null = null;
  const show = (id: string) => {
    document.body.dataset.page = id;
    slots.menu.scrollTop = 0;
  };
  const goHome = () => {
    show("home");
    onHome();
    (opener as HTMLElement | null)?.focus({ preventScroll: true });
    opener = null;
  };
  window.addEventListener("keydown", ({ code }) => {
    const { screen, page } = document.body.dataset;
    if (code === "Escape" && screen === "menu" && page !== "home" && !document.querySelector("dialog[open]")) goHome();
  });
  show("home");

  return {
    goHome,
    isHome: () => document.body.dataset.page === "home",
    create({ id, title, done, onOpen }) {
      const element = build(`
        <section class="page" id="page-${id}" aria-labelledby="page-${id}-title">
          <header>
            <button type="button" class="back" aria-label="Kembali">${BACK}</button>
            <h2 id="page-${id}-title"></h2>
            <button type="button" class="confirm"></button>
          </header>
        </section>`);
      const back = find(element, ".back");
      const confirm = find(element, ".confirm");
      find(element, "h2").textContent = title;
      confirm.textContent = done.text;
      back.addEventListener("click", goHome);
      confirm.addEventListener("click", done.press);
      slots.menu.append(element);
      return {
        element,
        open() {
          opener = document.activeElement;
          show(id);
          onOpen();
          back.focus({ preventScroll: true });
          // The first group comes last, so a small phone opens at the top of the list.
          for (const chosen of [...element.querySelectorAll("input:checked")].reverse()) {
            chosen.parentElement?.scrollIntoView({ block: "nearest" });
          }
        },
      };
    },
  };
}
