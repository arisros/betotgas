import "@fontsource/kaushan-script/latin-400.css";
import { BusHorn } from "../../audio/bus-horn";
import type { Feature } from "../../game/feature";
import type { Game } from "../../game/game";
import { RideFlag } from "../../net/codec";
import { warns } from "../../sim/traffic/bus";
import { ContactWatch, solidsOf } from "../../sim/traffic/contact";
import { drivenLength, Traffic, type RoadUser } from "../../sim/traffic/traffic";
import { busSignals } from "./bus-signals";
import { convoyBlink } from "./convoy-view";
import { FleetView } from "./fleet-view";
import { PLACES_MESSAGE, SharedTraffic } from "./shared-traffic";

/** A longer gap between frames means the phone was asleep. */
const ASLEEP_MS = 1000;
const TOKENS = 2 ** 31;
const AUTOPILOT_BRAKING = 8;
const PARKED_BESIDE = -2.7;
/** A rider on the fork counts as this far beside the road, so nothing there yields or honks, but traffic stays around. */
const AWAY_ON_THE_FORK = 100;

/** Drivers go past a bike that stands on the verge after the finish. */
const isParked = ({ s, d, speed, isDown }: RoadUser, finish: number) => s > finish && d < PARKED_BESIDE && speed < 0.5 && !isDown;

function ridersOf({ ride, screen, friends, road }: Game): RoadUser[] {
  const riders: RoadUser[] = [];
  if (screen !== "pause") {
    const { s, d, speed, heading, crashSecondsLeft } = ride;
    riders.push({ s, d, speed: speed * Math.cos(heading), isDown: crashSecondsLeft > 0 });
  }
  for (const { s, d, speed, heading, flags } of friends.values()) {
    if (flags & RideFlag.paused) continue;
    riders.push({ s, d, speed: speed * Math.cos(heading), isDown: (flags & RideFlag.crashed) !== 0 });
  }
  return riders.filter((rider) => !isParked(rider, road.length)).map((rider) =>
    road.isOnFork(rider.s) ? { ...rider, s: road.progress(rider.s), d: AWAY_ON_THE_FORK } : rider);
}

function mount(game: Game): void {
  const { road } = game;
  const contacts = new ContactWatch();
  const busHorn = new BusHorn();
  let warningSeconds = 0;
  let convoyBlinkSeconds = 0;
  let traffic: Traffic;
  let shared: SharedTraffic;
  let view: FleetView | null = null;
  let hadFriends = false;
  let lastFrame = 0;
  let lastRideSeconds = 0;

  const startOver = () => {
    traffic = new Traffic(road, `${road.route.id}/${game.roomCode ?? Math.random()}`, () => Date.now() / 1000);
    shared = new SharedTraffic(traffic, road.route.id, drivenLength(road), Math.floor(Math.random() * TOKENS));
    shared.restart(performance.now(), Date.now());
    contacts.reset();
  };
  /** The horn and lights of the bus while it comes up behind this rider or a friend. */
  const signalBus = (seconds: number) => {
    const bus = traffic.bus;
    const isWarning = bus !== null && bus.vehicle.isOnRoad && game.screen === "ride" && !road.isOnFork(game.ride.s) &&
      ridersOf(game).some((rider) => warns(bus.s, rider.s));
    warningSeconds = isWarning ? warningSeconds + seconds : 0;
    const { isHonking, isFlashing } = busSignals(warningSeconds);
    let ahead = 0;
    let side = 0;
    if (isWarning) {
      const rider = road.toWorld(game.ride.s, game.ride.d);
      const place = road.toWorld(bus.s, bus.vehicle.d);
      const facing = road.at(game.ride.s).heading + game.ride.heading;
      ahead = (place.x - rider.x) * Math.sin(facing) - (place.z - rider.z) * Math.cos(facing);
      side = (place.x - rider.x) * Math.cos(facing) + (place.z - rider.z) * Math.sin(facing);
    }
    busHorn.update(isWarning && isHonking, ahead, side);
    return isWarning && isFlashing;
  };
  startOver();
  FleetView.load(road, traffic!.vehicles.length).then(
    (loaded) => {
      view = loaded;
      game.stage.scene.add(loaded.root);
    },
    (error: unknown) => console.warn("Traffic did not load", error),
  );

  game.events.on("start", startOver);
  game.roomMessages.on(PLACES_MESSAGE, (data) => shared.receive(data, performance.now()));

  game.onFrame((seconds, now) => {
    if (!view) return;
    view.root.visible = game.isPlaying;
    const gap = now - lastFrame;
    lastFrame = now;
    if (!game.isPlaying) {
      game.solids = [];
      return void busHorn.update(false, 0, 0);
    }

    const isAlone = game.roomCode === null;
    if (isAlone && game.rideSeconds < lastRideSeconds) startOver();
    lastRideSeconds = game.rideSeconds;
    if (isAlone && game.screen === "pause") return void busHorn.update(false, 0, 0);

    const hasFriends = game.friends.size > 0;
    if (gap > ASLEEP_MS || (hadFriends && !hasFriends)) shared.restart(now, Date.now());
    hadFriends = hasFriends;
    const message = shared.nextMessage(now, hasFriends);
    if (message) game.roomMessages.send(PLACES_MESSAGE, message);

    traffic.update(seconds, ridersOf(game), !shared.isFollowing(now));
    const isConvoySignaling = traffic.convoy.isSignalingLeft && game.screen === "ride";
    convoyBlinkSeconds = isConvoySignaling ? convoyBlinkSeconds + seconds : 0;
    const vehicles = traffic.everyVehicle;
    const places = vehicles.map((vehicle) => traffic.shownAt(vehicle));
    game.solids = solidsOf(vehicles, places);
    view.update(vehicles, places, game.stage.camera.position, signalBus(seconds), isConvoySignaling && convoyBlink(convoyBlinkSeconds));
    if (game.screen !== "ride") {
      contacts.reset();
      return;
    }
    if (game.autopilotSpeed !== null && game.ride.crashSecondsLeft <= 0 && !road.isOnFork(game.ride.s)) {
      const { ride } = game;
      const fastest = Math.max(traffic.followingSpeed({ ...ride, isDown: false }), ride.speed - AUTOPILOT_BRAKING * seconds);
      if (fastest < ride.speed) game.ride = { ...ride, speed: fastest };
    }
    const crashesBefore = game.ride.crashes;
    game.ride = contacts.check(game.ride, vehicles, places);
    if (game.ride.crashes > crashesBefore) game.events.emit("crash", undefined);
  });
}

export default { mount } satisfies Feature;
