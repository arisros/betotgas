use std::{
    collections::{HashMap, VecDeque},
    convert::Infallible,
    net::IpAddr,
    path::Path,
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use axum::{
    Extension, Json, Router,
    extract::{Query, State},
    http::{HeaderValue, StatusCode, header},
    response::{
        IntoResponse, Response,
        sse::{Event as ServerEvent, KeepAlive, Sse},
    },
    routing::get,
};
use futures_util::{Stream, stream};
use serde::{Deserialize, Serialize};
use squadline::Call;
use tokio::{task::spawn_blocking, time::interval};

use crate::{
    SharedRooms,
    caller::{CallerDetails, CallerHeaders},
    history::{Entry, Event, History, PageKey},
    intruders::{Intruder, Intruders, Noted},
    limits::{Action, Caller, Limits},
    rooms::RoomOverview,
    store::{KeyHash, StoreResult},
    talks::{CallNumbers, Measured, Seat, Talker, VoiceOverview},
};

const MAX_VISITS: usize = 2000;
/// Phones on mobile data share addresses, so this cannot be a handful.
const MAX_VISITS_PER_ADDRESS: usize = 60;
const MAX_ERRORS_PER_VISIT: u32 = 5;
const EVENTS_SHOWN: usize = 100;
const VISITOR_NAME_BYTES: usize = 3;
const MAX_DETAIL_CHARS: usize = 200;
const LIVE_INTERVAL: Duration = Duration::from_secs(1);
const SIGN_OF_LIFE_SECONDS: u64 = 30;
const SAMPLE_SECONDS: u64 = 60;
const MAX_UTC_OFFSET_MINUTES: i32 = 14 * 60;
const PAGE_POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Ride {
    #[serde(skip)]
    pub number: u32,
    pub route: String,
    pub bike: String,
    pub room: Option<String>,
    pub started_at: i64,
    pub crashes: u32,
    pub has_finished: bool,
}

#[derive(Serialize)]
struct Visitor {
    name: String,
    #[serde(flatten)]
    caller: CallerDetails,
    /// The name and the body the rider chose. Empty until the first ride.
    rider: String,
    body: String,
    latency_ms: Option<u32>,
    #[serde(skip)]
    errors: u32,
    arrived_at: i64,
    ride: Option<Ride>,
    /// A phone that reconnects takes its visit over before the server notices the old connection died.
    #[serde(skip)]
    connection: u64,
}

#[derive(Serialize)]
struct Counts {
    in_menu: usize,
    alone: usize,
    in_rooms: usize,
}

#[derive(Serialize)]
struct Snapshot<'a> {
    now: i64,
    counts: Counts,
    rooms: Vec<RoomOverview>,
    visitors: Vec<&'a Visitor>,
    events: &'a VecDeque<Event>,
    intruders: Vec<&'a Intruder>,
    /// Missing when this server has no voice.
    voice: Option<VoiceOverview<'a>>,
}

#[derive(Default)]
struct Live {
    visitors: HashMap<PageKey, Visitor>,
    /// Newest first.
    events: VecDeque<Event>,
    intruders: Intruders,
    talkers: HashMap<Seat, Talker>,
    limits: Limits,
}

#[derive(Default)]
struct Shared {
    live: Mutex<Live>,
    history: Option<History>,
    caller_headers: CallerHeaders,
    connections: AtomicU64,
}

/// Who is playing right now, and what they did before. The default keeps no history.
#[derive(Clone, Default)]
pub struct Monitor(Arc<Shared>);

/// One open visit. Dropping it ends the visit, however the connection closed.
pub struct Visit {
    monitor: Monitor,
    page: PageKey,
    address: IpAddr,
    connection: u64,
}

