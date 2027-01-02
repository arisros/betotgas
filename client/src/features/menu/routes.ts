import { ROUTES } from "../../content/catalog";
import { createRouteMap, distanceText } from "../../game/route-map";
import { build, find } from "../../game/shell";
import { createRoad } from "../../sim/road/road";

const SIZE = 100;
const MARGIN = 8;

interface RouteLook {
  path: string;
  length: string;
}

const looks = new Map<string, RouteLook>();

function lookOf(id: string): RouteLook {
  const known = looks.get(id);
  if (known) return known;
  const road = createRoad(ROUTES.get(id));
  const look = { path: createRouteMap(road, SIZE, MARGIN).path, length: distanceText(road.length) };
  looks.set(id, look);
  return look;
}

export function routeShape(id: string): HTMLElement {
  return build(`<svg class="route-shape" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true"><path d="${lookOf(id).path}"/></svg>`);
}

export const routeLength = (id: string) => lookOf(id).length;

/** The places on a route and who to credit for its shape. */
export function createRouteNote() {
  const element = build(`<div id="route-note" role="status"><h3></h3><p></p><small></small></div>`);
  return {
    element,
    show(id: string) {
      const { name, landmarks = [], credit = "" } = ROUTES.get(id);
      find(element, "h3").textContent = `${name}, ${routeLength(id)}`;
      find(element, "p").textContent = landmarks.length > 0 ? `Lewat ${landmarks.map((place) => place.name).join(", ")}.` : "";
      find(element, "small").textContent = credit;
    },
  };
}
