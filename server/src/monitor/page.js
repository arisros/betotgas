const REPORT_INTERVAL_MS = 60_000;
const SILENCE_MS = 5000;
const HOURS_SHOWN = 48;
const HOUR_SECONDS = 3600;

const EVENT_TEXT = {
  arrive: () => "buka game",
  start: (route) => `mulai ride di ${route}`,
  crash: (route) => `jatuh di ${route}`,
  finish: (route) => `sampai finish ${route}`,
  menu: (route) => `balik ke menu dari ${route}`,
  leave: (route) => (route ? `keluar pas ride di ${route}` : "keluar"),
  reject: (reason) => `gagal masuk room (${{ full: "penuh", version: "versi lama" }[reason] ?? "data ditolak"})`,
  error: (message) => `kena error: ${message}`,
  probe: (path) => `ngintip ${path}`,
  bait: (path) => `ngambil password umpan dari ${path}`,
  attack: (address) => `PAKAI password umpan yang dikasih ke ${address}`,
  voice: (call) => callText(JSON.parse(call)),
  voice_failed: () => "gagal nyambung ke obrolan",
};
const TROUBLE = new Set(["reject", "error", "probe", "bait", "attack", "voice_failed"]);
const BODIES = { male: "Cowok", female: "Cewek" };

const find = (id) => document.getElementById(id);
const clock = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const moment = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Everything shown came from a phone, so it only ever becomes text. */
function element(tag, text = "", className = "") {
  const made = document.createElement(tag);
  made.textContent = text;
  if (className) made.className = className;
  return made;
}

function row(...cells) {
  const made = element("tr");
  made.append(...cells.map((cell) => element("td", String(cell))));
  return made;
}

function fill(id, items) {
  find(id).replaceChildren(...items);
}