impl Monitor {
    pub fn open(folder: Option<&Path>, caller_headers: CallerHeaders) -> StoreResult<Self> {
        let history = folder
            .map(|folder| History::open(folder, unix_seconds()))
            .transpose()?;
        let mut live = Live::default();
        if let Some(history) = &history {
            live.events = history.latest_events(EVENTS_SHOWN)?.into();
            live.intruders = Intruders::from_history(history.intruders()?);
        }
        let monitor = Self(Arc::new(Shared {
            live: Mutex::new(live),
            history,
            caller_headers,
            connections: AtomicU64::default(),
        }));
        // A server that restarts by itself crashed or got new code, and both are worth seeing.
        let started = Event {
            at: unix_seconds(),
            name: "restart".into(),
            ..Event::default()
        };
        monitor.announce(&mut monitor.live(), started);
        Ok(monitor)
    }

    pub fn caller_headers(&self) -> &CallerHeaders {
        &self.0.caller_headers
    }

    /// Returns `None` when this address opens too many visits, or the server has enough of them.
    pub fn visit(
        &self,
        page: PageKey,
        visitor: KeyHash,
        caller: CallerDetails,
        is_resumed: bool,
    ) -> Option<Visit> {
        let now = unix_seconds();
        let connection = self.0.connections.fetch_add(1, Ordering::Relaxed);
        let name: String = visitor[..VISITOR_NAME_BYTES]
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let mut live = self.live();
        let from = Caller::at(caller.address);
        let others = live.visitors.iter().filter(|(other, _)| **other != page);
        let from_same_address = others
            .filter(|(_, visitor)| Caller::at(visitor.caller.address) == from)
            .count();
        if !live.limits.allow(Action::Visit, from, Instant::now())
            || live.visitors.len() >= MAX_VISITS
            || from_same_address >= MAX_VISITS_PER_ADDRESS
        {
            return None;
        }
        let address = caller.address;
        let started = Entry::VisitStarted {
            page,
            visitor,
            device: caller.device,
            city: caller.city.clone(),
            country: caller.country.clone(),
            address: address.to_string(),
            at: now,
        };
        self.record(&mut live, address, started);
        let visitor = Visitor {
            name,
            caller,
            rider: String::new(),
            body: String::new(),
            latency_ms: None,
            errors: 0,
            arrived_at: live.visitors.get(&page).map_or(now, |old| old.arrived_at),
            ride: None,
            connection,
        };
        if !is_resumed {
            self.announce(&mut live, visitor.event("arrive", ""));
        }
        live.visitors.insert(page, visitor);
        Some(Visit {
            monitor: self.clone(),
            page,
            address,
            connection,
        })
    }

    pub fn report_rejected(&self, reason: &str, caller: &CallerDetails) {
        let mut live = self.live();
        let from = Caller::at(caller.address);
        if live.limits.allow(Action::Visit, from, Instant::now()) {
            self.announce(&mut live, stranger_event("reject", reason, caller));
        }
    }

    pub fn report_probe(&self, path: &str, caller: &CallerDetails) {
        self.note_intruder("probe", path, caller, |intruders, now| {
            intruders.probe(path, caller, now)
        });
    }

    pub fn report_unknown_page(&self, path: &str, caller: &CallerDetails) {
        self.note_intruder("probe", path, caller, |intruders, now| {
            intruders.unknown_page(path, caller, now)
        });
    }

    /// Returns the fake password for this address.
    pub fn hand_out_bait(&self, path: &str, caller: &CallerDetails) -> Option<String> {
        let intruder = self.note_intruder("bait", path, caller, |intruders, now| {
            intruders.take_bait(path, caller, now)
        });
        Some(intruder?.bait)
    }

    /// Nobody types this password by accident, so whoever sends it is breaking in.
    pub fn report_bait_used(&self, bait: &str, path: &str, caller: &CallerDetails) {
        self.note_intruder("attack", path, caller, |intruders, now| {
            intruders.use_bait(bait, path, caller, now)
        });
    }

    fn note_intruder(
        &self,
        event: &str,
        path: &str,
        caller: &CallerDetails,
        note: impl FnOnce(&mut Intruders, i64) -> Option<Noted<'_>>,
    ) -> Option<Intruder> {
        let mut live = self.live();
        let noted = note(&mut live.intruders, unix_seconds())?;
        let (intruder, is_news) = (noted.intruder.clone(), noted.is_news);
        self.write(Entry::Intruded(intruder.clone()));
        if is_news {
            let detail = match intruder.bait_given_to {
                Some(address) if event == "attack" => address.to_string(),
                _ => path.chars().take(MAX_DETAIL_CHARS).collect(),
            };
            self.announce(&mut live, stranger_event(event, &detail, caller));
        }
        Some(intruder)
    }

