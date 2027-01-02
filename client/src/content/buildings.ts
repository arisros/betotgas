const files = import.meta.glob<string>("./models/{masjid,gerbang,huruf,tugu,pos_polisi,resto,bukit,jembatan,warpat,rumah,toko}*.glb", {
  eager: true, query: "?url", import: "default",
});

/** Addresses of the large buildings, by file name. A route loads only its own. */
export const BUILDINGS: ReadonlyMap<string, string> =
  new Map(Object.entries(files).map(([path, url]) => [path.slice("./models/".length, -".glb".length), url]));
