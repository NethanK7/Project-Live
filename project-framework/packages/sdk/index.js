/**
 * @project-framework/sdk — Universal client for Web, Desktop (Tauri), iOS & Android (Capacitor / React Native).
 *
 *   const client = new ProjectClient({ url: 'ws://192.168.1.20:8765/ws', pin: '1234' });
 *   client.onState(state => render(state));
 *   client.connect();
 *   client.send('next');
 */
export class ProjectClient {
  constructor(opts = {}) {
    this.url = opts.url || this._defaultUrl();
    this.pin = opts.pin || '';
    this.reconnectMs = opts.reconnectMs ?? 1200;
    this.WebSocketImpl = opts.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    this.ws = null;
    this.state = {};
    this.connected = false;
    this._closed = false;
    this._timer = null;
    this._stateListeners = new Set();
    this._msgListeners = new Set();
    this._statusListeners = new Set();
  }

  _defaultUrl() {
    if (typeof location === 'undefined') return 'ws://127.0.0.1:8765/ws';
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
  }

  onState(fn) {
    this._stateListeners.add(fn);
    return () => this._stateListeners.delete(fn);
  }

  onMessage(fn) {
    this._msgListeners.add(fn);
    return () => this._msgListeners.delete(fn);
  }

  onStatus(fn) {
    this._statusListeners.add(fn);
    return () => this._statusListeners.delete(fn);
  }

  connect() {
    if (!this.WebSocketImpl) throw new Error('No WebSocket implementation available');
    this._closed = false;
    const url = this.pin ? `${this.url}${this.url.includes('?') ? '&' : '?'}pin=${encodeURIComponent(this.pin)}` : this.url;
    const ws = new this.WebSocketImpl(url);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this._statusListeners.forEach(fn => fn(true));
    };
    ws.onmessage = e => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this._msgListeners.forEach(fn => fn(msg));
      if (msg && msg.type === 'state') {
        this.state = msg;
        this._stateListeners.forEach(fn => fn(msg));
      }
    };
    ws.onclose = () => {
      this.connected = false;
      this._statusListeners.forEach(fn => fn(false));
      if (!this._closed) {
        this._timer = setTimeout(() => this.connect(), this.reconnectMs);
      }
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
    return this;
  }

  disconnect() {
    this._closed = true;
    if (this._timer) clearTimeout(this._timer);
    if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
  }

  send(typeOrPayload, fields = {}) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    const msg = typeof typeOrPayload === 'string' ? { type: typeOrPayload, ...fields } : typeOrPayload;
    this.ws.send(JSON.stringify(msg));
    return true;
  }
}

export default ProjectClient;