    pub async fn keep_history(self) {
        let mut ticks = interval(Duration::from_secs(SIGN_OF_LIFE_SECONDS));
        let mut elapsed = 0;
        loop {
            ticks.tick().await;
            let at = unix_seconds();
            self.write(Entry::StillRunning { at });
            if elapsed % SAMPLE_SECONDS == 0 {
                let Counts {
                    in_menu,
                    alone,
                    in_rooms,
                } = counts(&self.live().visitors);
                if in_menu + alone + in_rooms > 0 {
                    self.write(Entry::Sampled {
                        at,
                        in_menu,
                        alone,
                        in_rooms,
                    });
                }
            }
            elapsed += SIGN_OF_LIFE_SECONDS;
        }
    }

    /// Returns whether this seat is new. Call it before the phone joins, so that no event comes too early.
    pub fn expect_talker(&self, seat: Seat, talker: Talker) -> bool {
        self.live().talkers.insert(seat, talker).is_none()
    }

    pub fn forget_talker(&self, seat: &Seat) {
        self.live().talkers.remove(seat);
    }

    pub fn keep_talkers(&self, is_there: impl Fn(&Seat) -> bool) {
        self.live().talkers.retain(|seat, _| is_there(seat));
    }

    pub fn report_talk(&self, seat: &Seat, call: &Call) {
        let numbers = serde_json::to_string(&CallNumbers::from(call));
        self.announce_talk(seat, "voice", &numbers.unwrap_or_default());
    }

    pub fn report_failed_talk(&self, seat: &Seat) {
        self.announce_talk(seat, "voice_failed", "");
    }

    fn announce_talk(&self, seat: &Seat, name: &str, detail: &str) {
        let mut live = self.live();
        let Some(Talker { rider, caller }) = live.talkers.get(seat).cloned() else {
            return;
        };
        let event = Event {
            rider,
            ..stranger_event(name, detail, &caller)
        };
        self.announce(&mut live, event);
    }

    async fn snapshot_json(&self, rooms: &SharedRooms) -> String {
        let voice = rooms.lock().voice().cloned();
        let measured = match &voice {
            Some(voice) => Some(Measured::read(voice).await),
            None => None,
        };
        let rooms = rooms.lock().overview();
        let live = self.live();
        let mut visitors: Vec<_> = live.visitors.values().collect();
        visitors.sort_by_key(|visitor| (visitor.arrived_at, visitor.connection));
        serde_json::to_string(&Snapshot {
            now: unix_seconds(),
            counts: counts(&live.visitors),
            rooms,
            visitors,
            events: &live.events,
            intruders: live.intruders.shown(),
            voice: measured
                .as_ref()
                .map(|measured| measured.overview(&live.talkers)),
        })
        .expect("a snapshot always serializes")
    }

    fn announce(&self, live: &mut Live, event: Event) {
        live.events.push_front(event.clone());
        live.events.truncate(EVENTS_SHOWN);
        match event.address.parse() {
            Ok(address) => self.record(live, address, Entry::Happened(event)),
            Err(_) => self.write(Entry::Happened(event)),
        }
    }

    /// Each address has a daily share, so a flood from one cannot push out what others did.
    fn record(&self, live: &mut Live, address: IpAddr, entry: Entry) {
        let from = Caller::at(address);
        if live.limits.allow(Action::Record, from, Instant::now()) {
            self.write(entry);
        }
    }

    fn write(&self, entry: Entry) {
        if let Some(history) = &self.0.history {
            history.add(entry);
        }
    }

