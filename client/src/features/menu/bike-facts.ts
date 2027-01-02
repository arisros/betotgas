import { BIKES, type BikeSpec } from "../../content/catalog";
import { build, find } from "../../game/shell";
import { performanceOf } from "../../sim/ride/performance";

export interface BikeFact {
  label: string;
  value: string;
}

const withComma = (value: number) => value.toFixed(1).replace(".", ",");

/** What a rider wants to know before they pick a bike. */
export function bikeFacts({ sound, tuning }: BikeSpec): BikeFact[] {
  const { topSpeed, secondsToHundred } = performanceOf(tuning);
  const engine = sound.isPedalled ? "Kaki lo" : sound.isElectric ? "Listrik" : `${sound.cubicCentimetres} cc`;
  const facts = [
    { label: "Mesin", value: engine },
    { label: "Mentok", value: `${Math.round(topSpeed * 3.6)} km/h` },
  ];
  if (secondsToHundred !== null) facts.push({ label: "0 ke 100", value: `${withComma(secondsToHundred)} detik` });
  return facts;
}

export function createBikeNote() {
  const element = build(`<div id="bike-note"><h3></h3><dl></dl></div>`);
  return {
    element,
    show(id: string) {
      const bike = BIKES.get(id);
      find(element, "h3").textContent = bike.name;
      find(element, "dl").replaceChildren(...bikeFacts(bike).map(({ label, value }) => {
        const fact = build(`<div><dt></dt><dd></dd></div>`);
        find(fact, "dt").textContent = label;
        find(fact, "dd").textContent = value;
        return fact;
      }));
    },
  };
}
