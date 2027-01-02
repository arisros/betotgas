use std::{
    path::Path,
    sync::{Arc, Mutex, PoisonError},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, FromRequestParts, State},
    http::{HeaderName, StatusCode, header, request::Parts},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use tokio::{task::spawn_blocking, time::interval};

use crate::{
    caller::{client_address, peer_of},
    limits::{Action, Caller, Limits},
    store::{KeyHash, Progress, SaveOutcome, Store, StoreResult, TRANSFER_SECONDS, hash},
};

const MAX_BODY_BYTES: usize = 16 * 1024;
const MAINTENANCE_INTERVAL: Duration = Duration::from_secs(3600);

/// The default has no storage. The game still runs, and every call answers 503.
#[derive(Clone, Default)]
pub struct ProgressApi {
    store: Option<Arc<Mutex<Store>>>,
    limits: Arc<Mutex<Limits>>,
    client_ip_header: Option<HeaderName>,
}

enum ApiError {
    StorageOff,
    BadKey,
    UnknownRider,
    BadCode,
    TooMany,
    Conflict(Progress),
    Internal,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, error) = match self {
            Self::StorageOff => (StatusCode::SERVICE_UNAVAILABLE, "storage_off"),
            Self::BadKey => (StatusCode::UNAUTHORIZED, "bad_key"),
            Self::UnknownRider => (StatusCode::NOT_FOUND, "unknown_rider"),
            Self::BadCode => (StatusCode::NOT_FOUND, "bad_code"),
            Self::TooMany => (StatusCode::TOO_MANY_REQUESTS, "too_many"),
            Self::Internal => (StatusCode::INTERNAL_SERVER_ERROR, "internal"),
            Self::Conflict(current) => {
                return match progress_json(current) {
                    Ok(Json(body)) => (StatusCode::CONFLICT, Json(body)).into_response(),
                    Err(error) => error.into_response(),
                };
            }
        };
        (status, Json(json!({ "error": error }))).into_response()
    }
}

#[derive(Deserialize)]
struct SaveRequest {
    revision: u32,
    progress: Map<String, Value>,
}

#[derive(Deserialize)]
struct ClaimRequest {
    code: String,
}

/// A caller that sent a well formed key and is within the request limit.
struct Rider {
    key: KeyHash,
    address: Caller,
}

impl FromRequestParts<ProgressApi> for Rider {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, api: &ProgressApi) -> Result<Self, ApiError> {
        if !api.is_storing() {
            return Err(ApiError::StorageOff);
        }
        let address = Caller::at(client_address(
            &parts.headers,
            api.client_ip_header.as_ref(),
            peer_of(parts),
        ));
        api.limit(Action::Request, address)?;
        let key = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "))
            .filter(|key| {
                key.len() == 64 && key.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
            })
            .ok_or(ApiError::BadKey)?;
        Ok(Self {
            key: hash(key.as_bytes()),
            address,
        })
    }
}

impl ProgressApi {
    /// `client_ip_header` is set by a proxy in front. Without one, leave it out, since anyone can send it.
    pub fn open(folder: &Path, client_ip_header: Option<HeaderName>) -> StoreResult<Self> {
        Ok(Self {
            store: Some(Arc::new(Mutex::new(Store::open(folder)?))),
            limits: Arc::default(),
            client_ip_header,
        })
    }

    pub fn is_storing(&self) -> bool {
        self.store.is_some()
    }

    pub async fn keep_backups(self) {
        let mut hours = interval(MAINTENANCE_INTERVAL);
        loop {
            hours.tick().await;
            if self.is_storing() {
                let _ = self.with_store(|store, now| store.maintain(now)).await;
            }
        }
    }

    fn limit(&self, action: Action, caller: Caller) -> Result<(), ApiError> {
        let mut limits = self.limits.lock().unwrap_or_else(PoisonError::into_inner);
        if limits.allow(action, caller, Instant::now()) {
            Ok(())
        } else {
            Err(ApiError::TooMany)
        }
    }

    async fn with_store<T: Send + 'static>(
        &self,
        work: impl FnOnce(&mut Store, i64) -> StoreResult<T> + Send + 'static,
    ) -> Result<T, ApiError> {
        let store = self.store.clone().ok_or(ApiError::StorageOff)?;
        let done = spawn_blocking(move || {
            let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs() as i64;
            work(
                &mut store.lock().unwrap_or_else(PoisonError::into_inner),
                now,
            )
        });
        match done.await {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(error)) => {
                eprintln!("storage failed: {error}");
                Err(ApiError::Internal)
            }
            Err(error) => {
                eprintln!("storage stopped: {error}");
                Err(ApiError::Internal)
            }
        }
    }
}

pub fn routes<S>(api: ProgressApi) -> Router<S> {
    Router::new()
        .route("/progress", get(load).put(save))
        .route("/transfer", post(create_transfer))
        .route("/transfer/claim", post(claim_transfer))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(api)
}

async fn load(State(api): State<ProgressApi>, rider: Rider) -> Result<Json<Value>, ApiError> {
    let found = api
        .with_store(move |store, _| store.load(&rider.key))
        .await?;
    progress_json(found.ok_or(ApiError::UnknownRider)?)
}

async fn save(
    State(api): State<ProgressApi>,
    rider: Rider,
    Json(request): Json<SaveRequest>,
) -> Result<Json<Value>, ApiError> {
    api.limit(Action::Save, Caller::Rider(rider.key))?;
    if request.revision == 0 {
        api.limit(Action::CreateRider, rider.address)?;
    }
    let json = Value::Object(request.progress).to_string();
    let outcome = api
        .with_store(move |store, now| store.save(&rider.key, request.revision.into(), &json, now))
        .await?;
    match outcome {
        SaveOutcome::Saved { revision } => Ok(Json(json!({ "revision": revision }))),
        SaveOutcome::Conflict(current) => Err(ApiError::Conflict(current)),
        SaveOutcome::UnknownRider => Err(ApiError::UnknownRider),
    }
}

async fn create_transfer(
    State(api): State<ProgressApi>,
    rider: Rider,
) -> Result<Json<Value>, ApiError> {
    api.limit(Action::CreateCode, Caller::Rider(rider.key))?;
    let code = api
        .with_store(move |store, now| store.create_transfer(&rider.key, now))
        .await?
        .ok_or(ApiError::UnknownRider)?;
    Ok(Json(
        json!({ "code": code, "expiresInSeconds": TRANSFER_SECONDS }),
    ))
}

async fn claim_transfer(
    State(api): State<ProgressApi>,
    rider: Rider,
    Json(request): Json<ClaimRequest>,
) -> Result<Json<Value>, ApiError> {
    api.limit(Action::ClaimCode, rider.address)?;
    let code = request.code.trim().to_ascii_uppercase();
    let moved = api
        .with_store(move |store, now| store.claim_transfer(&code, &rider.key, now))
        .await?;
    progress_json(moved.ok_or(ApiError::BadCode)?)
}

fn progress_json(progress: Progress) -> Result<Json<Value>, ApiError> {
    let saved: Value = serde_json::from_str(&progress.json).map_err(|_| ApiError::Internal)?;
    Ok(Json(
        json!({ "revision": progress.revision, "progress": saved }),
    ))
}
