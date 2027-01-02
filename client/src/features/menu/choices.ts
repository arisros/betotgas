import type { Choice } from "../../content/rider-look";
import { build, find } from "../../game/shell";
import { pictureOf, type PictureKind } from "./pictures";
import { routeShape } from "./routes";

interface Question {
  id: string;
  title: string;
  choices: readonly Choice[];
  /** Shows the drawing of each choice, its id as a colour, the shape of the road, or only its name. */
  shows: PictureKind | "color" | "route" | "name";
  /** The id of the choice that is on now. */
  current(): string;
  /** A second line below the name. */
  detail?(id: string): string;
  choose(id: string): void;
}

export interface Choices {
  element: HTMLElement;
  /** Call when something else can have changed the choice. */
  refresh(): void;
}

function sampleOf(shows: Question["shows"], id: string): HTMLElement | null {
  if (shows === "color") {
    const swatch = build(`<i class="swatch"></i>`);
    swatch.style.backgroundColor = id;
    return swatch;
  }
  if (shows === "name") return null;
  if (shows === "route") return routeShape(id);
  const address = pictureOf(shows, id);
  if (!address) return null;
  const picture = build<HTMLImageElement>(`<img alt="" draggable="false" />`);
  picture.src = address;
  return picture;
}

/** Rows of small swatches above each other, in the height of one card. */
export function stack(rows: readonly Choices[]): Choices {
  const element = build(`<div class="stack"></div>`);
  element.append(...rows.map((row) => row.element));
  return { element, refresh: () => rows.forEach((row) => row.refresh()) };
}

/** Cards to pick one from: three beside each other, or dots of paint in a row. */
export function createChoices({ id: groupId, title, choices, shows, current, detail, choose }: Question): Choices {
  const element = build(`<div class="choices" role="radiogroup"></div>`);
  element.id = groupId;
  element.classList.toggle("is-grid", shows !== "color");
  element.setAttribute("aria-label", title);
  const radios = choices.map(({ id, name }) => {
    const card = build(`<label class="card"><input type="radio" /><span><b></b></span></label>`);
    const radio = find<HTMLInputElement>(card, "input");
    radio.name = groupId;
    radio.value = id;
    const face = find(card, "span");
    const sample = sampleOf(shows, id);
    if (sample) face.prepend(sample);
    find(face, "b").textContent = name;
    if (detail) {
      const line = build(`<small></small>`);
      line.textContent = detail(id);
      face.append(line);
    }
    radio.addEventListener("change", () => choose(id));
    element.append(card);
    return radio;
  });
  const refresh = () => {
    for (const radio of radios) radio.checked = radio.value === current();
  };
  refresh();
  return { element, refresh };
}
