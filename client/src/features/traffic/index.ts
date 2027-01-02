import "@fontsource/kaushan-script/latin-400.css";
import { BusHorn, SuvHorn } from "../../audio/bus-horn";
import { TrafficVoices } from "../../audio/traffic-voices";
import { PutuWhistle } from "../../audio/putu-whistle";
import { PUTU_CALL, SellerCall, TOFU_CALL } from "../../audio/seller-call";
import type { Feature } from "../../game/feature";
import type { Game } from "../../game/game";
import { RideFlag } from "../../net/codec";
import { warns } from "../../sim/traffic/bus";
import type { Vehicle } from "../../sim/traffic/fleet";
import { suvWarns } from "../../sim/traffic/suv";
import { ContactWatch, solidsOf } from "../../sim/traffic/contact";
import { PUTU_WHISTLE_REACH } from "../../sim/traffic/putu";
import { drivenLength, Traffic, type RoadUser } from "../../sim/traffic/traffic";
import { busSignals, suvSignals } from "./bus-signals";
import { convoyBlink } from "./convoy-view";
import { FleetView } from "./fleet-view";
import { HazardSigns, offerWarnings } from "./hazard-sign";
import { hazardsAround } from "./hazards";
import { PutuView } from "./putu-view";
import { PLACES_MESSAGE, SharedTraffic } from "./shared-traffic";
import { offerSwitches } from "./switches";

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
  // A circuit has no traffic, but the choice counts for every route.
  offerWarnings();
  if (road.route.circuit) return;
  const contacts = new ContactWatch();
  const busHorn = new BusHorn();
  const suvHorns = [new SuvHorn(), new SuvHorn()] as const;
  const suvWarningSeconds = [0, 0];
  const engines = new TrafficVoices();
  const putuWhistle = new PutuWhistle();
  const tofuCall = new SellerCall(TOFU_CALL);
  const putuCall = new SellerCall(PUTU_CALL);
  const signs = new HazardSigns();
  let warningSeconds = 0;
  let convoyBlinkSeconds = 0;
  let traffic: Traffic;
  let shared: SharedTraffic;
  let view: FleetView | null = null;
  let putuView: PutuView | null = null;
  let hadFriends = false;
  let lastFrame = 0;
  let lastRideSeconds = 0;

  const switches = offerSwitches(game, (off) => {
    if (game.isPlaying) traffic.off = off;
    else startOver();
  });
  const startOver = () => {
    traffic = new Traffic(road, `${road.route.id}/${game.roomCode ?? Math.random()}`, () => Date.now() / 1000, switches.off);
    shared = new SharedTraffic(traffic, road.route.id, drivenLength(road), Math.floor(Math.random() * TOKENS));
    shared.restart(performance.now(), Date.now());
    contacts.reset();
  };
  const silence = () => {
    busHorn.update(false, 0, 0);
    for (const horn of suvHorns) horn.update(false, 0, 0);
    engines.silence();
    signs.hide();
    putuWhistle.update(false, 0, 0, 0);
    tofuCall.update(null);
    putuCall.update(null);
  };
  const relativeToRider = (targetS: number, targetD: number) => {
    const rider = road.toWorld(game.ride.s, game.ride.d);
    const place = road.toWorld(targetS, targetD);
    const facing = road.at(game.ride.s).heading + game.ride.heading;
    return {
      ahead: (place.x - rider.x) * Math.sin(facing) - (place.z - rider.z) * Math.cos(facing),
      side: (place.x - rider.x) * Math.cos(facing) + (place.z - rider.z) * Math.sin(facing),
    };
  };
  /** The horn and lights of the bus while it comes up behind this rider or a friend. */
  const signalBus = (seconds: number) => {
    const bus = traffic.bus;
    const isWarning = bus !== null && bus.vehicle.isOnRoad && game.screen === "ride" && !road.isOnFork(game.ride.s) &&
      ridersOf(game).some((rider) => warns(bus.s, rider.s));
    warningSeconds = isWarning ? warningSeconds + seconds : 0;
    const { isHonking, isFlashing } = busSignals(warningSeconds);
    const { ahead, side } = isWarning ? relativeToRider(bus.s, bus.vehicle.d) : { ahead: 0, side: 0 };
    busHorn.update(isWarning && isHonking, ahead, side);
    return isWarning && isFlashing;
  };
  const nearestTofuPickup = (vehicles: readonly Vehicle[], places: readonly number[]) =>
    vehicles.flatMap((vehicle, index) => vehicle.kind === "tofuPickup" && vehicle.isOnRoad ? [relativeToRider(places[index]!, vehicle.d)] : [])
      .sort((a, b) => Math.hypot(a.ahead, a.side) - Math.hypot(b.ahead, b.side))[0] ?? null;
  /** The same for the SUVs. Returns the ones that flash their headlights now. */
  const signalSuvs = (seconds: number) => {
    const flashing = new Set<Vehicle>();
    const riders = game.screen === "ride" && !road.isOnFork(game.ride.s) ? ridersOf(game) : [];
    traffic.suvs.all.forEach((suv, index) => {
      const isWarning = suv.vehicle.isOnRoad && riders.some((rider) => suvWarns(suv.s, rider.s));
      suvWarningSeconds[index] = isWarning ? suvWarningSeconds[index]! + seconds : 0;
      const { isHonking, isFlashing } = suvSignals(suvWarningSeconds[index]!);
      const { ahead, side } = isWarning ? relativeToRider(suv.s, suv.vehicle.d) : { ahead: 0, side: 0 };
      suvHorns[index]!.update(isWarning && isHonking, ahead, side);
      if (isWarning && isFlashing) flashing.add(suv.vehicle);
    });
    return flashing;
  };
  startOver();
  FleetView.load(road, traffic!.vehicles.length).then(
    (loaded) => {
      view = loaded;
      game.stage.scene.add(loaded.root);
    },
    (error: unknown) => console.warn("Traffic did not load", error),
  );
  PutuView.load(road).then(
    (loaded) => {
      putuView = loaded;
      game.stage.scene.add(loaded.root);
    },
    (error: unknown) => console.warn("Putu vendor did not load", error),
  );

  game.events.on("start", startOver);
  game.roomMessages.on(PLACES_MESSAGE, (data) => shared.receive(data, performance.now()));

  game.onFrame((seconds, now) => {
    if (!view) return;
    view.root.visible = game.isPlaying;
    if (putuView) putuView.root.visible = game.isPlaying;
    const gap = now - lastFrame;
    lastFrame = now;
    if (!game.isPlaying) {
      game.solids = [];
      return silence();
    }

    const isAlone = game.roomCode === null;
    if (isAlone && game.rideSeconds < lastRideSeconds) startOver();
    lastRideSeconds = game.rideSeconds;
    if (isAlone && game.screen === "pause") return silence();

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
    view.update(vehicles, places, game.stage.camera.position, signalBus(seconds), isConvoySignaling && convoyBlink(convoyBlinkSeconds), signalSuvs(seconds));
    engines.update(vehicles, places, game.ride, road);
    putuView?.update(traffic.putu, game.stage.camera.position);

    const onFork = road.isOnFork(game.ride.s);
    const putuRel = traffic.putu.isActive ? relativeToRider(traffic.putu.s, traffic.putu.d) : { ahead: 0, side: 0 };
    const hearsPutu = game.screen === "ride" && !onFork && traffic.putu.isWhistling &&
      Math.hypot(putuRel.ahead, putuRel.side) <= PUTU_WHISTLE_REACH;
    tofuCall.update(game.screen === "ride" && !onFork ? nearestTofuPickup(vehicles, places) : null);
    putuWhistle.update(hearsPutu, putuRel.ahead, putuRel.side, seconds);
    putuCall.update(hearsPutu ? putuRel : null);
    if (game.screen !== "ride") {
      contacts.reset();
      signs.hide();
      return;
    }
    if (game.autopilotSpeed !== null && game.ride.crashSecondsLeft <= 0 && !road.isOnFork(game.ride.s)) {
      const { ride } = game;
      const fastest = Math.max(traffic.followingSpeed({ ...ride, isDown: false }), ride.speed - AUTOPILOT_BRAKING * seconds);
      if (fastest < ride.speed) game.ride = { ...ride, speed: fastest };
    }
    const crashesBefore = game.ride.crashes;
    game.ride = contacts.check(game.ride, vehicles, places);
    if (!onFork) {
      const putuContact = traffic.putu.checkContact(game.ride);
      game.ride = putuContact.ride;
      if (putuContact.hitNow) putuWhistle.playCrash(putuRel.ahead, putuRel.side);
    }
    if (game.ride.crashes > crashesBefore) game.events.emit("crash", undefined);

    const { ride } = game;
    if (!signs.isOn || onFork || ride.finished || ride.crashSecondsLeft > 0) return signs.hide();
    signs.show(hazardsAround({ ride, vehicles, places, isConvoySignaling: traffic.convoy.isSignalingLeft, putu: traffic.putu }), seconds);
  });
}

export default { mount } satisfies Feature;