    fn live(&self) -> MutexGuard<'_, Live> {
        self.0.live.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Visitor {
    fn event(&self, name: &str, detail: &str) -> Event {
        Event {
            visitor: self.name.clone(),
            rider: self.rider.clone(),
            ..stranger_event(name, detail, &self.caller)
        }
    }
}

impl Visit {
    pub fn start_ride(&self, ride: Ride, rider: String, body: String, is_resumed: bool) {
        let detail = ride.route.clone();
        let entry = Entry::RideStarted {
            page: self.page,
            number: ride.number,
            route: ride.route.clone(),
            bike: ride.bike.clone(),
            is_in_room: ride.room.is_some(),
            at: ride.started_at,
        };
        self.change(|visitor| {
            visitor.ride = Some(ride);
            (visitor.rider, visitor.body) = (rider, body);
            (!is_resumed).then_some(("start", detail))
        });
        self.monitor.write(Entry::RideEnded {
            page: self.page,
            at: unix_seconds(),
        });
        self.monitor
            .record(&mut self.monitor.live(), self.address, entry);
    }

    pub fn crash(&self) {
        self.change(|visitor| {
            let ride = visitor.ride.as_mut()?;
            ride.crashes += 1;
            Some(("crash", ride.route.clone()))
        });
    }

    pub fn measure_latency(&self, milliseconds: u32) {
        self.change(|visitor| {
            visitor.latency_ms = Some(milliseconds);
            None
        });
    }

    /// Something in the game broke on this phone.
    pub fn report_error(&self, message: &str) {
        let message = message.chars().filter(|letter| !letter.is_control());
        let message: String = message.take(MAX_DETAIL_CHARS).collect();
        self.change(|visitor| {
            visitor.errors += 1;
            (visitor.errors <= MAX_ERRORS_PER_VISIT).then_some(("error", message))
        });
    }

    pub fn finish(&self) {
        self.change(|visitor| {
            let ride = visitor.ride.as_mut()?;
            ride.has_finished = true;
            Some(("finish", ride.route.clone()))
        });
    }

    pub fn return_to_menu(&self) {
        self.change(|visitor| Some(("menu", visitor.ride.take()?.route)));
        self.monitor.write(Entry::RideEnded {
            page: self.page,
            at: unix_seconds(),
        });
    }

    fn change(&self, work: impl FnOnce(&mut Visitor) -> Option<(&'static str, String)>) {
        let mut live = self.monitor.live();
        let Some(visitor) = live
            .visitors
            .get_mut(&self.page)
            .filter(|visitor| visitor.connection == self.connection)
        else {
            return;
        };
        if let Some((name, detail)) = work(visitor) {
            let event = visitor.event(name, &detail);
            self.monitor.announce(&mut live, event);
        }
    }
}

impl Drop for Visit {
    fn drop(&mut self) {
        let mut live = self.monitor.live();
        let is_current = live
            .visitors
            .get(&self.page)
            .is_some_and(|visitor| visitor.connection == self.connection);
        let Some(visitor) = is_current
            .then(|| live.visitors.remove(&self.page))
            .flatten()
        else {
            return;
        };
        let at = unix_seconds();
        self.monitor.write(Entry::RideEnded {
            page: self.page,
            at,
        });
        self.monitor.write(Entry::VisitEnded {
            page: self.page,
            at,
        });
        let route = visitor.ride.as_ref().map_or("", |ride| &ride.route);
        self.monitor
            .announce(&mut live, visitor.event("leave", route));
    }
}

fn stranger_event(name: &str, detail: &str, caller: &CallerDetails) -> Event {
    Event {
        at: unix_seconds(),
        name: name.into(),
        detail: detail.into(),
        device: caller.device.into(),
        city: caller.city.clone(),
        address: caller.address.to_string(),
        ..Event::default()
    }
}

fn counts(visitors: &HashMap<PageKey, Visitor>) -> Counts {
    let mut counts = Counts {
        in_menu: 0,
        alone: 0,
        in_rooms: 0,
    };
    for visitor in visitors.values() {
        *match &visitor.ride {
            None => &mut counts.in_menu,
            Some(Ride { room: None, .. }) => &mut counts.alone,
            Some(_) => &mut counts.in_rooms,
        } += 1;
    }
    counts
}

pub fn unix_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs() as i64)
}

