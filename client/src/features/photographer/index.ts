import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, showNotice, slots } from "../../game/shell";
import { Album } from "./album";
import { createAlbumScreen } from "./album-screen";
import { PhotographerFigure } from "./figure";
import { captionFor } from "./captions";
import { takePhoto } from "./shoot";
import { isWorthAPhoto, Judge, nearestSpot, spotsOn } from "./spots";

const VISIBLE_DISTANCE = 90;
const PREVIEW_MS = 3500;
/** There the picture would cover the road. */
const onTouchScreen = matchMedia("(pointer: coarse)");

export default {
  mount(game) {
    const { road, stage } = game;
    const spots = spotsOn(road);
    const judge = new Judge(spots, game.road.route.circuit?.halfWidth);
    const album = new Album();
    const figure = new PhotographerFigure(game.models);
    stage.scene.add(figure.root);

    const preview = build(`<figure id="photo-preview" hidden><img alt="Foto lo di tikungan" /><figcaption></figcaption></figure>`);
    const image = find<HTMLImageElement>(preview, "img");
    slots.hud.append(preview);
    let previewTimer: ReturnType<typeof setTimeout> | undefined;
    const hidePreview = () => {
      clearTimeout(previewTimer);
      preview.hidden = true;
      URL.revokeObjectURL(image.src);
    };

    const screen = createAlbumScreen(album);
    slots.screens.append(screen);
    const buttons = [slots.corner, slots.pause, slots.finish].map((slot) => {
      const button = build(`<button type="button" class="album-open"></button>`);
      button.addEventListener("click", () => screen.showModal());
      slot.append(button);
      return button;
    });
    album.watch(() => {
      for (const button of buttons) {
        button.hidden = album.photos.length === 0;
        button.textContent = `Album (${album.photos.length})`;
      }
    });

    const shoot = async (caption: string) => {
      figure.fire();
      const picture = await takePhoto(game, figure, caption);
      if (picture) keep(picture, caption);
    };
    const keep = (picture: Blob, caption: string) => {
      album.add(picture);
      hidePreview();
      if (onTouchScreen.matches) return showNotice(caption);
      image.src = URL.createObjectURL(picture);
      find(preview, "figcaption").textContent = caption;
      preview.hidden = false;
      previewTimer = setTimeout(hidePreview, PREVIEW_MS);
    };

    game.events.on("photo", ({ picture, caption }) => keep(picture, caption));
    game.events.on("leave", hidePreview);
    game.onFrame((seconds) => {
      const spot = nearestSpot(spots, game.ride.s);
      figure.root.visible = spot !== undefined && Math.abs(spot.s - game.ride.s) < VISIBLE_DISTANCE;
      if (!spot || !figure.root.visible) return;
      const { x, y, z } = road.toWorld(spot.s, spot.d);
      figure.place(x, y - 0.1, z);
      figure.face(game.bike.root.position);
      figure.update(seconds);
      if (game.screen !== "ride") return;
      const verdict = judge.watch(game.ride);
      if (!verdict) return;
      if (isWorthAPhoto(verdict)) void shoot(captionFor(verdict));
      else showNotice(captionFor(verdict));
    });
  },
} satisfies Feature;
