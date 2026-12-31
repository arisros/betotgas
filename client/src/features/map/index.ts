import "./style.css";
import type { Feature } from "../../game/feature";
import { createRouteMap, distanceText, whatIsAhead, type MapPoint } from "../../game/route-map";
import { settingRow } from "../../game/setting-rows";
import { defineSetting } from "../../game/settings";
import { build, find, slots } from "../../game/shell";
import { FINISH_MARGIN } from "../../sim/road/road";
import { convoyPlace } from "./convoy";

const SIZE = 120;
const MARGIN = 10;
const SVG = "http://www.w3.org/2000/svg";

const mapSize = defineSetting("map", ["small", "large", "hidden"]);

function dot(radius: number, name: string): SVGCircleElement {
  const circle = document.createElementNS(SVG, "circle");
  circle.setAttribute("r", String(radius));
  circle.setAttribute("class", name);
  return circle;
}

const move = (circle: SVGCircleElement, { x, y }: MapPoint) =>
  circle.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);

interface FriendMarks {
  onMap: SVGCircleElement;
  onLine: HTMLElement;
}

export default {
  mount(game) {
    const { road } = game;
    const { path, forkPath, place } = createRouteMap(road, SIZE, MARGIN);
    const map = build(`
      <div id="route-map">
        <button type="button" aria-label="Peta">
          <span class="ahead"><b></b><output></output></span>
          <span class="convoy" hidden><i class="own"></i></span>
          <svg viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true">
            <path class="edge" d="${path}"/><path class="edge" d="${forkPath}"/><path class="road" d="${path}"/>
            <path class="fork" d="${forkPath}"/><path class="ridden" d="${path}" pathLength="1"/>
            <g></g>
          </svg>
        </button>
      </div>`);
    // The steering area covers the HUD, so a tap only reaches the map from here.
    slots.controls.append(map);
    slots.settings.view.append(settingRow("Peta", mapSize, [["small", "Kecil"], ["large", "Besar"], ["hidden", "Sembunyi"]]));
    const button = find(map, "button");
    const convoy = find(map, ".convoy");
    const marks = map.querySelector("g")!;
    const ridden = map.querySelector<SVGPathElement>(".ridden")!;
    const name = find(map, "b");
    const distance = find(map, "output");

    const toggle = () => mapSize.set(mapSize.value === "large" ? "small" : "large");
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      toggle();
    });
    game.onKey("KeyM", toggle);
    mapSize.watch((size) => {
      map.hidden = size === "hidden";
      map.classList.toggle("is-large", size === "large");
      button.setAttribute("aria-expanded", String(size === "large"));
    });

    for (const { s } of road.route.landmarks ?? []) {
      const landmark = dot(3, "landmark");
      move(landmark, place(s));
      marks.append(landmark);
    }
    const rider = dot(4.5, "rider");
    marks.append(rider);
    const friends = new Map<number, FriendMarks>();

    const markFriend = (id: number): FriendMarks => {
      const friend = { onMap: dot(3.5, "friend"), onLine: build(`<i></i>`) };
      friends.set(id, friend);
      rider.before(friend.onMap);
      convoy.prepend(friend.onLine);
      return friend;
    };

    game.onFrame(() => {
      if (!game.isPlaying || map.hidden) return;
      const { s } = game.ride;
      const isLarge = mapSize.value === "large";
      const along = road.progress(s);
      const { fork } = road.route;
      const onFork = fork !== undefined && road.isOnFork(s);
      const ahead = onFork
        ? { name: `Jalan ${fork.name}`, metres: road.forkPlace(fork.rejoin) - s }
        : whatIsAhead(road, road.length - FINISH_MARGIN, along);
      name.textContent = ahead.name;
      distance.textContent = distanceText(ahead.metres);
      convoy.hidden = game.friends.size === 0;
      if (isLarge) {
        move(rider, place(s));
        // On the fork the line of the main road stays filled up to where the fork left it.
        ridden.style.strokeDashoffset = String(1 - Math.min((onFork ? fork.at : along) / road.length, 1));
      }

      for (const [id, { onMap, onLine }] of friends) {
        if (game.friends.has(id)) continue;
        onMap.remove();
        onLine.remove();
        friends.delete(id);
      }
      for (const [id, friend] of game.friends) {
        const { onMap, onLine } = friends.get(id) ?? markFriend(id);
        if (isLarge) move(onMap, place(friend.s));
        else {
          const left = `${Math.round(convoyPlace(road.progress(s), road.progress(friend.s)) * 100)}%`;
          if (onLine.style.left !== left) onLine.style.left = left;
        }
      }
    });
  },
} satisfies Feature;
