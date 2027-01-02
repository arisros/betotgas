import { afterEach, expect, test, vi } from "vitest";
import { Controls } from "./controls";

afterEach(() => vi.unstubAllGlobals());

function manualControls() {
  const window = new EventTarget();
  vi.stubGlobal("window", window);
  const controls = new Controls();
  controls.isManual = true;
  const presses = () => {
    let count = 0;
    let before = 0;
    for (let frame = 0; frame < 30; frame++) {
      const lever = controls.read(1 / 60).gearLever!;
      if (lever !== 0 && before === 0) count++;
      before = lever;
    }
    return count;
  };
  return { window, controls, presses };
}

test("quick taps on a gear button still count after the finger has left the glass", () => {
  const { window, controls, presses } = manualControls();
  controls.gearPedal.press(-1);
  controls.gearPedal.press(-1);
  window.dispatchEvent(Object.assign(new Event("touchend"), { touches: [] }));
  expect(presses()).toBe(2);
});

test("leaving the page forgets the taps that wait", () => {
  const { window, controls, presses } = manualControls();
  controls.gearPedal.press(-1);
  window.dispatchEvent(new Event("blur"));
  expect(presses()).toBe(0);
});
