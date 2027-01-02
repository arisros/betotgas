import { BufferAttribute, Mesh, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { RouteSpec } from "../sim/road/route";
import { BUILDINGS } from "./buildings";
import { Looks, type Look } from "./looks";
import { STALLS } from "./stalls";
import gapuraUrl from "./models/gapura.glb?url";
import arrivalGateUrl from "./models/gapura_tiba.glb?url";
import clotheslineUrl from "./models/jemuran.glb?url";
import riderUrl from "./models/pengendara.glb?url";
import guardPostUrl from "./models/pos_ronda.glb?url";
import signUrl from "./models/rambu.glb?url";
import glodokanUrl from "./models/glodokan.glb?url";
import palmUrl from "./models/palem_raja.glb?url";
import pineUrl from "./models/pinus.glb?url";
import smallTreeUrl from "./models/pohon_kecil.glb?url";
import shadeTreeUrl from "./models/pohon_rimbun.glb?url";
import rainTreeUrl from "./models/trembesi.glb?url";
import houseUrl from "./models/rumah.glb?url";
import hutUrl from "./models/saung.glb?url";
import warungUrl from "./models/warung.glb?url";

const SHARED_MODEL_COUNT = 9;
/** The trees of Kota Batu, which only its route needs. */
const TOWN_TREES = new Map([
  ["glodokan", glodokanUrl], ["palem_raja", palmUrl], ["pinus", pineUrl], ["pohon_kecil", smallTreeUrl],
  ["pohon_rimbun", shadeTreeUrl], ["trembesi", rainTreeUrl],
]);
/** The bike and clothes count as this many shared models, which is near their size. */
const LOOK_WEIGHT = 8;

export interface Models extends Pick<Looks, "bikes" | "wardrobe"> {
  /** Downloads the bikes and clothes that are not here yet. */
  looks: Looks;
  parkedBikes: readonly Object3D[];
  /** Legs and boots. The clothes add the rest, and may replace parts of it. */
  rider: Object3D;
  warung: Object3D;
  gate: Object3D;
  arrivalGate: Object3D;
  curveSign: Object3D;
  house: Object3D;
  guardPost: Object3D;
  hut: Object3D;
  clothesline: Object3D;
  /** The large buildings of this route, by the names it uses. */
  buildings: ReadonlyMap<string, Object3D>;
  /** The stalls of this route that are not a warung, by the names it uses. */
  stalls: ReadonlyMap<string, Object3D>;
  /** The kinds of tree of the town, when this route has one. */
  trees?: ReadonlyMap<string, Object3D>;
}

/** Bikes arrive with small normals, which cannot be merged with the parts that the game makes itself. */
function unpackNormals(model: Object3D): void {
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const normal = node.geometry.getAttribute("normal");
    if (!normal?.normalized) return;
    const floats = Float32Array.from({ length: normal.count * 3 }, (_, part) => normal.getComponent(Math.floor(part / 3), part % 3));
    node.geometry.setAttribute("normal", new BufferAttribute(floats, 3));
  });
}

/** Only what this route and this rider need. Without a rider it loads every bike and all clothes. */
export async function loadModels(onProgress: (share: number) => void, route?: RouteSpec, look?: Look): Promise<Models> {
  const loader = new GLTFLoader();
  const buildingUrls = new Map((route?.buildings ?? []).map(({ model }) => [model, BUILDINGS.get(model)!]));
  const stallUrls = new Map((route?.stops ?? []).flatMap(({ stall }) => (stall ? [[stall, STALLS.get(stall)!] as const] : [])));
  const treeUrls = !route || route.id === "batu" ? TOWN_TREES : new Map<string, string>();
  const sceneryCount = SHARED_MODEL_COUNT + buildingUrls.size + stallUrls.size + treeUrls.size;
  let loadedScenery = 0;
  let lookShare = 0;
  const report = () => onProgress((loadedScenery + lookShare * LOOK_WEIGHT) / (sceneryCount + LOOK_WEIGHT));
  const load = async (url: string): Promise<Object3D> => {
    const { scene } = await loader.loadAsync(url);
    loadedScenery++;
    report();
    return scene;
  };
  const looks =new Looks(async (url, onShare) => {
    const { scene } = await loader.loadAsync(url, ({ loaded, total }) => onShare(total > 0 ? loaded / total : 0));
    unpackNormals(scene);
    return scene;
  });
  const loadByName = async (urls: ReadonlyMap<string, string>) =>
    new Map(await Promise.all([...urls].map(async ([name, url]) => [name, await load(url)] as const)));
  const loadLook = async () => {
    await (look ? looks.add(look, (share) => {
      lookShare = share;
      report();
    }) : looks.addEverything());
    lookShare = 1;
    report();
  };
  const [parkedBikes, rider, warung, gate, arrivalGate, curveSign, house, guardPost, hut, clothesline, buildings, stalls, trees] = await Promise.all([
    looks.loadParkedBikes(), load(riderUrl), load(warungUrl), load(gapuraUrl), load(arrivalGateUrl), load(signUrl),
    load(houseUrl), load(guardPostUrl), load(hutUrl), load(clotheslineUrl), loadByName(buildingUrls),
    loadByName(stallUrls), loadByName(treeUrls), loadLook(),
  ]);
  return {
    looks, bikes: looks.bikes, wardrobe: looks.wardrobe, parkedBikes, rider,
    warung, gate, arrivalGate, curveSign, house, guardPost, hut, clothesline, buildings, stalls, trees,
  };
}