function duration(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)} j ${minutes % 60} m`;
  return minutes > 0 ? `${minutes} m ${Math.floor(seconds % 60)} d` : `${Math.floor(seconds)} d`;
}

const placeOf = ({ city, country }) => [city, country].filter(Boolean).join(", ");

function visitorRow({ name, rider, body, latency_ms, address, device, arrived_at, ride, ...place }, now) {
  const mode = ride ? (ride.room ? `Room ${ride.room}` : "Solo") : "Menu";
  return row(
    rider || name,
    BODIES[body] ?? body,
    ride?.has_finished ? `${mode}, finish` : mode,
    ride?.route ?? "",
    ride?.bike ?? "",
    duration(Math.max(0, now - (ride?.started_at ?? arrived_at))),
    ride ? ride.crashes : "",
    latency_ms === null ? "" : `${latency_ms} ms`,
    device,
    placeOf(place),
    address,
  );
}

const measured = (value, unit) => (value === null ? "" : `${value}${unit}`);

function callText({ transport, seconds, spoken_seconds, delay_ms, lost_from, lost_to }) {
  const parts = [
    `selesai ngobrol ${duration(seconds)}${transport ? ` lewat ${transport}` : ""}`,
    `ngomong ${duration(spoken_seconds)}`,
    delay_ms !== null && `delay ${delay_ms} ms`,
    lost_from !== null && `hilang dari dia ${lost_from}%`,
    lost_to !== null && `hilang ke dia ${lost_to}%`,
  ];
  return parts.filter(Boolean).join(", ");
}

function talkRow({ rider, room, transport, seconds, spoken_seconds, is_speaking, delay_ms, lost_from, lost_to, device, ...place }) {
  const made = row(
    rider,
    room,
    seconds === null ? "Lagi nyoba" : duration(seconds),
    is_speaking ? `${duration(spoken_seconds)}, lagi ngomong` : duration(spoken_seconds),
    transport ?? "",
    measured(delay_ms, " ms"),
    measured(lost_from, "%"),
    measured(lost_to, "%"),
    device,
    placeOf(place),
  );
  if (is_speaking) made.className = "is-speaking";
  return made;
}

let voiceBefore = null;
function showVoice(voice) {
  fill("talks", voice?.talks.map(talkRow) ?? []);
  const at = performance.now();
  const bytes = voice ? voice.bytes_in + voice.bytes_out : 0;
  const rate = voiceBefore ? Math.max(0, ((bytes - voiceBefore.bytes) * 8) / (at - voiceBefore.at)) : 0;
  voiceBefore = { at, bytes };
  const total = `${voice?.talks.length} orang, ${Math.round(rate)} kbit/s, ${voice?.dropped} paket dibuang.`;
  find("voice-total").textContent = !voice ? "Server ini nggak punya obrolan." : voice.talks.length ? total : "Belum ada yang ngobrol.";
}

function intruderRow({ address, hits, last_path, last_at, device, took_bait, used_bait, bait_given_to, ...place }) {
  const doing = used_bait ? `Pakai umpan (dari ${bait_given_to})` : took_bait ? "Ngambil umpan" : "Ngintip";
  const made = row("", doing, hits, last_path, moment.format(last_at * 1000), placeOf(place), device);
  const opener = element("button", address);
  opener.type = "button";
  opener.title = "Lihat semua path yang dicoba";
  opener.addEventListener("click", () => showTriedPaths(address, hits));
  made.firstChild.append(opener);
  if (used_bait) made.className = "is-attack";
  return made;
}

function showIntruders(intruders) {
  find("no-intruders").hidden = intruders.length > 0;
  const newest = JSON.stringify(intruders);
  if (find("intruders").dataset.newest === newest) return;
  find("intruders").dataset.newest = newest;
  fill("intruders", intruders.map(intruderRow));
}

let openedAddress = null;
async function showTriedPaths(address, hits) {
  openedAddress = address;
  const message = find("tried-message");
  find("tried-address").textContent = address;
  message.textContent = "Memuat";
  fill("tried-paths", []);
  if (!find("tried").open) find("tried").showModal();
  const response = await fetch(`tried-paths?address=${encodeURIComponent(address)}`).catch(() => null);
  const paths = response?.ok ? await response.json().catch(() => null) : null;
  if (openedAddress !== address) return;
  if (!paths) {
    message.textContent = response?.status === 404 ? "Server ini nggak nyimpen riwayat." : "Gagal dimuat, coba buka lagi.";
    return;
  }
  const unlisted = hits - paths.reduce((sum, path) => sum + path.hits, 0);
  message.textContent = `${paths.length} path.${unlisted > 0 ? ` ${unlisted} hit lain nggak kecatat path-nya.` : ""}`;
  fill("tried-paths", paths.map(({ path, hits: tries, first_at, last_at }) =>
    row(path, tries, moment.format(first_at * 1000), moment.format(last_at * 1000))));
}

function roomItem({ code, route, riders }) {
  const item = element("li");
  const names = riders.map(({ name, bike }) => `${name} (${bike})`).join(", ");
  item.append(element("span", code, "code"), element("span", route), element("span", `${riders.length} orang`), element("span", names, "riders"));
  return item;
}

function eventItem({ at, name, detail, visitor, rider, device, city, address }) {
  const item = element("li");
  const text = element("p", "", TROUBLE.has(name) ? "is-trouble" : "");
  const who = rider || visitor || address;
  text.append(
    name === "restart" ? "Server nyala lagi" : `${who} ${EVENT_TEXT[name]?.(detail) ?? name} `,
    element("span", [device, city].filter(Boolean).join(", "), "who"),
  );
  item.append(element("time", clock.format(at * 1000)), text);
  return item;
}

function showLive({ now, counts, rooms, visitors, events, intruders, voice }) {
  showVoice(voice);
  // A phone with an older version of the game rides in a room without reporting a visit.
  const inRooms = Math.max(counts.in_rooms, rooms.reduce((sum, { riders }) => sum + riders.length, 0));
  find("playing").textContent = counts.alone + inRooms;
  find("alone").textContent = counts.alone;
  find("in-rooms").textContent = inRooms;
  find("room-count").textContent = rooms.length;
  find("in-menu").textContent = counts.in_menu;
  fill("visitors", visitors.map((visitor) => visitorRow(visitor, now)));
  fill("rooms", rooms.map(roomItem));
  showIntruders(intruders);
  find("no-visitors").hidden = visitors.length > 0;
  find("no-rooms").hidden = rooms.length > 0;
  find("no-events").hidden = events.length > 0;
  const newest = JSON.stringify([events.length, events[0]]);
  if (find("events").dataset.newest === newest) return;
  find("events").dataset.newest = newest;
  fill("events", events.map(eventItem));
}

function showRanking(id, ranked) {
  const most = Math.max(1, ...ranked.map(({ count }) => count));
  fill(id, ranked.map(({ name, count }) => {
    const item = element("li");
    const bar = element("i");
    bar.style.width = `${(count / most) * 100}%`;
    item.append(bar, element("span", name), element("span", String(count)));
    return item;
  }));
}

function showHours(hours) {
  const peaks = new Map(hours.map(({ starts_at, peak }) => [starts_at, peak]));
  const thisHour = Math.floor(Date.now() / 1000 / HOUR_SECONDS) * HOUR_SECONDS;
  const most = Math.max(1, ...peaks.values());
  fill("hours", Array.from({ length: HOURS_SHOWN }, (_, index) => {
    const startsAt = thisHour - (HOURS_SHOWN - 1 - index) * HOUR_SECONDS;
    const peak = peaks.get(startsAt) ?? 0;
    const bar = element("i", "", peak > 0 ? "is-used" : "");
    bar.style.height = `${(peak / most) * 100}%`;
    bar.title = `${clock.format(startsAt * 1000).slice(0, 5)}: ${peak} orang`;
    return bar;
  }));
  find("hours-scale").textContent = peaks.size > 0 ? `Paling ramai ${most} orang.` : "Belum ada data.";
}

async function showReport() {
  const response = await fetch(`report?utc_offset_minutes=${-new Date().getTimezoneOffset()}`).catch(() => null);
  const message = find("history-message");
  const isOff = response?.status === 404;
  for (const section of document.querySelectorAll(".history")) section.hidden = isOff;
  message.hidden = response?.ok === true;
  message.textContent = isOff ? "Server ini nggak nyimpen riwayat." : "Riwayat gagal dimuat, dicoba lagi sebentar.";
  if (!response?.ok) return;
  const { days, hours, routes, bikes, devices, cities } = await response.json();
  showHours(hours);
  fill("days", days.toReversed().map(({ day, riders, rides, rides_in_rooms, mean_ride_seconds, peak }) =>
    row(weekday.format(new Date(day)), riders, rides, rides_in_rooms, duration(mean_ride_seconds), peak)));
  showRanking("routes", routes);
  showRanking("bikes", bikes);
  showRanking("devices", devices);
  showRanking("cities", cities);
}

let lastUpdate = 0;
function showConnection() {
  const isLive = Date.now() - lastUpdate < SILENCE_MS;
  find("connection").textContent = isLive ? "Live" : "Putus, nyoba lagi";
  find("connection").classList.toggle("is-lost", !isLive);
}

const updates = new EventSource("live");
updates.onmessage = ({ data }) => {
  lastUpdate = Date.now();
  showLive(JSON.parse(data));
  showConnection();
};
updates.onerror = () => {
  // A browser gives up for good when a proxy answers with an error page, such as during a deploy.
  if (updates.readyState === EventSource.CLOSED) setTimeout(() => location.reload(), SILENCE_MS);
};
setInterval(showConnection, 1000);
setInterval(showReport, REPORT_INTERVAL_MS);
showReport();
