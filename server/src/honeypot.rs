use axum::{
    Extension,
    body::{Body, to_bytes},
    extract::Request,
    http::{HeaderMap, Method, StatusCode, Uri, header},
    middleware::Next,
    response::{Html, IntoResponse, Response},
};

use crate::{caller::CallerDetails, monitor::Monitor};

const MAX_LOGIN_BYTES: usize = 4096;
const BAIT_PREFIX: &str = "btg-";
pub const BAIT_LETTERS: usize = 24;
/// Asked for by scanners, and never by the game.
const PROBED_PARTS: [&str; 17] = [
    ".php",
    ".sql",
    ".bak",
    ".asp",
    ".jsp",
    "..",
    "%2e",
    "/admin",
    "/actuator",
    "/cgi-bin",
    "/credentials",
    "/config.",
    "/docker-compose",
    "/id_rsa",
    "/phpmyadmin",
    "/server-status",
    "/wp-",
];
const LOGIN_PAGE: &str = r#"<!doctype html>
<meta charset="utf-8"><meta name="robots" content="noindex"><title>Admin</title>
<h1>Admin</h1>
<form method="post">
<p><label>User <input name="user"></label></p>
<p><label>Password <input name="password" type="password"></label></p>
<p><button>Log in</button></p>
</form>
"#;

/// Marks an answer for a path the game does not have.
#[derive(Clone, Copy)]
pub struct UnknownPage;

#[derive(Clone, Copy, PartialEq)]
enum Probe {
    Secrets,
    Login,
    Other,
}

/// Players never notice this. Whoever looks for leaked passwords finds one that leads back to them.
pub async fn watch(
    Extension(monitor): Extension<Monitor>,
    caller: CallerDetails,
    request: Request,
    next: Next,
) -> Response {
    let path = request.uri().path().to_owned();
    if let Some(bait) = bait_in_head(request.uri(), request.headers()) {
        monitor.report_bait_used(&bait, &path, &caller);
    }
    match probe_of(&path) {
        Some(Probe::Secrets) => {
            let bait = monitor.hand_out_bait(&path, &caller);
            bait.map_or_else(|| StatusCode::NOT_FOUND.into_response(), leaked_secrets)
        }
        Some(Probe::Login) => {
            monitor.report_probe(&path, &caller);
            login(request, &path, &monitor, &caller).await
        }
        Some(Probe::Other) => {
            monitor.report_probe(&path, &caller);
            StatusCode::NOT_FOUND.into_response()
        }
        None => {
            let response = next.run(request).await;
            if response.extensions().get::<UnknownPage>().is_some() {
                monitor.report_unknown_page(&path, &caller);
            }
            response
        }
    }
}

/// What was typed is only searched for the bait, and never kept.
async fn login(
    request: Request,
    path: &str,
    monitor: &Monitor,
    caller: &CallerDetails,
) -> Response {
    if request.method() != Method::POST {
        return Html(LOGIN_PAGE).into_response();
    }
    let body = to_bytes(request.into_body(), MAX_LOGIN_BYTES).await;
    if let Some(bait) = body
        .ok()
        .and_then(|body| find_bait(&String::from_utf8_lossy(&body)))
    {
        monitor.report_bait_used(&bait, path, caller);
    }
    (StatusCode::UNAUTHORIZED, Html(LOGIN_PAGE)).into_response()
}

fn leaked_secrets(bait: String) -> Response {
    let text = format!(
        "APP_ENV=production\nADMIN_URL=/admin/login\nADMIN_USER=admin\nADMIN_PASSWORD={BAIT_PREFIX}{bait}\n"
    );
    ([(header::CONTENT_TYPE, "text/plain")], Body::from(text)).into_response()
}

fn probe_of(path: &str) -> Option<Probe> {
    let path = path.to_ascii_lowercase();
    let file = path.rsplit('/').next().unwrap_or_default();
    if file.starts_with(".env") {
        return Some(Probe::Secrets);
    }
    if path.starts_with("/admin") || file.starts_with("wp-login") {
        return Some(Probe::Login);
    }
    let has_hidden_part = path.contains("/.") && !path.starts_with("/.well-known/");
    let is_probed = PROBED_PARTS.iter().any(|part| path.contains(part));
    (has_hidden_part || is_probed).then_some(Probe::Other)
}

fn bait_in_head(uri: &Uri, headers: &HeaderMap) -> Option<String> {
    let texts = headers.values().filter_map(|value| value.to_str().ok());
    uri.query().into_iter().chain(texts).find_map(find_bait)
}

fn find_bait(text: &str) -> Option<String> {
    let bait = text.split(BAIT_PREFIX).nth(1)?.get(..BAIT_LETTERS)?;
    let is_bait = bait
        .bytes()
        .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
    is_bait.then(|| bait.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_game_asks_for_is_not_a_probe() {
        for path in [
            "/",
            "/assets/index-BsaPidlt.js",
            "/icons/favicon.svg",
            "/app.webmanifest",
            "/healthz",
            "/ws/ABC234",
            "/ws/visit",
            "/api/transfer/claim",
            "/.well-known/security.txt",
            "/robots.txt",
        ] {
            assert!(probe_of(path).is_none(), "{path}");
        }
    }

    #[test]
    fn scanners_are_recognised() {
        for path in ["/.env", "/api/v1/.env", "/.env.production", "/app/.ENV"] {
            assert!(probe_of(path) == Some(Probe::Secrets), "{path}");
        }
        for path in ["/admin", "/admin/login", "/wp-login.php"] {
            assert!(probe_of(path) == Some(Probe::Login), "{path}");
        }
        for path in [
            "/.git/config",
            "/index.php",
            "/backup.sql",
            "/%2e%2e/etc/passwd",
        ] {
            assert!(probe_of(path) == Some(Probe::Other), "{path}");
        }
    }

    #[test]
    fn a_bait_is_found_inside_other_text() {
        let bait = "0123456789abcdef01234567";
        assert_eq!(
            find_bait(&format!("user=admin&password=btg-{bait}&go=1")).as_deref(),
            Some(bait)
        );
        assert_eq!(find_bait("password=btg-short"), None);
        assert_eq!(find_bait("btg-0123456789abcdef0123456é"), None);
        assert_eq!(find_bait("password=hunter2"), None);
    }
}
