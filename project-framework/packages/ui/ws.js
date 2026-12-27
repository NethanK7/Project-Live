// One WebSocket to the engine, shared by every window. Reconnects by itself
// and holds commands sent while it is reconnecting.
export function connect(onMessage, onStatus) {
  let ws, wait = 300;
  const pending = [];
  const open = () => {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => {
      wait = 300;
      onStatus && onStatus(true);
      while (pending.length) ws.send(pending.shift());
    };
    ws.onmessage = e => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      onStatus && onStatus(false);
      setTimeout(open, wait);
      wait = Math.min(wait * 2, 3000);
    };
  };
  open();
  return msg => {
    const data = JSON.stringify(msg);
    if (ws.readyState === 1) ws.send(data);
    else if (pending.length < 50) pending.push(data);
  };
}
