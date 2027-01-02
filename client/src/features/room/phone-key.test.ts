import { beforeEach, expect, test, vi } from "vitest";
import { keepPhoneKey } from "./phone-key";

let stored: Map<string, string>;
let page: EventTarget;
const load = () => {
  page = new EventTarget();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  return keepPhoneKey();
};

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
});

test("a page that loads again keeps its key", () => {
  const key = load();
  expect(key).toMatch(/^[0-9a-f]{24}$/);
  page.dispatchEvent(new Event("pagehide"));
  expect(load()).toBe(key);
});

test("a copy of an open tab gets a key of its own", () => {
  const key = load();
  expect(load()).not.toBe(key);
  page.dispatchEvent(new Event("pagehide"));
  page.dispatchEvent(new Event("pageshow"));
  expect(stored.size).toBe(0);
});
