import type { ClientMsg, ServerMsg } from '../protocol.ts';

export class Net {
  private ws: WebSocket | null = null;
  onMsg: (m: ServerMsg) => void = () => {}; onClose: () => void = () => {};
  connect(first: ClientMsg): void {
    this.close();
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => ws.send(JSON.stringify(first));
    ws.onmessage = (e) => { if (this.ws === ws) this.onMsg(JSON.parse(String(e.data)) as ServerMsg); };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.onClose(); } };
  }
  send(m: ClientMsg): void { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  close(): void { const w = this.ws; this.ws = null; w?.close(); }
}