/// The page shows addresses of players and has no login, so serve it on a private address only.
pub fn monitor_page(monitor: Monitor, rooms: SharedRooms) -> Router {
    Router::new()
        .route(
            "/",
            get(|| async {
                (
                    [(
                        header::CONTENT_SECURITY_POLICY,
                        HeaderValue::from_static(PAGE_POLICY),
                    )],
                    asset("text/html", include_str!("monitor/page.html")),
                )
            }),
        )
        .route(
            "/page.css",
            get(|| async { asset("text/css", include_str!("monitor/page.css")) }),
        )
        .route(
            "/page.js",
            get(|| async { asset("text/javascript", include_str!("monitor/page.js")) }),
        )
        .route("/live", get(live))
        .route("/report", get(report))
        .route("/tried-paths", get(tried_paths))
        .layer(Extension(rooms))
        .with_state(monitor)
}

fn asset(content_type: &'static str, body: &'static str) -> impl IntoResponse {
    (
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "no-cache"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        body,
    )
}

async fn live(
    State(monitor): State<Monitor>,
    Extension(rooms): Extension<SharedRooms>,
) -> Sse<impl Stream<Item = Result<ServerEvent, Infallible>>> {
    let updates = stream::unfold(interval(LIVE_INTERVAL), move |mut ticks| {
        let (monitor, rooms) = (monitor.clone(), rooms.clone());
        async move {
            ticks.tick().await;
            let update = ServerEvent::default().data(monitor.snapshot_json(&rooms).await);
            Some((Ok(update), ticks))
        }
    });
    Sse::new(updates).keep_alive(KeepAlive::default())
}

#[derive(Deserialize)]
struct ReportQuery {
    #[serde(default)]
    utc_offset_minutes: i32,
}

async fn report(State(monitor): State<Monitor>, Query(query): Query<ReportQuery>) -> Response {
    let offset = query
        .utc_offset_minutes
        .clamp(-MAX_UTC_OFFSET_MINUTES, MAX_UTC_OFFSET_MINUTES);
    answer_from_history(monitor, move |history| {
        history.report(unix_seconds(), offset)
    })
    .await
}

#[derive(Deserialize)]
struct TriedPathsQuery {
    address: IpAddr,
}

async fn tried_paths(
    State(monitor): State<Monitor>,
    Query(query): Query<TriedPathsQuery>,
) -> Response {
    answer_from_history(monitor, move |history| history.tried_paths(query.address)).await
}

async fn answer_from_history<T: Serialize + Send + 'static>(
    monitor: Monitor,
    read: impl FnOnce(&History) -> StoreResult<T> + Send + 'static,
) -> Response {
    let answer = spawn_blocking(move || {
        let history = monitor.0.history.as_ref()?;
        Some(read(history).map_err(|error| error.to_string()))
    });
    match answer.await {
        Ok(Some(Ok(answer))) => Json(answer).into_response(),
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Ok(Some(Err(error))) => {
            eprintln!("reading the history failed: {error}");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_flood_from_one_address_leaves_room_for_the_others() {
        let folder = tempfile::tempdir().unwrap();
        let monitor = Monitor::open(Some(folder.path()), CallerHeaders::default()).unwrap();
        let caller = |address: &str| CallerDetails {
            address: address.parse().unwrap(),
            device: "Other",
            city: String::new(),
            country: String::new(),
        };
        let (flood, player) = (caller("203.0.113.7"), caller("203.0.113.8"));
        let from = Caller::at(flood.address);
        while monitor
            .live()
            .limits
            .allow(Action::Record, from, Instant::now())
        {}
        for (page, caller) in [(1, flood), (2, player)] {
            let visit = monitor.visit([page; 16], [page; 32], caller, false);
            visit.expect("both are still shown live");
        }
        let history = monitor.0.history.as_ref().unwrap();
        for _ in 0..200 {
            let newest = history.latest_events(1).unwrap();
            if newest.first().is_some_and(|event| event.name == "leave") {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let kept = history.latest_events(10).unwrap();
        let addresses: Vec<_> = kept.iter().map(|event| &*event.address).collect();
        assert_eq!(addresses, ["203.0.113.8", "203.0.113.8", ""]);
    }
}
