import { buildOf } from "./builds";
import { OUTFITS, type OutfitSpec } from "./catalog";
import type { RiderProfile } from "./rider-profile";
import { WARDROBE } from "./wardrobe";

export interface Choice {
  id: string;
  name: string;
}

export interface WornOutfit extends OutfitSpec {
  /** The typical one when it is missing. */
  build?: string;
  /** Gives the stripes of the helmet the colour of its shell. */
  hasPlainHelmet?: boolean;
}

export const BODIES: readonly (Choice & { id: OutfitSpec["body"] })[] = [
  { id: "male", name: "Cowok" },
  { id: "female", name: "Cewek" },
];

const HELMET_NAMES: Record<string, string> = {
  racing: "Full face", half: "Half face", classic: "Retro", adventure: "Adventure", damkar: "Pemadam", peci: "Peci", shark: "Hiu", proyek: "Proyek", gowes: "Sepeda", "gowes-audax": "Sepeda hitam",
};
export const HELMETS: readonly Choice[] = [...WARDROBE.helmet.keys()].map((id) => ({ id, name: HELMET_NAMES[id] ?? id }));

/** Headgear that a rider keeps on when they take their helmet off. */
export const HATS: ReadonlySet<string> = new Set(["peci"]);

const PLAIN = "plain";
export const HELMET_STYLES: readonly Choice[] = [{ id: "stripes", name: "Striping" }, { id: PLAIN, name: "Polos" }];

/** The first of each is the colour of the models. */
export const HELMET_COLORS: readonly Choice[] = [
  { id: "#f7f6f1", name: "Putih" },
  { id: "#23262a", name: "Hitam" },
  { id: "#8b9096", name: "Abu" },
  { id: "#dcc79c", name: "Krem" },
  { id: "#c8261f", name: "Merah" },
  { id: "#eeb01c", name: "Kuning" },
  { id: "#2458ad", name: "Biru" },
];
export const VISOR_COLORS: readonly Choice[] = [
  { id: "#596f90", name: "Gelap" },
  { id: "#1c1f24", name: "Hitam" },
  { id: "#2f8bf0", name: "Biru" },
  { id: "#e8a92c", name: "Emas" },
  { id: "#e2482f", name: "Merah" },
  { id: "#d3dade", name: "Perak" },
  { id: "#8f52dc", name: "Ungu" },
];

/** The skin of a rider who did not choose. */
export const BARE_SKIN = "#ac866e";
export const SKIN_COLORS: readonly Choice[] = [
  { id: "#d6b39b", name: "Terang" },
  { id: "#c29c7e", name: "Langsat" },
  { id: BARE_SKIN, name: "Sawo matang" },
  { id: "#8c6650", name: "Cokelat" },
  { id: "#654838", name: "Gelap" },
];

const LONG_HAIR = "kuncir";

type Look = Pick<RiderProfile, "outfit" | "body" | "helmet" | "build">
  & Partial<Pick<RiderProfile, "helmetStyle" | "helmetColor" | "visorColor" | "skinColor">>;

/** The outfit with the rider's own choices put on. Friends may send ids that this version does not know. */
export function dressedAs(look: Look): WornOutfit {
  const outfit = OUTFITS.get(look.outfit);
  const body = BODIES.find(({ id }) => id === look.body)?.id ?? outfit.body;
  const helmet = HELMETS.find(({ id }) => id === look.helmet)?.id ?? outfit.helmet;
  const { hair, ...clothes } = outfit;
  const colors = {
    ...outfit.colors,
    ...(look.helmetColor && { helmet: look.helmetColor }),
    ...(look.visorColor && { visor: look.visorColor }),
    ...(look.skinColor && { skin: look.skinColor }),
  };
  return {
    ...clothes, body, helmet, colors, build: buildOf(look.build).id, hasPlainHelmet: look.helmetStyle === PLAIN,
    ...(body === "female" && { hair: hair ?? LONG_HAIR }),
  };
}
