//! One WebSocket to the Python engine (ws://127.0.0.1:8765/ws), the same protocol as ui/ws.js:
//! commands go up as JSON, "library" / "state" / "live" / "lights" messages come down.
//! Reconnects by itself and holds commands sent while it is reconnecting.

use serde_json::Value;
use std::net::TcpStream;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;
use std::time::Duration;

pub struct Net {
    tx: Sender<Value>,
}

impl Net {
    pub fn send(&self, msg: Value) {
        let _ = self.tx.send(msg);
    }
}

/// `on_msg` runs on the network thread for every message from the engine; `on_status` when the link goes up or down.
pub fn start(
    addr: &'static str,
    on_msg: impl Fn(Value) + Send + 'static,
    on_status: impl Fn(bool) + Send + 'static,
) -> Net {
    let (tx, rx) = channel::<Value>();
    thread::spawn(move || run(addr, rx, on_msg, on_status));
    Net { tx }
}

fn run(addr: &str, rx: Receiver<Value>, on_msg: impl Fn(Value), on_status: impl Fn(bool)) {
    let mut wait = Duration::from_millis(300);
    let mut pending: Vec<String> = Vec::new();
    loop {
        if let Ok(stream) = TcpStream::connect(addr) {
            // A short read timeout lets one thread both read and send without splitting the socket.
            let _ = stream.set_read_timeout(Some(Duration::from_millis(15)));
            let _ = stream.set_nodelay(true);
            if let Ok((mut ws, _)) = tungstenite::client(format!("ws://{addr}/ws"), stream) {
                on_status(true);
                wait = Duration::from_millis(300);
                'link: loop {
                    while let Ok(m) = rx.try_recv() {
                        pending.push(m.to_string());
                    }
                    for m in pending.drain(..) {
                        if ws.send(tungstenite::Message::text(m)).is_err() {
                            break 'link;
                        }
                    }
                    match ws.read() {
                        Ok(tungstenite::Message::Text(t)) => {
                            if let Ok(v) = serde_json::from_str(t.as_str()) {
                                on_msg(v);
                            }
                        }
                        Ok(_) => {}
                        Err(tungstenite::Error::Io(e))
                            if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                        Err(_) => break,
                    }
                }
                on_status(false);
            }
        }
        while let Ok(m) = rx.try_recv() {
            if pending.len() < 50 {
                pending.push(m.to_string());
            }
        }
        thread::sleep(wait);
        wait = (wait * 2).min(Duration::from_secs(3));
    }
}
