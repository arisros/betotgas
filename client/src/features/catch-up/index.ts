import "./style.css";
import type { Feature } from "../../game/feature";
import { build, find, slots } from "../../game/shell";
import { RideFlag } from "../../net/codec";
import { LANE_CENTER } from "../../sim/road/road";
import { isLeftBehind, joinBehind, rearOf, type Fellow } from "./group";

const FADE_SECONDS = 0.6;
/** After the jump the bike keeps the speed of the group by itself, until the rider takes over. */
const CARRIED_SECONDS = 4;
/** More than this is a hand on the controls. */
const TOUCH = 0.15;
/** Metres before the finish from which nobody is taken along any more. */
const LAST_METRES = 150;
const TURNS = 4;
const NOT_RIDING = RideFlag.paused | RideFlag.crashed;

/** Takes a rider who fell far behind, lost the connection or came late to the back of the group, at its speed. */
export default {
  mount(game) {
    const { road } = game;
    const offer = build(`<button type="button" id="catch-up" class="confirm" hidden>Susul rombongan<small></small></button>`);
    const fade = build(`<div id="catch-up-fade"></div>`);
    slots.hud.append(fade, offer);
    let rear: Fellow | null = null;
    /** Seconds until the jump, and below 0 while the picture comes back. */
    let jumpIn: number | null = null;
    /** Seconds the bike still keeps the speed of the group. */
    let carriedLeft: number | null = null;

    const findRear = () => {
      const fellows: Fellow[] = [];
      for (const [id, { s, speed, flags }] of game.friends) {
        if (game.offBike.has(id) || flags & NOT_RIDING) continue;
        const along = road.progress(s);
        if (along < road.length - LAST_METRES) fellows.push({ along, speed });
      }
      return rearOf(fellows, { along: road.progress(game.ride.s), speed: game.ride.speed });
    };
    const letGo = () => {
      if (carriedLeft === null) return;
      carriedLeft = null;
      game.autopilotSpeed = null;
    };
    const jump = () => {
      if (!isLeftBehind(road.progress(game.ride.s), rear, true)) return;
      const { along, speed } = joinBehind(rear!, (game.ownId ?? 0) % TURNS, game.bikeSpec.tuning.gearSpeeds.at(-1)!);
      game.rideOn(along, LANE_CENTER, speed);
      game.autopilotSpeed = speed;
      carriedLeft = CARRIED_SECONDS;
    };
    const carry = (seconds: number) => {
      if (carriedLeft === null) return;
      const { throttle, frontBrake, rearBrake, steer } = game.controls.read(0);
      carriedLeft -= seconds;
      if (Math.max(throttle, frontBrake, rearBrake, Math.abs(steer)) > TOUCH || carriedLeft <= 0) letGo();
    };
    offer.addEventListener("click", () => {
      if (!offer.hidden) jumpIn ??= FADE_SECONDS;
    });
    game.events.on("screen", (screen) => {
      if (screen === "ride" || screen === "pause") return;
      letGo();
      jumpIn = null;
      fade.style.opacity = "0";
      offer.hidden = true;
    });

    game.onFrame((seconds) => {
      if (game.screen !== "ride") return;
      const canJoin = game.roomCode !== null && !game.isParked && game.ride.crashSecondsLeft === 0;
      rear = canJoin && game.friends.size > 0 ? findRear() : null;
      const along = road.progress(game.ride.s);
      offer.hidden = jumpIn !== null || !isLeftBehind(along, rear, !offer.hidden);
      if (!offer.hidden) {
        const metres = `${Math.round((rear!.along - along) / 50) * 50} m di depan`;
        const label = find(offer, "small");
        if (label.textContent !== metres) label.textContent = metres;
      }
      carry(seconds);
      if (jumpIn === null) return;
      const before = jumpIn;
      jumpIn -= seconds;
      if (before > 0 && jumpIn <= 0) jump();
      fade.style.opacity = String(Math.max(1 - Math.abs(jumpIn) / FADE_SECONDS, 0));
      if (jumpIn < -FADE_SECONDS) jumpIn = null;
    });
  },
} satisfies Feature;
