import { TrafficContact } from './tcas';
import { AtcMessage } from './atc';
import { PersistedWreckageSite } from './aircraftSystems';
import { ServerCollisionEvent } from './serverCollision';
import { WaterDistressPing, WaterRescueResolution } from './waterRescue';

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
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
  speedKt: number;
  vsFpm: number;
  gearDown: boolean;
  flaps?: number;
  throttle?: number;
  mach?: number;
  hullIntegrityPct?: number;
  crashed: boolean;
}

export interface MultiplayerSnapshot {
  selfId: string | null;
  connected: boolean;
  onlineCount: number;
  contacts: TrafficContact[];
  boardedHostId: string | null;
  distressPings: WaterDistressPing[];
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private selfId: string | null = null;
  private connected = false;
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private latestContacts: TrafficContact[] = [];
  private latestDistressPings: WaterDistressPing[] = [];
  private onlineCount = 1;
  private boardedHostId: string | null = null;

  private onSnapshot: (snap: MultiplayerSnapshot) => void;
  private onAtcMessage: (msg: AtcMessage) => void;
  private onCollisionEvent?: (ev: ServerCollisionEvent, selfId: string | null) => void;
  private onRescueResult?: (res: WaterRescueResolution, selfId: string | null) => void;
  private onWreckageList?: (sites: PersistedWreckageSite[]) => void;

  constructor(
    onSnapshot: (snap: MultiplayerSnapshot) => void,
    onAtcMessage: (msg: AtcMessage) => void,
    onCollisionEvent?: (ev: ServerCollisionEvent, selfId: string | null) => void,
    onRescueResult?: (res: WaterRescueResolution, selfId: string | null) => void,
    onWreckageList?: (sites: PersistedWreckageSite[]) => void,
  ) {
    this.onSnapshot = onSnapshot;
    this.onAtcMessage = onAtcMessage;
    this.onCollisionEvent = onCollisionEvent;
    this.onRescueResult = onRescueResult;
    this.onWreckageList = onWreckageList;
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
            hostId?: string | null;
            collision?: ServerCollisionEvent;
            pings?: WaterDistressPing[];
            resolution?: WaterRescueResolution;
            sites?: PersistedWreckageSite[];
          };

          if (data.type === 'welcome' && data.selfId) {
            this.selfId = data.selfId;
            this.emitSnapshot();
          } else if (data.type === 'world:state' && Array.isArray(data.contacts)) {
            this.onlineCount = data.onlineCount ?? 1;
            this.latestContacts = data.contacts.filter((c) => c.id !== this.selfId);
            if (this.boardedHostId && !this.latestContacts.some((c) => c.id === this.boardedHostId)) {
              this.boardedHostId = null;
            }
            this.emitSnapshot();
          } else if (data.type === 'world:collision' && data.collision) {
            this.onCollisionEvent?.(data.collision, this.selfId);
          } else if (data.type === 'world:distress_list' && Array.isArray(data.pings)) {
            this.latestDistressPings = data.pings;
            this.emitSnapshot();
          } else if (data.type === 'world:rescue_result' && data.resolution) {
            this.onRescueResult?.(data.resolution, this.selfId);
          } else if (data.type === 'world:wreckage_list' && Array.isArray(data.sites)) {
            this.onWreckageList?.(data.sites);
          } else if (data.type === 'board:status' || data.type === 'pilot:boarded') {
            this.boardedHostId = data.hostId ?? null;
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
        this.boardedHostId = null;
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

  public sendRespawn(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:respawn' }));
  }

  public sendWaterDitch(ditch: {
    callsign: string;
    aircraftId: string;
    lat: number;
    lon: number;
    waterDepthM: number;
    seaZone: string;
  }): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:water_ditch', ditch }));
  }

  public sendRescuePilot(targetPilotId: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:rescue', targetPilotId }));
  }

  public sendCollisionReport(targetId: string, fatal: boolean): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:collision', targetId, fatal }));
  }

  public boardPilot(hostId: string): void {
    this.boardedHostId = hostId;
    this.emitSnapshot();
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:board', hostId }));
  }

  public leaveBoardedPilot(): void {
    this.boardedHostId = null;
    this.emitSnapshot();
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:leave' }));
  }

  public sendWreckageSite(site: PersistedWreckageSite): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'pilot:wreckage', site }));
  }

  public sendAtcBroadcast(message: AtcMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'atc:send', message }));
  }

  public getContacts(): TrafficContact[] {
    return this.latestContacts;
  }

  public getDistressPings(): WaterDistressPing[] {
    return this.latestDistressPings;
  }

  private emitSnapshot(): void {
    this.onSnapshot({
      selfId: this.selfId,
      connected: this.connected,
      onlineCount: this.onlineCount,
      contacts: this.latestContacts,
      boardedHostId: this.boardedHostId,
      distressPings: this.latestDistressPings,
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
