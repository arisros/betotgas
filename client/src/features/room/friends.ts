import { BikeView } from "../../bike/bike-view";
import type { Game } from "../../game/game";
import { RideFlag, type PlayerState } from "../../net/codec";
import { FriendMotion } from "../../net/friend-motion";
import type { RosterEntry } from "../../net/room";
import type { Preparation } from "./preparation";

const POSE_BLEND_PER_SECOND = 7;
const HALF_WHEELBASE = 0.66;

interface Friend {
  profile: RosterEntry;
  /** Null until their bike and clothes are on this phone. */
  view: BikeView | null;
  /** The view is not their own look, or no longer, and waits for that to arrive. */
  isStandIn: boolean;
  motion: FriendMotion | null;
  wheelie: number;
  standing: number;
}

/** Draws the other riders and publishes where they are in game.friends. */
export class Friends {
  private readonly friends = new Map<number, Friend>();

  constructor(private readonly game: Game, private readonly preparation: Preparation) {}

  setRoster(players: RosterEntry[]): void {
    const present = new Map(players.map((player) => [player.id, player]));
    for (const id of [...this.friends.keys()]) if (!present.has(id)) this.remove(id);
    for (const [id, player] of present) {
      const known = this.friends.get(id);
      if (known && JSON.stringify(known.profile) === JSON.stringify(player)) continue;
      if (known?.profile.name === player.name) {
        known.profile = player;
        known.isStandIn = true;
        continue;
      }
      this.remove(id);
      this.friends.set(id, { profile: player, view: null, isStandIn: false, motion: null, wheelie: 0, standing: 0 });
    }
    this.dress();
  }

  /** Call when a download ends. */
  dress(): void {
    const { models, profile: own } = this.game;
    for (const friend of this.friends.values()) {
      const { profile, view, isStandIn } = friend;
      if (models.looks.has(profile)) {
        if (!view || isStandIn) this.show(friend, profile, false);
      } else if (!view && this.preparation.hasFailed(profile) && models.looks.has(own)) {
        const { bike, outfit, body, helmet, build } = own;
        this.show(friend, { ...profile, bike, outfit, body, helmet, build }, true);
      }
    }
  }

  receive(states: PlayerState[]): void {
    const { road } = this.game;
    const now = performance.now();
    for (const sent of states) {
      const friend = this.friends.get(sent.id);
      if (!friend) continue;
      // A game without this fork keeps the friend on the road, at the matching place.
      const isOnFork = Boolean(sent.flags & RideFlag.fork) && road.route.fork !== undefined;
      const state = isOnFork ? { ...sent, s: road.forkPlace(sent.s) } : { ...sent, flags: sent.flags & ~RideFlag.fork };
      if (friend.motion) friend.motion.receive(state, now);
      else friend.motion = new FriendMotion(state, now, road.end);
    }
  }

  update(seconds: number, now: number): void {
    const { road, stage, friends: poses } = this.game;
    const blend = Math.min(seconds * POSE_BLEND_PER_SECOND, 1);
    for (const [id, friend] of this.friends) {
      const { view, motion } = friend;
      if (view) {
        view.root.visible = motion !== null;
        view.showRider(!this.game.offBike.has(id));
      }
      if (!motion) continue;
      const pose = motion.poseAt(now);
      poses.set(id, Object.assign(pose, { bike: friend.profile.bike }));
      friend.wheelie += (pose.wheelie - friend.wheelie) * blend;
      friend.standing += ((pose.flags & RideFlag.standing ? 1 : 0) - friend.standing) * blend;
      view?.update({
        ...pose,
        wheelie: friend.wheelie,
        standing: friend.standing,
        frontHeight: road.bumpHeight(pose.s + HALF_WHEELBASE, pose.d),
        rearHeight: road.bumpHeight(pose.s - HALF_WHEELBASE, pose.d),
        isBraking: Boolean(pose.flags & RideFlag.brake),
        isFallen: Boolean(pose.flags & RideFlag.crashed),
      }, road, seconds, stage.camera.position, this.game.solids);
    }
  }

  clear(): void {
    for (const id of [...this.friends.keys()]) this.remove(id);
  }

  private show(friend: Friend, look: RosterEntry, isStandIn: boolean): void {
    friend.view?.dispose();
    friend.view = new BikeView(this.game.models, look, true);
    friend.view.root.visible = false;
    friend.isStandIn = isStandIn;
    this.game.stage.scene.add(friend.view.root);
  }

  private remove(id: number): void {
    this.friends.get(id)?.view?.dispose();
    this.friends.delete(id);
    this.game.friends.delete(id);
  }
}
