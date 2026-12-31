import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { expect, test } from "vitest";
import { BIKES } from "../content/catalog";
import { restingRider } from "./contacts";
import { Pedals } from "./pedals";

const files = import.meta.glob<string>("../content/models/sepeda.glb", { query: "?url&inline", import: "default" });
const { fit, sound } = BIKES.get("sepeda");
const FRAME = 1 / 60;

async function bicycle() {
  const inlined = await files["../content/models/sepeda.glb"]!();
  const bytes = Uint8Array.from(atob(inlined.split(",")[1]!), (letter) => letter.charCodeAt(0));
  const bike = (await new GLTFLoader().parseAsync(bytes.buffer, "")).scene;
  // The models face the other way, and the game turns them around.
  bike.rotation.y = Math.PI;
  const pedals = new Pedals(bike, fit.pedals!, sound);
  const rider = restingRider(fit);
  const ride = (seconds: number, speed: number, isPedalling: boolean) => {
    for (let time = 0; time < seconds; time += FRAME) pedals.turn(speed, isPedalling, 0.5, FRAME);
    pedals.carryFeet(rider);
    return rider.rightFoot.clone();
  };
  return { bike, rider, ride };
}

test("the feet stay on the pedals of the model all the way round", async () => {
  const { bike, rider, ride } = await bicycle();
  const heights: number[] = [];
  for (let count = 0; count < 40; count++) {
    ride(FRAME * 2, 8, true);
    bike.updateMatrixWorld(true);
    for (const [name, foot] of [["pedal_right", rider.rightFoot], ["pedal_left", rider.leftFoot]] as const) {
      const pedal = bike.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
      expect(foot.x).toBeCloseTo(pedal.x, 2);
      expect(Math.abs(foot.y - pedal.y)).toBeLessThan(0.03);
      expect(foot.z - pedal.z).toBeCloseTo(0.115, 2);
    }
    heights.push(rider.rightFoot.y);
  }
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.29);
});

test("the cranks rest while the bicycle rolls or stands still", async () => {
  const { ride } = await bicycle();
  ride(1, 8, true);
  for (const [speed, isPedalling] of [[8, false], [0, true]] as const) {
    const settled = ride(2, speed, isPedalling);
    expect(ride(1, speed, isPedalling).distanceTo(settled)).toBeLessThan(0.001);
  }
});
