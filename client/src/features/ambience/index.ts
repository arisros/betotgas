import { Ambience } from "../../audio/ambience";
import type { FriendBike } from "../../audio/friend-voices";
import type { Feature } from "../../game/feature";
import type { FriendOnRoad } from "../../game/game";
import { RideFlag } from "../../net/codec";

const createSound = (): FriendBike => ({ bike: "", s: 0, d: 0, speed: 0, engine: 0, isHonking: false, isDown: false });

function hear(sound: FriendBike, friend: FriendOnRoad): void {
  sound.bike = friend.bike;
  sound.s = friend.s;
  sound.d = friend.d;
  sound.speed = friend.speed;
  sound.engine = friend.engine;
  sound.isHonking = Boolean(friend.flags & RideFlag.horn);
  sound.isDown = Boolean(friend.flags & RideFlag.crashed);
}

export default {
  mount(game) {
    const ambience = new Ambience();
    // Kept between frames, so riding makes no garbage for the phone to clear.
    const friends = new Map<number, FriendBike>();
    const surroundings = { ride: game.ride, road: game.road, friends };
    game.onFrame(() => {
      for (const id of friends.keys()) if (!game.friends.has(id) || game.offBike.has(id)) friends.delete(id);
      for (const [id, friend] of game.friends) {
        // A parked bike has its engine off.
        if (game.offBike.has(id)) continue;
        let sound = friends.get(id);
        if (!sound) friends.set(id, (sound = createSound()));
        hear(sound, friend);
      }
      surroundings.ride = game.ride;
      ambience.update(surroundings, game.isPlaying && game.screen !== "pause");
    });
  },
} satisfies Feature;
