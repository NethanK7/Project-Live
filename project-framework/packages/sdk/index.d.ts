export interface ClientOptions {
  url?: string;
  pin?: string;
  reconnectMs?: number;
  WebSocket?: typeof WebSocket;
}

export class ProjectClient<S = Record<string, unknown>> {
  url: string;
  pin: string;
  reconnectMs: number;
  state: S;
  connected: boolean;

  constructor(opts?: ClientOptions);
  onState(fn: (state: S) => void): () => void;
  onMessage(fn: (msg: Record<string, unknown>) => void): () => void;
  onStatus(fn: (connected: boolean) => void): () => void;
  connect(): this;
  disconnect(): void;
  send(type: string, fields?: Record<string, unknown>): boolean;
  send(payload: { type: string; [key: string]: unknown }): boolean;
}

export default ProjectClient;
