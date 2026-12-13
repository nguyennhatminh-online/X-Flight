/**
 * Pure Server-Authoritative Multiplayer Mid-Air Collision Engine
 *
 * Evaluates pairwise 3D proximity between live online aircraft on the server so that when
 * two online planes collide or ram each other, BOTH aircraft break up (or suffer synchronized
 * Gol 1907-style wing-clip damage) and the crash/impact is broadcast across the entire server.
 */

import { evaluateMidAirCollision, type MidAirSeverity } from './midAirCollision.ts';

export interface ServerPilotState {
  id: string;
  callsign: string;
  aircraftId: string;
  lat: number;
  lon: number;
  altFt: number;
  headingDeg: number;
  speedKt: number;
  crashed: boolean;
  hullIntegrityPct: number;
  boardedHostId: string | null;
}

export interface ServerCollisionOutcome {
  id: string;
  callsign: string;
  aircraftId: string;
  fatal: boolean;
  hullDamagePct: number;
  newHullIntegrityPct: number;
  rollBiasDegPerSec: number;
  pitchBiasDegPerSec: number;
  dragPenalty: number;
  summary: string;
}

export interface ServerCollisionEvent {
  eventId: string;
  timestampMs: number;
  lat: number;
  lon: number;
  altFt: number;
  severity: MidAirSeverity;
  fatal: boolean;
  pilotA: ServerCollisionOutcome;
  pilotB: ServerCollisionOutcome;
  broadcastText: string;
}

const METERS_PER_DEG_LAT = 111320;
const M_PER_FT = 0.3048;

/** Approximate wingspan (m) & durability lookup for server-side authoritative checks (no Three.js dep) */
const AIRCRAFT_DIMENSIONS: Record<string, { wingspanM: number; durability: number }> = {
  a320: { wingspanM: 35.8, durability: 82 },
  a321: { wingspanM: 35.8, durability: 84 },
  b737: { wingspanM: 35.8, durability: 82 },
  b767: { wingspanM: 47.6, durability: 90 },
  b777: { wingspanM: 64.8, durability: 98 },
  b787: { wingspanM: 60.1, durability: 95 },
  b747: { wingspanM: 68.4, durability: 105 },
  a330: { wingspanM: 60.3, durability: 94 },
  a340: { wingspanM: 63.5, durability: 96 },
  a380: { wingspanM: 79.8, durability: 112 },
  concorde: { wingspanM: 25.6, durability: 85 },
  c172: { wingspanM: 11.0, durability: 42 },
  dhc6: { wingspanM: 19.8, durability: 58 },
  atr72: { wingspanM: 27.1, durability: 70 },
  c130: { wingspanM: 40.4, durability: 108 },
  f16: { wingspanM: 9.96, durability: 76 },
  f18: { wingspanM: 13.6, durability: 86 },
  f22: { wingspanM: 13.56, durability: 92 },
  su57: { wingspanM: 14.1, durability: 90 },
  sr71: { wingspanM: 16.9, durability: 94 },
};

export function getServerAircraftDimensions(aircraftId: string): { wingspanM: number; durability: number } {
  return AIRCRAFT_DIMENSIONS[aircraftId] ?? { wingspanM: 36, durability: 84 };
}

/** Canonical unordered pair key for cooldown deduplication */
export function collisionPairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

/**
 * Evaluates a single pair of live online pilots for mid-air / runway ramming collision.
 * If collided, computes authoritative dual-aircraft outcomes so BOTH pilots break up
 * on ramming / catastrophic hits (or both take synchronized wing-clip damage on outer grazes).
 */
