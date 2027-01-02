import { Vector3 } from "three";
import { BikeView, type BikePose } from "../bike/bike-view";
import { BIKES, type BikeSpec } from "../content/catalog";
import type { Models } from "../content/models";
import type { RiderProfile } from "../content/rider-profile";
import { Controls } from "../input/controls";
import type { FriendPose } from "../net/friend-motion";
import { Progress } from "../net/progress";
import type { RosterEntry } from "../net/room";
import { Atmosphere } from "../render/atmosphere";
import { CameraRig } from "../render/camera-rig";
import { Mirrors } from "../render/mirrors";
import { Stage } from "../render/stage";
import { arrivalInput, autopilotInput } from "../sim/ride/autopilot";
import { rideOnWith, startingState, step, STEP_SECONDS, type RideInput, type RideState } from "../sim/ride/bike";
import type { Solid } from "../sim/ride/ragdoll";
import { telemetryOf, type Telemetry } from "../sim/ride/telemetry";
import { createRoad, LANE_CENTER } from "../sim/road/road";
import { World } from "../world/world";
import { betweenSteps } from "./between-steps";
import { chosenRoute } from "./chosen-route";
import { Events, type GameEvents, type Screen } from "./events";
import { RoomMessages } from "./room-messages";

const MAX_CATCH_UP_SECONDS = 0.1;
const MENU_START = 60;
const MENU_SPEED = 11;
const ROAD_START = 10;
/** Nobody touches the bars of a parked bike. */
const HANDS_OFF: RideInput = { throttle: 0, frontBrake: 0, rearBrake: 0, steer: 0, isLifting: false, isStanding: false };
/** Share of the top speed of a gear below which a rider stays in it. */
const CRUISING_SHARE = 0.7;
/** Radians a bike leans on its side stand. */
const STAND_LEAN = -0.13;

/** Places the camera for this frame and returns true, or returns false to let the next view try. */
export type CameraView = (pose: BikePose, seconds: number) => boolean;
export type FrameListener = (seconds: number, now: number) => void;

export interface FriendOnRoad extends FriendPose {
  /** Id of the bike they ride, which this version of the game may not know. */
  bike: string;
}

function poseOf(state: RideState, input: RideInput): BikePose {
  return {
    ...state,
    steer: input.steer,
    isBraking: input.frontBrake > 0.05 || input.rearBrake > 0.05,
    isFallen: state.crashSecondsLeft > 0,
  };
}

/** The ride in progress. Features read it, listen to its events and add frame listeners. */
export class Game {
  readonly road = createRoad(chosenRoute());
  readonly controls = new Controls();
  readonly events = new Events<GameEvents>();
  readonly roomMessages = new RoomMessages();
  /** What the rider keeps between rides. Each feature has its own part, under its own name. */
  readonly progress = new Progress();
  readonly rig: CameraRig;
  /** The first view that claims a frame wins. The chase camera is the fallback. */
  readonly cameraViews: CameraView[] = [];
  /** Other riders in the room, by player id. */
  readonly friends = new Map<number, FriendOnRoad>();
  /** Player ids of the friends who left their bike standing and walk around. */
  readonly offBike = new Set<number>();
  /** Everyone in the room, this rider too. Empty alone and while the connection is gone. */
  roster: readonly RosterEntry[] = [];
  ownId: number | null = null;
  /** Who leads the room, also while it is a stand-in. Null alone. */
  leaderId: number | null = null;
  /** Takes everyone in the room to another route. Null for a rider who does not lead a room. */
  changeRoomRoute: ((routeId: string) => void) | null = null;
  /** Opens the voice of the room, or null when there is none. A new connection gets a new one. */
  voicePass: string | null = null;
  /** Player ids of the riders who talk now. */
  speaking: ReadonlySet<number> = new Set();
  /** Player ids of the riders who are connected to the voice, this rider too. */
  inVoice: ReadonlySet<number> = new Set();

  /** What a thrown rider cannot pass through. The feature that draws it keeps it up to date every frame. */
  solids: readonly Solid[] = [];

  screen: Screen = "menu";
  roomCode: string | null = null;
  ride: RideState = startingState(MENU_START);
  /** Starts to count when the bike first moves. */
  rideSeconds = 0;
  input: RideInput = this.controls.read(0);
  /** Metres per second at which the bike rides itself, or null while the rider has the controls. */
  autopilotSpeed: number | null = null;
  /** Where the bike parks after the finish. Every rider in a room has their own spot, from 0 to 7. */
  parkingSpot = 0;
  /** True while the bike stands by itself and the rider is off it. Change it with `park` and `rideOn`. */
  isParked = false;
  bikeSpec: BikeSpec;
  bike: BikeView;
  /** Refreshed every frame before the frame listeners run. */
  telemetry: Telemetry;

