use std::path::Path;

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use betotgas_server::{Monitor, ProgressApi, SharedRooms, app};
use serde_json::{Value, json};
use tower::ServiceExt;

fn server(folder: &Path) -> Router {
    let header = "x-test-ip".parse().unwrap();
    let progress = ProgressApi::open(folder, Some(header)).unwrap();
    app(
        Path::new("missing"),
        SharedRooms::default(),
        progress,
        Monitor::default(),
    )
}

fn key(digit: char) -> String {
    digit.to_string().repeat(64)
}

async fn call(
    server: &Router,
    method: &str,
    path: &str,
    key: &str,
    body: Value,
) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(method)
        .uri(path)
        .header("authorization", format!("Bearer {key}"))
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = server.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1 << 20).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn save(server: &Router, key: &str, revision: u32, progress: Value) -> (StatusCode, Value) {
    let body = json!({ "revision": revision, "progress": progress });
    call(server, "PUT", "/api/progress", key, body).await
}

#[tokio::test]
async fn progress_moves_to_a_new_phone_with_a_code() {
    let folder = tempfile::tempdir().unwrap();
    let server = server(folder.path());
    let (old_phone, new_phone) = (key('a'), key('b'));
    let garage = json!({ "garage": { "bike": "matic" } });
    let saved = save(&server, &old_phone, 0, garage.clone()).await;
    assert_eq!(saved, (StatusCode::OK, json!({ "revision": 1 })));

    let (status, transfer) = call(&server, "POST", "/api/transfer", &old_phone, json!({})).await;
    assert_eq!(
        (status, &transfer["expiresInSeconds"]),
        (StatusCode::OK, &json!(600))
    );
    let code = transfer["code"].as_str().unwrap().to_lowercase();
    let claim = json!({ "code": code });
    let moved = call(&server, "POST", "/api/transfer/claim", &new_phone, claim).await;
    let expected = json!({ "revision": 1, "progress": garage });
    assert_eq!(moved, (StatusCode::OK, expected.clone()));

    let loaded = call(&server, "GET", "/api/progress", &new_phone, Value::Null).await;
    assert_eq!(loaded, (StatusCode::OK, expected));
    let (status, _) = call(&server, "GET", "/api/progress", &old_phone, Value::Null).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn an_outdated_save_gets_the_current_progress_back() {
    let folder = tempfile::tempdir().unwrap();
    let server = server(folder.path());
    save(&server, &key('a'), 0, json!({ "a": 1 })).await;
    let (status, current) = save(&server, &key('a'), 0, json!({ "a": 2 })).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(current, json!({ "revision": 1, "progress": { "a": 1 } }));
}

#[tokio::test]
async fn bad_input_is_refused() {
    let folder = tempfile::tempdir().unwrap();
    let server = server(folder.path());
    for bad_key in ["", "short", &key('A'), &key('z')] {
        let (status, _) = save(&server, bad_key, 0, json!({})).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{bad_key}");
    }
    let (status, _) = save(&server, &key('a'), 0, json!("not an object")).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let huge = json!({ "a": "x".repeat(17 * 1024) });
    let (status, _) = save(&server, &key('a'), 0, huge).await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn guessing_codes_is_cut_off_for_that_address_only() {
    let folder = tempfile::tempdir().unwrap();
    let server = server(folder.path());
    let guess = |address: &'static str| {
        let server = server.clone();
        async move {
            let request = Request::post("/api/transfer/claim")
                .header("authorization", format!("Bearer {}", key('c')))
                .header("content-type", "application/json")
                .header("x-test-ip", address)
                .body(Body::from(r#"{"code":"AAAAAAAA"}"#))
                .unwrap();
            server.oneshot(request).await.unwrap().status()
        }
    };
    for _ in 0..30 {
        assert_eq!(guess("203.0.113.1").await, StatusCode::NOT_FOUND);
    }
    assert_eq!(guess("203.0.113.1").await, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(guess("203.0.113.2").await, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn the_game_runs_without_storage() {
    let server = app(
        Path::new("missing"),
        SharedRooms::default(),
        ProgressApi::default(),
        Monitor::default(),
    );
    let (status, _) = save(&server, &key('a'), 0, json!({})).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let (status, health) = call(&server, "GET", "/healthz", "", Value::Null).await;
    assert_eq!(
        (status, &health["storage"]),
        (StatusCode::OK, &json!(false))
    );
}
