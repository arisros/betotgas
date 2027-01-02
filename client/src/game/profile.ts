import { BIKES, OUTFITS } from "../content/catalog";
import type { RiderProfile } from "../content/rider-profile";

export const BIKE_COLORS = ["#d8342b", "#f2a413", "#2f7d4f", "#2a62b8", "#e9e4d6", "#33363b", "#4a2f20", "#9aa0a6"];
const STORAGE_KEY = "betotgas-profile";
const ID = /^[a-z0-9-]{1,24}$/;

const HEX_COLOR = /^#[0-9a-f]{6}$/;

const matchOrEmpty = (pattern: RegExp) => (value: unknown) => (pattern.test(String(value ?? "")) ? String(value) : "");
const idOrEmpty = matchOrEmpty(ID);
const colorOrEmpty = matchOrEmpty(HEX_COLOR);

export function profileFrom(saved: Partial<Record<keyof RiderProfile, unknown>>): RiderProfile {
  return {
    name: String(saved.name ?? ""),
    color: BIKE_COLORS.find((color) => color === saved.color) ?? BIKE_COLORS[0]!,
    bike: BIKES.get(String(saved.bike)).id,
    outfit: OUTFITS.get(String(saved.outfit)).id,
    plate: String(saved.plate ?? ""),
    body: idOrEmpty(saved.body),
    helmet: idOrEmpty(saved.helmet),
    build: idOrEmpty(saved.build),
    helmetStyle: idOrEmpty(saved.helmetStyle),
    helmetColor: colorOrEmpty(saved.helmetColor),
    visorColor: colorOrEmpty(saved.visorColor),
    skinColor: colorOrEmpty(saved.skinColor),
  };
}

export function loadProfile(): RiderProfile {
  try {
    return profileFrom(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));
  } catch {
    return profileFrom({});
  }
}

export function saveProfile(profile: RiderProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Private browsing can refuse storage, and the game works without it.
  }
}
