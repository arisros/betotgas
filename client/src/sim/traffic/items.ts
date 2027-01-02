import type { VehicleKind } from "./fleet";

/** What a rider can switch off, in the order of the switches. */
export const TRAFFIC_ITEMS = ["angkot", "truck", "motorbike", "bus", "suv", "convoy", "tofu", "putu"] as const;
export type TrafficItem = (typeof TRAFFIC_ITEMS)[number];

const ITEM_OF: Record<VehicleKind, TrafficItem> = {
  angkot: "angkot", truck: "truck", boxTruck: "truck", chickenTruck: "truck", pigPickup: "truck",
  motorbike: "motorbike", bus: "bus", suv: "suv", scooter: "convoy", tofuPickup: "tofu",
};

/** The items that stay away. Nothing in it means all the traffic. */
export type SwitchedOff = ReadonlySet<TrafficItem>;

export const isSwitchedOff = (off: SwitchedOff, kind: VehicleKind) => off.has(ITEM_OF[kind]);
