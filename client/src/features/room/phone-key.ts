const STORAGE_KEY = "betotgas-room-phone";
const KEY_BYTES = 12;

const createKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(KEY_BYTES)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** It is stored only while the page is away, because a copied tab copies the storage too and must be a rider of its own. */
function take(): string | null {
  try {
    const key = sessionStorage.getItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    return key;
  } catch {
    return null;
  }
}

/** Tells the server that a new connection is this phone again, also after the page loaded again. */
export function keepPhoneKey(): string {
  const key = take() ?? createKey();
  addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(STORAGE_KEY, key);
    } catch {
      // Without storage a loaded page is a new rider, as before.
    }
  });
  addEventListener("pageshow", take);
  return key;
}
