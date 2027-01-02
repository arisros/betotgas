import { buildOf, BUILDS } from "../../content/builds";
import { BIKES, OUTFITS, ROUTES } from "../../content/catalog";
import { BARE_SKIN, BODIES, dressedAs, HELMET_COLORS, HELMET_STYLES, HELMETS, SKIN_COLORS, VISOR_COLORS } from "../../content/rider-look";
import type { RiderProfile } from "../../content/rider-profile";
import type { Game } from "../../game/game";
import { BIKE_COLORS } from "../../game/profile";
import { createChoices, stack } from "./choices";
import { createRouteNote } from "./routes";
import { createTabs } from "./tabs";

const COLOR_NAMES = ["Merah", "Kuning", "Hijau", "Biru", "Krem", "Hitam", "Coklat", "Perak"];
const ICONS = {
  route: `<circle cx="6" cy="18.500" r="2" /><circle cx="18" cy="5.500" r="2" /><path d="M8 18.500h7.500a3.250 3.250 0 0 0 0-6.500h-7a3.250 3.250 0 0 1 0-6.500H16" />`,
  bike: `<circle cx="5.5" cy="16.5" r="3" /><circle cx="18.500" cy="16.5" r="3" /><path d="M5.500 16.500l4-6h5.500l3.500 6M15 10.500L13.500 6.500H17M7 10.500h3" />`,
  color: `<path d="M12 3c4 4.800 6 7.600 6 11a6 6 0 0 1-12 0c0-3.400 2-6.200 6-11zM9 14.500a3 3 0 0 0 3 3" />`,
  rider: `<circle cx="12" cy="7.500" r="3.500" /><path d="M5 20.500c0-4.200 3-7 7-7s7 2.800 7 7" />`,
  outfit: `<path d="M9 4L4.500 6.500 3.500 13H7v7.500h10V13h3.500l-1-6.500L15 4l-3 2.500zM12 6.500v14" />`,
  helmet: `<path d="M20 11.500A8.500 8.500 0 0 0 3.500 13v3.500a3 3 0 0 0 3 3h8.500l5-3.500zM20 11.500h-7.500a2 2 0 0 0-2 2v.5a2 2 0 0 0 2 2H20" />`,
};

/** A bike that comes in one colour brings it along. */
export const onBike = ({ color }: RiderProfile, bike: string) => ({ bike, color: BIKES.get(bike).color ?? color });

interface GarageEvents {
  openRoute(id: string): void;
  /** What was chosen did not arrive, and the rider keeps what they had. */
  onLoadFailed(): void;
}

export function createGarage(game: Game, { openRoute, onLoadFailed }: GarageEvents): HTMLElement {
  const { profile, road, models: { looks } } = game;
  const worn = () => dressedAs(profile);
  let latestChange = 0;
  let shown = { ...profile };
  const change = async (choice: Partial<RiderProfile>) => {
    const thisChange = ++latestChange;
    const isLatest = () => thisChange === latestChange;
    Object.assign(profile, choice);
    const showShare = (share: number | null) => {
      if (!isLatest()) return;
      garage.element.classList.toggle("is-downloading", share !== null);
      garage.element.style.setProperty("--percent", String(Math.round((share ?? 0) * 100)));
    };
    if (!looks.has(profile)) {
      showShare(looks.shareOf([profile]));
      try {
        await looks.add({ ...profile }, showShare);
      } catch {
        if (!isLatest()) return;
        Object.assign(profile, shown, { name: profile.name });
        garage.refresh();
        onLoadFailed();
      }
    }
    if (!isLatest()) return;
    showShare(null);
    game.rebuildBike();
  };
  // Also when the rider changed bikes in a room, which a late failure here must not undo.
  game.events.on("profile", () => {
    shown = { ...profile };
    garage.refresh();
  });
  const garage = createTabs([
    { id: "route", name: "Rute", iconPaths: ICONS.route, rows: [
      createChoices({ id: "routes", title: "Rute", shows: "route", choices: ROUTES.all, current: () => road.route.id, choose: openRoute }),
      createRouteNote(road.route, road.length),
    ] },
    { id: "bike", name: "Motor", iconPaths: ICONS.bike, rows: [
      createChoices({ id: "bikes", title: "Motor", shows: "bike", choices: BIKES.all, current: () => profile.bike, choose: (bike) => change(onBike(profile, bike)) }),
    ] },
    { id: "color", name: "Warna", iconPaths: ICONS.color, rows: [
      createChoices({
        id: "colors", title: "Warna motor dan jaket", shows: "color", choices: BIKE_COLORS.map((id, index) => ({ id, name: COLOR_NAMES[index] ?? id })),
        current: () => profile.color, choose: (color) => change({ color }),
      }),
    ] },
    { id: "rider", name: "Rider", iconPaths: ICONS.rider, rows: [
      createChoices({ id: "bodies", title: "Badan", shows: "body", choices: BODIES, current: () => worn().body, choose: (body) => change({ body }) }),
      createChoices({
        id: "skin-colors", title: "Warna kulit", shows: "color", choices: SKIN_COLORS,
        current: () => worn().colors.skin ?? BARE_SKIN, choose: (skinColor) => change({ skinColor }),
      }),
      createChoices({ id: "builds", title: "Postur", shows: "build", choices: BUILDS, current: () => buildOf(profile.build).id, choose: (build) => change({ build }) }),
    ] },
    { id: "outfit", name: "Baju", iconPaths: ICONS.outfit, rows: [
      createChoices({ id: "outfits", title: "Baju", shows: "outfit", choices: OUTFITS.all, current: () => worn().id, choose: (outfit) => change({ outfit }) }),
    ] },
    { id: "helmet", name: "Helm", iconPaths: ICONS.helmet, rows: [
      createChoices({ id: "helmets", title: "Helm", shows: "helmet", choices: HELMETS, current: () => worn().helmet, choose: (helmet) => change({ helmet }) }),
      createChoices({
        id: "helmet-styles", title: "Motif helm", shows: "name", choices: HELMET_STYLES,
        current: () => HELMET_STYLES[worn().hasPlainHelmet ? 1 : 0]!.id, choose: (helmetStyle) => change({ helmetStyle }),
      }),
      stack([
        createChoices({
          id: "helmet-colors", title: "Warna helm", shows: "color", choices: HELMET_COLORS,
          current: () => worn().colors.helmet ?? HELMET_COLORS[0]!.id, choose: (helmetColor) => change({ helmetColor }),
        }),
        createChoices({
          id: "visor-colors", title: "Warna kaca", shows: "color", choices: VISOR_COLORS,
          current: () => worn().colors.visor ?? VISOR_COLORS[0]!.id, choose: (visorColor) => change({ visorColor }),
        }),
      ]),
    ] },
  ]);
  return garage.element;
}
