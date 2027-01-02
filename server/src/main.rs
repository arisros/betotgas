use std::{
    env,
    net::SocketAddr,
    path::{Path, PathBuf},
    time::Duration,
};

use axum::http::HeaderName;
use betotgas_server::{
    CallerHeaders, Monitor, ProgressApi, SharedRooms, StoreResult, app, carry_rides, monitor_page,
    open_voice, restore, send_snapshots, watch_voice,
};
use tokio::{
    net::TcpListener,
    signal::unix::{SignalKind, signal},
};

#[tokio::main]
async fn main() -> StoreResult<()> {
    let data_dir = env::var_os("BETOTGAS_DATA_DIR").map(PathBuf::from);
    let arguments: Vec<_> = env::args().skip(1).collect();
    match arguments.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        [] => serve(data_dir.as_deref()).await,
        ["restore", backup] => {
            let data_dir = data_dir.ok_or("set BETOTGAS_DATA_DIR to the folder to restore")?;
            restore(&data_dir, Path::new(backup))?;
            println!("restored {backup}");
            Ok(())
        }
        _ => Err("usage: betotgas-server [restore <backup file>]".into()),
    }
}

async fn serve(data_dir: Option<&Path>) -> StoreResult<()> {
    let address = env::var("BETOTGAS_ADDRESS").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let client_dir =
        PathBuf::from(env::var("BETOTGAS_CLIENT_DIR").unwrap_or_else(|_| "../client/dist".into()));
    let caller_headers = CallerHeaders {
        address: header_named_by("BETOTGAS_CLIENT_IP_HEADER")?,
        city: header_named_by("BETOTGAS_CITY_HEADER")?,
        country: header_named_by("BETOTGAS_COUNTRY_HEADER")?,
    };
    let progress = match data_dir {
        Some(folder) => ProgressApi::open(folder, caller_headers.address.clone())?,
        None => {
            println!("BETOTGAS_DATA_DIR is not set, so progress is not stored");
            ProgressApi::default()
        }
    };
    let stats_dir = env::var_os("BETOTGAS_STATS_DIR").map(PathBuf::from);
    let monitor = Monitor::open(stats_dir.as_deref(), caller_headers)?;
    let voice = open_voice(
        address_named_by("BETOTGAS_VOICE_ADDRESS")?,
        address_named_by("BETOTGAS_VOICE_PUBLIC_ADDRESS")?,
    )
    .await;
    let rooms = voice
        .clone()
        .map_or_else(SharedRooms::default, SharedRooms::with_voice);
    if let Some(voice) = &voice {
        tokio::spawn(carry_rides(voice.clone(), rooms.clone()));
        tokio::spawn(watch_voice(voice.clone(), monitor.clone(), rooms.clone()));
    }
    let service = app(
        &client_dir,
        rooms.clone(),
        progress.clone(),
        monitor.clone(),
    )
    .into_make_service_with_connect_info::<SocketAddr>();
    let listener = TcpListener::bind(&address).await?;
    println!("listening on {address}");
    if let Ok(address) = env::var("BETOTGAS_MONITOR_ADDRESS") {
        let listener = TcpListener::bind(&address).await?;
        println!("monitor on {address}");
        let page = monitor_page(monitor.clone(), rooms.clone());
        tokio::spawn(async move { axum::serve(listener, page).await });
    }

    let mut terminate = signal(SignalKind::terminate())?;
    // Open sockets never finish on their own, so a graceful drain would hang until the kill.
    tokio::select! {
        result = axum::serve(listener, service) => result?,
        () = send_snapshots(rooms) => (),
        () = progress.keep_backups() => (),
        () = monitor.keep_history() => (),
        _ = terminate.recv() => (),
        _ = tokio::signal::ctrl_c() => (),
    }
    if let Some(voice) = voice {
        // Phones that hear the goodbye come back sooner.
        let _ = tokio::time::timeout(Duration::from_secs(2), voice.close()).await;
    }
    Ok(())
}

fn address_named_by(variable: &str) -> StoreResult<Option<SocketAddr>> {
    let address = env::var(variable).ok();
    Ok(address.map(|address| address.parse()).transpose()?)
}

fn header_named_by(variable: &str) -> StoreResult<Option<HeaderName>> {
    let name = env::var(variable).ok();
    Ok(name.map(|name| name.parse()).transpose()?)
}
