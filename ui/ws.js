// One WebSocket to the core, shared by every window. Reconnects by itself.
export function connect(onMessage, onStatus) {
  let ws;
  const open = () => {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => onStatus && onStatus(true);
    ws.onmessage = e => onMessage(JSON.parse(e.data));
    ws.onclose = () => { onStatus && onStatus(false); setTimeout(open, 800); };
  };
  open();
  return msg => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
}
