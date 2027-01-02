mod caller;
mod history;
mod honeypot;
mod intruders;
mod limits;
mod monitor;
mod progress;
mod protocol;
mod rooms;
mod socket;
mod store;
mod talks;
mod visit;
mod voice;

use std::{
    path::Path,
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};

use axum::{
    Extension, Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderName, HeaderValue, header},
    middleware::from_fn,
    routing::{get, post},
};
pub use caller::CallerHeaders;
pub use monitor::{Monitor, monitor_page};
pub use progress::ProgressApi;
use rooms::Rooms;
pub use store::{StoreResult, restore};
pub use talks::watch_voice;
use tokio::time::MissedTickBehavior;
use tower::ServiceExt;
use tower_http::{
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};
pub use voice::{carry_rides, open_voice};

const SNAPSHOT_INTERVAL: Duration = Duration::from_millis(100);
const ONE_YEAR_CACHE: &str = "public, max-age=31536000, immutable";

#[derive(Clone, Default)]
pub struct SharedRooms(Arc<Mutex<Rooms>>);

impl SharedRooms {
    /// Riders of a room can also talk to each other.
    #[must_use]
    pub fn with_voice(voice: squadline::Voice) -> Self {
        Self(Arc::new(Mutex::new(Rooms::with_voice(voice))))
    }

    fn lock(&self) -> MutexGuard<'_, Rooms> {
        self.0.lock().expect("no code panics while holding rooms")
    }
}

pub fn app(
    client_dir: &Path,
    rooms: SharedRooms,
    progress: ProgressApi,
    monitor: Monitor,
) -> Router {
    let is_storing = progress.is_storing();
    let hashed_assets = Router::new()
        .fallback_service(ServeDir::new(client_dir.join("assets")))
        .layer(static_header(header::CACHE_CONTROL, ONE_YEAR_CACHE));
    let start_page = ServeFile::new(client_dir.join("index.html"));
    let unknown_page = ServiceExt::<Request>::map_response(start_page, |mut response| {
        response.extensions_mut().insert(honeypot::UnknownPage);
        response
    });
    let pages = ServeDir::new(client_dir).fallback(unknown_page);

    Router::new()
        .route(
            "/healthz",
            get(move |rooms: State<SharedRooms>| health(rooms, is_storing)),
        )
        .route("/ws/visit", get(visit::open))
        .route("/ws/{code}", get(socket::open))
        .route(
            "/api/voice",
            post(voice::join).layer(DefaultBodyLimit::max(voice::MAX_OFFER_BYTES)),
        )
        .route(
            "/api/ride",
            post(voice::join_ride_lane).layer(DefaultBodyLimit::max(voice::MAX_OFFER_BYTES)),
        )
        .nest("/api", progress::routes(progress))
        .nest("/assets", hashed_assets)
        .fallback_service(pages)
        .layer(from_fn(honeypot::watch))
        .layer(Extension(monitor))
        .layer(static_header(header::CACHE_CONTROL, "no-cache"))
        .layer(static_header(header::X_CONTENT_TYPE_OPTIONS, "nosniff"))
        .layer(static_header(
            header::REFERRER_POLICY,
            "strict-origin-when-cross-origin",
        ))
        .layer(static_header(
            HeaderName::from_static("x-robots-tag"),
            "noindex",
        ))
        .with_state(rooms)
}

fn static_header(name: HeaderName, value: &'static str) -> SetResponseHeaderLayer<HeaderValue> {
    SetResponseHeaderLayer::if_not_present(name, HeaderValue::from_static(value))
}

async fn health(State(rooms): State<SharedRooms>, is_storing: bool) -> Json<serde_json::Value> {
    let (rooms, players) = rooms.lock().counts();
    Json(serde_json::json!({ "rooms": rooms, "players": players, "storage": is_storing }))
}

pub async fn send_snapshots(rooms: SharedRooms) {
    let started = Instant::now();
    let mut ticks = tokio::time::interval(SNAPSHOT_INTERVAL);
    ticks.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        ticks.tick().await;
        let mut rooms = rooms.lock();
        rooms.settle_leads(Instant::now());
        rooms.broadcast_snapshots(started.elapsed().as_millis() as u32);
    }
}
