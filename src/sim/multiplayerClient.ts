import { TrafficContact } from './tcas';
import { AtcMessage } from './atc';

export interface MultiplayerTelemetryPayload {
  callsign: string;
  aircraftId: string;
  airportIcao: string;
  lat: number;
  lon: number;
  altFt: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  speedKt: number;
  vsFpm: number;
  gearDown: boolean;
  crashed: boolean;
}

export interface MultiplayerSnapshot {
  selfId: string | null;
  connected: boolean;
  onlineCount: number;
  contacts: TrafficContact[];
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private selfId: string | null = null;
  private connected = false;
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private latestContacts: TrafficContact[] = [];
  private onlineCount = 1;

  private onSnapshot: (snap: MultiplayerSnapshot) => void;
  private onAtcMessage: (msg: AtcMessage) => void;

  constructor(
    onSnapshot: (snap: MultiplayerSnapshot) => void,
    onAtcMessage: (msg: AtcMessage) => void,
  ) {
    this.onSnapshot = onSnapshot;
    this.onAtcMessage = onAtcMessage;
  }

  public connect(): void {
    this.closedManually = false;
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.emitSnapshot();
      };

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data)) as {
            type: string;
            selfId?: string;
            onlineCount?: number;
            contacts?: TrafficContact[];
            message?: AtcMessage;
          };

          if (data.type === 'welcome' && data.selfId) {
            this.selfId = data.selfId;
            this.emitSnapshot();
          } else if (data.type === 'world:state' && Array.isArray(data.contacts)) {
            this.onlineCount = data.onlineCount ?? 1;
            this.latestContacts = data.contacts.filter((c) => c.id !== this.selfId);
            this.emitSnapshot();
          } else if (data.type === 'atc:broadcast' && data.message) {
            this.onAtcMessage(data.message);
          }
        } catch {
          // Ignore malformed packets
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.emitSnapshot();
        if (!this.closedManually) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 3000);
        }
      };

      ws.onerror = () => {
        // Reconnect handled by onclose
      };
    } catch {
      this.connected = false;
    }
  }

  public sendTelemetry(payload: MultiplayerTelemetryPayload): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:update', payload }));
  }

  public sendAtcBroadcast(message: AtcMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'atc:send', message }));
  }

  public getContacts(): TrafficContact[] {
    return this.latestContacts;
  }

  private emitSnapshot(): void {
    this.onSnapshot({
      selfId: this.selfId,
      connected: this.connected,
      onlineCount: this.onlineCount,
      contacts: this.latestContacts,
    });
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
