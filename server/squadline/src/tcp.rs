use std::net::SocketAddr;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc::{Receiver, Sender, channel};
use tokio::time::timeout;

const MAX_FRAME: usize = 2000;
const QUEUE: usize = 256;
const IDLE: Duration = Duration::from_secs(30);

pub(crate) enum FromPeer {
    Frame(Vec<u8>),
    Closed,
}

/// Runs one connection and gives back where to put the frames for it.
pub(crate) fn serve(
    mut stream: TcpStream,
    peer: SocketAddr,
    inbox: Sender<(SocketAddr, FromPeer)>,
) -> Sender<Vec<u8>> {
    let (outbox, frames) = channel(QUEUE);
    let _ = stream.set_nodelay(true);
    tokio::spawn(async move {
        let (reading, writing) = stream.split();
        tokio::select! {
            () = read(reading, peer, &inbox) => {}
            () = write(writing, frames) => {}
        }
        close(stream);
        let _ = inbox.send((peer, FromPeer::Closed)).await;
    });
    outbox
}

/// Closing can block for a second on macOS with a network filter, and all voices would stop for that long.
pub(crate) fn close(stream: TcpStream) {
    tokio::task::spawn_blocking(move || drop(stream));
}

/// Every frame has its length in front, see RFC 4571.
async fn read(
    mut from: impl AsyncReadExt + Unpin,
    peer: SocketAddr,
    inbox: &Sender<(SocketAddr, FromPeer)>,
) {
    let mut frame = async || {
        let length = usize::from(from.read_u16().await.ok()?);
        let mut bytes = vec![0; length];
        if length > MAX_FRAME {
            return None;
        }
        from.read_exact(&mut bytes).await.ok()?;
        Some(bytes)
    };
    while let Ok(Some(bytes)) = timeout(IDLE, frame()).await {
        if inbox.send((peer, FromPeer::Frame(bytes))).await.is_err() {
            return;
        }
    }
}

async fn write(mut to: impl AsyncWriteExt + Unpin, mut frames: Receiver<Vec<u8>>) {
    while let Some(bytes) = frames.recv().await {
        let Ok(length) = u16::try_from(bytes.len()) else {
            continue;
        };
        let framed = [&length.to_be_bytes()[..], &bytes].concat();
        if !matches!(timeout(IDLE, to.write_all(&framed)).await, Ok(Ok(()))) {
            return;
        }
    }
}