  private readonly world: World;
  private readonly atmosphere: Atmosphere;
  private readonly mirrors: Mirrors;
  private readonly frameListeners: FrameListener[] = [];
  private readonly rearWheel = new Vector3();
  private leftoverSeconds = 0;
  /** The ride one physics step ago. */
  private rideBefore = this.ride;
  private lastFrame = performance.now();
  /** How many things were in the scene when all of it was last drawn. */
  private warmedThings = 0;

  constructor(readonly stage: Stage, readonly models: Models, readonly profile: RiderProfile) {
    this.rig = new CameraRig(stage.camera);
    this.atmosphere = new Atmosphere(stage.scene, this.road.route, (sky) => stage.reflectionsOf(sky));
    this.mirrors = new Mirrors(stage.renderer, stage.scene);
    stage.onQuality((quality) => {
      this.atmosphere.setQuality(quality);
      this.mirrors.setQuality(quality);
    });
    this.world = new World(this.road, models);
    this.bikeSpec = BIKES.get(profile.bike);
    this.telemetry = this.readTelemetry();
    this.bike = this.createBike();
    stage.scene.add(this.world.root);
  }

  get isPlaying(): boolean {
    return this.screen !== "menu" && this.screen !== "lobby";
  }

  /** Height of the land, the road or the cliff at this place, whichever is highest. Plants and buildings do not count. */
  groundHeight(x: number, z: number): number {
    return this.world.groundHeight(x, z);
  }

  onFrame(listener: FrameListener): void {
    this.frameListeners.push(listener);
  }

  onKey(code: string, action: () => void): void {
    window.addEventListener("keydown", (event) => {
      if (event.code === code && !event.repeat && this.isPlaying) action();
    });
  }

  show(screen: Screen): void {
    this.screen = screen;
    document.body.dataset.screen = screen;
    this.events.emit("screen", screen);
  }

  /** A room gathers in the lobby first, and `setOff` ends that. Alone the ride starts at once. */
  start(roomCode: string | null): void {
    this.roomCode = roomCode;
    this.rebuildBike();
    this.events.emit("start", roomCode);
    if (roomCode) this.show("lobby");
    else this.restart();
  }

  setOff(): void {
    this.rebuildBike();
    this.restart();
  }

  /** Stands the bike here with the engine off, without its rider and without physics. `heading` is radians to the right of the road. */
  park(s: number, d: number, heading: number): void {
    this.isParked = true;
    this.placeRide({ s, d, heading, lean: STAND_LEAN });
  }

  /** Puts the rider back on the bike at this place, standing still or already riding. */
  rideOn(s: number, d: number, speed = 0): void {
    this.isParked = false;
    const { gearSpeeds } = this.bikeSpec.tuning;
    const gear = gearSpeeds.findIndex((fastest) => speed < fastest * CRUISING_SHARE);
    this.placeRide({ s, d, speed, gear: gear < 0 ? gearSpeeds.length - 1 : gear });
    this.rig.snapTo(poseOf(this.ride, this.input));
  }

  private placeRide(place: Pick<RideState, "s" | "d"> & Partial<RideState>): void {
    const metres = this.road.progress(place.s) - this.road.progress(this.ride.s);
    this.ride = { ...startingState(place.s, place.d), crashes: this.ride.crashes, ...place };
    this.rideBefore = this.ride;
    this.events.emit("moved", metres);
  }

  restart(): void {
    this.isParked = false;
    const spread = this.roomCode ? (Math.random() - 0.5) * 1.6 : 0;
    this.ride = startingState(ROAD_START, LANE_CENTER + spread);
    this.rideSeconds = 0;
    this.rig.snapTo(poseOf(this.ride, this.input));
    this.show("ride");
  }

  leave(message = ""): void {
    this.roomCode = null;
    this.isParked = false;
    this.ride = startingState(MENU_START);
    this.events.emit("leave", message);
    this.show("menu");
  }

  /** Call after the rider changes how their bike looks. Until `models.looks` has it all, the old bike stays. */
  rebuildBike(): void {
    if (!this.models.looks.has(this.profile)) return;
    this.bike.dispose();
    this.bikeSpec = BIKES.get(this.profile.bike);
    this.ride = rideOnWith(this.ride, this.bikeSpec.tuning);
    this.bike = this.createBike();
    this.events.emit("profile", undefined);
  }

  /** Call when `models.looks` has the bike. On the road the rider starts again from where they are, standing still. */
  switchBike(choice: Pick<RiderProfile, "bike" | "color">): void {
    Object.assign(this.profile, choice);
    if (this.isPlaying && !this.isParked) {
      const { s, d, crashes, crashSecondsLeft } = this.ride;
      this.ride = { ...startingState(s, crashSecondsLeft > 0 ? LANE_CENTER : d), crashes };
      this.rideBefore = this.ride;
    }
    this.rebuildBike();
  }

