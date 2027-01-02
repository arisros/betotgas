import type { Setting } from "./settings";
import { build, find } from "./shell";

export interface ChoiceRow<Value> {
  readonly root: HTMLElement;
  /** Marks the option in use, without choosing it. */
  show(value: Value): void;
}

/** A row of the settings screen with a button for each option. `choose` runs inside the tap. */
export function choiceRow<Value extends string>(
  label: string, options: readonly (readonly [Value, string])[], choose: (value: Value) => void,
): ChoiceRow<Value> {
  const root = build(`<div class="setting" role="group"><span class="setting-label"></span><div class="options"></div></div>`);
  root.setAttribute("aria-label", label);
  find(root, ".setting-label").textContent = label;
  const buttons = options.map(([value, text]) => {
    const button = build(`<button type="button"></button>`);
    button.textContent = text;
    button.addEventListener("click", () => choose(value));
    return [value, button] as const;
  });
  find(root, ".options").append(...buttons.map(([, button]) => button));
  return {
    root,
    show(shown) {
      for (const [value, button] of buttons) button.setAttribute("aria-pressed", String(value === shown));
    },
  };
}

/** Percentages as text, because a setting keeps one of a list. The first is the default. */
export const VOLUMES = ["100", "90", "80", "70", "60", "50", "40", "30", "20", "10", "0"] as const;
export type Volume = (typeof VOLUMES)[number];

/** A slider for a volume. `letGo` runs inside the touch that ends it, when a phone allows sound to start. */
export function volumeRow(label: string, setting: Setting<Volume>, letGo: () => void): HTMLElement {
  const root = build(`
    <label class="setting">
      <span class="setting-label"><span></span><output></output></span>
      <input type="range" min="0" max="100" step="10" />
    </label>`);
  const slider = find<HTMLInputElement>(root, "input");
  find(root, ".setting-label > span").textContent = label;
  slider.addEventListener("input", () => setting.set(slider.value as Volume));
  slider.addEventListener("change", letGo);
  setting.watch((value) => {
    slider.value = value;
    slider.style.setProperty("--filled", `${value}%`);
    find(root, "output").textContent = `${value}%`;
  });
  return root;
}

/** The usual row, for a setting that can always be changed. */
export function settingRow<Value extends string>(label: string, setting: Setting<Value>, options: readonly (readonly [Value, string])[]): HTMLElement {
  const row = choiceRow(label, options, (value) => setting.set(value));
  setting.watch((value) => row.show(value));
  return row.root;
}