export function evaluateOnlinePairCollision(
  a: ServerPilotState,
  b: ServerPilotState,
  nowMs: number,
  forceHighEnergyRam = false,
): ServerCollisionEvent | null {
  if (a.id === b.id) return null;
  if (a.crashed || b.crashed) return null;
  // Ignore passengers currently riding aboard another pilot's aircraft!
  if (a.boardedHostId === b.id || b.boardedHostId === a.id) return null;

  const avgLatRad = (((a.lat + b.lat) * 0.5) * Math.PI) / 180;
  const dxEastM = (b.lon - a.lon) * METERS_PER_DEG_LAT * Math.max(0.15, Math.cos(avgLatRad));
  const dzSouthM = -(b.lat - a.lat) * METERS_PER_DEG_LAT;
  const dyUpM = (b.altFt - a.altFt) * M_PER_FT;

  // Quick bounding-box reject before detailed collision math
  if (Math.abs(dxEastM) > 130 || Math.abs(dzSouthM) > 130 || Math.abs(dyUpM) > 45) {
    return null;
  }

  const dimA = getServerAircraftDimensions(a.aircraftId);
  const dimB = getServerAircraftDimensions(b.aircraftId);

  const resA = evaluateMidAirCollision({
    ownX: 0,
    ownY: 0,
    ownZ: 0,
    ownWingspanM: dimA.wingspanM,
    ownDurability: dimA.durability,
    ownHullIntegrityPct: a.hullIntegrityPct,
    ownSpeedKt: a.speedKt,
    ownHeadingDeg: a.headingDeg,
    otherX: dxEastM,
    otherY: dyUpM,
    otherZ: dzSouthM,
    otherWingspanM: dimB.wingspanM,
    otherSpeedKt: b.speedKt,
    otherHeadingDeg: b.headingDeg,
    otherCallsign: b.callsign,
    otherAircraftId: b.aircraftId,
  });

  const resB = evaluateMidAirCollision({
    ownX: dxEastM,
    ownY: dyUpM,
    ownZ: dzSouthM,
    ownWingspanM: dimB.wingspanM,
    ownDurability: dimB.durability,
    ownHullIntegrityPct: b.hullIntegrityPct,
    ownSpeedKt: b.speedKt,
    ownHeadingDeg: b.headingDeg,
    otherX: 0,
    otherY: 0,
    otherZ: 0,
    otherWingspanM: dimA.wingspanM,
    otherSpeedKt: a.speedKt,
    otherHeadingDeg: a.headingDeg,
    otherCallsign: a.callsign,
    otherAircraftId: a.aircraftId,
  });

  if (!resA.collided && !resB.collided && !forceHighEnergyRam) {
    return null;
  }

  // Online ramming rule: if either aircraft experiences catastrophic breakup, severe inner-core hit,
  // or a fast ramming impact (> 75 kt combined speed within inner 72% wingspan), BOTH shatter together!
  const horizDistM = Math.hypot(dxEastM, dzSouthM);
  const combinedHalfSpan = (dimA.wingspanM + dimB.wingspanM) * 0.5;
  const innerCoreRam = horizDistM < Math.max(16, combinedHalfSpan * 0.72) && (a.speedKt + b.speedKt > 75 || forceHighEnergyRam);
  const bothFatal =
    forceHighEnergyRam ||
    resA.fatal ||
    resB.fatal ||
    resA.severity === 'CATASTROPHIC_BREAKUP' ||
    resB.severity === 'CATASTROPHIC_BREAKUP' ||
    innerCoreRam;

  const dmgA = bothFatal ? 100 : Math.max(resA.hullDamagePct, 18);
  const dmgB = bothFatal ? 100 : Math.max(resB.hullDamagePct, 18);
  const newHullA = bothFatal ? 0 : Math.max(0, a.hullIntegrityPct - dmgA);
  const newHullB = bothFatal ? 0 : Math.max(0, b.hullIntegrityPct - dmgB);
  const fatalA = bothFatal || newHullA <= 0;
  const fatalB = bothFatal || newHullB <= 0;

  const severity: MidAirSeverity =
    fatalA && fatalB ? 'CATASTROPHIC_BREAKUP' : resA.severity !== 'NONE' ? resA.severity : resB.severity;

  const midLat = (a.lat + b.lat) * 0.5;
  const midLon = (a.lon + b.lon) * 0.5;
  const midAltFt = (a.altFt + b.altFt) * 0.5;

  const summaryA = fatalA
    ? `ONLINE MID-AIR COLLISION WITH ${b.callsign} (${b.aircraftId.toUpperCase()}) — BOTH AIRCRAFT DESTROYED`
    : resA.summary || `ONLINE WING CLIP WITH ${b.callsign} — HULL -${dmgA}%`;
  const summaryB = fatalB
    ? `ONLINE MID-AIR COLLISION WITH ${a.callsign} (${a.aircraftId.toUpperCase()}) — BOTH AIRCRAFT DESTROYED`
    : resB.summary || `ONLINE WING CLIP WITH ${a.callsign} — HULL -${dmgB}%`;

  const broadcastText =
    fatalA && fatalB
      ? `MAYDAY · MID-AIR COLLISION: ${a.callsign} & ${b.callsign} BOTH SHATTERED AT ${Math.round(midAltFt)} FT`
      : `TRAFFIC ALERT · MID-AIR CLIP BETWEEN ${a.callsign} & ${b.callsign} AT ${Math.round(midAltFt)} FT`;

  return {
    eventId: `col-${nowMs.toString(36)}-${collisionPairKey(a.id, b.id)}`,
    timestampMs: nowMs,
    lat: midLat,
    lon: midLon,
    altFt: midAltFt,
    severity,
    fatal: fatalA && fatalB,
    pilotA: {
      id: a.id,
      callsign: a.callsign,
      aircraftId: a.aircraftId,
      fatal: fatalA,
      hullDamagePct: dmgA,
      newHullIntegrityPct: newHullA,
      rollBiasDegPerSec: resA.rollBiasDegPerSec,
      pitchBiasDegPerSec: resA.pitchBiasDegPerSec,
      dragPenalty: resA.dragPenalty,
      summary: summaryA,
    },
    pilotB: {
      id: b.id,
      callsign: b.callsign,
      aircraftId: b.aircraftId,
      fatal: fatalB,
      hullDamagePct: dmgB,
      newHullIntegrityPct: newHullB,
      rollBiasDegPerSec: resB.rollBiasDegPerSec,
      pitchBiasDegPerSec: resB.pitchBiasDegPerSec,
      dragPenalty: resB.dragPenalty,
      summary: summaryB,
    },
    broadcastText,
  };
}

/**
 * Scan all online pilots on the server and return any newly triggered pairwise collisions
 * (respecting per-pair cooldown so the same clip isn't fired repeatedly).
 */
export function detectServerMidAirCollisions(
  pilots: ServerPilotState[],
  pairCooldownMs: Map<string, number>,
  nowMs: number,
  cooldownDurationMs = 3500,
): ServerCollisionEvent[] {
  const events: ServerCollisionEvent[] = [];
  for (let i = 0; i < pilots.length; i++) {
    const a = pilots[i];
    if (a.crashed) continue;
    for (let j = i + 1; j < pilots.length; j++) {
      const b = pilots[j];
      if (b.crashed) continue;
      const key = collisionPairKey(a.id, b.id);
      const lastMs = pairCooldownMs.get(key) ?? 0;
      if (nowMs - lastMs < cooldownDurationMs) continue;

      const ev = evaluateOnlinePairCollision(a, b, nowMs);
      if (ev) {
        pairCooldownMs.set(key, nowMs);
        events.push(ev);
      }
    }
  }
  return events;
}