  run(): void {
    this.rig.snapTo(poseOf(this.ride, this.input));
    this.show("menu");
    this.progress.start();
    this.stage.renderer.setAnimationLoop((now) => this.frame(now));
  }

  private readTelemetry(): Telemetry {
    return telemetryOf(this.ride, this.input, this.road, this.bikeSpec.tuning);
  }

  private get drawnRide(): RideState {
    return betweenSteps(this.rideBefore, this.ride, this.leftoverSeconds / STEP_SECONDS);
  }

  private createBike(): BikeView {
    const bike = new BikeView(this.models, this.profile, false);
    this.stage.scene.add(bike.root);
    return bike;
  }

  /** `now` is when the browser began the frame, which is steadier than when this code gets its turn. */
  private frame(now: number): void {
    // The first frame can begin before the game was ready, and nothing moves in no time.
    if (now <= this.lastFrame) return;
    const frameSeconds = (now - this.lastFrame) / 1000;
    const seconds = Math.min(frameSeconds, MAX_CATCH_UP_SECONDS);
    this.lastFrame = now;

    if (this.isPlaying && this.screen !== "finish") this.readControls(seconds);
    if (this.screen !== "pause" && !this.isParked) this.advance(seconds);
    this.telemetry = this.readTelemetry();
    this.placeCamera(seconds);
    const { ride, bike, stage } = this;
    const camera = stage.camera.position;
    this.world.update({
      camera, drawDistance: stage.camera.far, rearWheel: bike.rearWheelPosition(this.rearWheel), s: ride.s, speed: this.screen === "pause" ? 0 : ride.speed,
      rubs: this.screen === "pause" ? [] : bike.rubsOf(poseOf(ride, this.input), this.telemetry, this.road),
    }, seconds);
    this.atmosphere.update(camera, bike.root.position, this.road.mistAt(ride.s), ride.s);
    for (const listener of this.frameListeners) listener(seconds, now);
    bike.showInMirrors(this.mirrors.update(bike.rearView));
    // After the listeners, which switch on the lights that the shaders are made for.
    this.warmUp();
    stage.render(frameSeconds, bike.root);
  }

  /**
   * Draws everything once before the rider sets off, and again when something arrives late, such as traffic.
   * Never on the road, where it would stop the picture itself.
   */
  private warmUp(): void {
    const { stage, bike } = this;
    const things = stage.scene.children.length;
    if (this.isPlaying || things === this.warmedThings) return;
    this.warmedThings = things;
    stage.warmUp(bike.root, () => this.mirrors.warmUp(stage.camera));
  }

  /** Before the first throttle the rider holds the brakes, so the bike does not roll down a slope. */
  private readControls(seconds: number): void {
    const asked = this.controls.read(seconds);
    if (this.isParked) {
      this.input = HANDS_OFF;
      return;
    }
    if (this.autopilotSpeed !== null) return;
    const isWaiting = this.rideSeconds === 0 && this.ride.speed === 0 && asked.throttle === 0 && !asked.isBackingUp;
    this.input = isWaiting ? { ...asked, frontBrake: 1, rearBrake: 1 } : asked;
  }

  private advance(seconds: number): void {
    const { tuning } = this.bikeSpec;
    const crashesBefore = this.ride.crashes;
    const autopilotSpeed = this.isPlaying ? this.autopilotSpeed : MENU_SPEED;
    this.leftoverSeconds += seconds;
    while (this.leftoverSeconds >= STEP_SECONDS) {
      if (this.screen === "finish") this.input = arrivalInput(this.ride, this.road, tuning, this.parkingSpot);
      else if (autopilotSpeed !== null) this.input = autopilotInput(this.ride, this.road, tuning, autopilotSpeed);
      this.rideBefore = this.ride;
      this.ride = step(this.ride, this.input, this.road, tuning);
      if (this.screen === "ride" && (this.rideSeconds > 0 || this.ride.speed !== 0)) this.rideSeconds += STEP_SECONDS;
      this.leftoverSeconds -= STEP_SECONDS;
    }
    if (this.screen === "ride" && this.ride.crashes > crashesBefore) this.events.emit("crash", undefined);
    if (!this.ride.finished) return;
    if (!this.isPlaying) this.ride = startingState(MENU_START);
    if (this.screen === "ride") this.show("finish");
  }

  private placeCamera(seconds: number): void {
    const { bike, road, rig, stage } = this;
    const pose = { ...poseOf(this.drawnRide, this.input), controls: this.telemetry };
    bike.update(pose, road, this.screen === "pause" ? 0 : seconds, stage.camera.position, this.solids);
    bike.showRider(!this.isParked);
    bike.root.updateWorldMatrix(true, true);
    bike.showFromCockpit(false);
    if (!this.cameraViews.some((view) => view(pose, seconds))) rig.follow(pose, road, seconds);
  }
}
