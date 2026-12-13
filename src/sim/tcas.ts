import { haversineNm, initialBearingDeg, headingDeltaDeg } from './navigation';

export type TcasAlertLevel = 'CLEAR' | 'PROXIMATE' | 'TA' | 'RA_CLIMB' | 'RA_DESCEND';

export interface TrafficContact {
  id: string;
  callsign: string;
  aircraftId: string;
  isMultiplayer: boolean;
  lat: number;
  lon: number;
  altFt: number;
  headingDeg: number;
  speedKt: number;
  vsFpm: number;
  pitchDeg?: number;
  rollDeg?: number;
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
  hullIntegrityPct?: number;
  gearDown?: boolean;
  flaps?: number;
  throttle?: number;
  mach?: number;
  boardedHostId?: string | null;
  passengersCount?: number;
  crashed?: boolean;
  crashReason?: string | null;
}

export interface TcasTargetInfo {
  id: string;
  callsign: string;
  aircraftId: string;
  isMultiplayer: boolean;
  distanceNm: number;
  relAltFt: number;
  relBearingDeg: number;
  level: TcasAlertLevel;
  tauSec: number;
}

export interface TcasAssessment {
  highestLevel: TcasAlertLevel;
  advisoryText: string;
  targets: TcasTargetInfo[];
  closestTarget: TcasTargetInfo | null;
}

export interface OwnshipNavState {
  lat: number;
  lon: number;
  altFt: number;
  headingDeg: number;
  speedKt: number;
  vsFpm: number;
  onGround: boolean;
}

/**
 * TCAS II Threat Evaluation Algorithm
 * - Suppresses Resolution Advisories (RA) when ownship is on the ground (< 400 ft AGL)
 * - TA (Traffic Advisory): horizontal <= 3.5 NM and |dAlt| <= 1200 ft (or Tau <= 40s)
 * - RA (Resolution Advisory): horizontal <= 1.25 NM and |dAlt| <= 600 ft (or Tau <= 25s)
 */
export function evaluateTcas(ownship: OwnshipNavState, contacts: TrafficContact[]): TcasAssessment {
  const targets: TcasTargetInfo[] = [];
  let highestLevel: TcasAlertLevel = 'CLEAR';
  let closestTarget: TcasTargetInfo | null = null;

  const rank: Record<TcasAlertLevel, number> = {
    CLEAR: 0,
    PROXIMATE: 1,
    TA: 2,
    RA_CLIMB: 3,
    RA_DESCEND: 3,
  };

  for (const c of contacts) {
    if (c.crashed) continue;
    const distanceNm = haversineNm(ownship.lat, ownship.lon, c.lat, c.lon);
    if (distanceNm > 40) continue; // Outside 40 NM ND radar range

    const relAltFt = Math.round(c.altFt - ownship.altFt);
    const absRelAlt = Math.abs(relAltFt);
    const bearing = initialBearingDeg(ownship.lat, ownship.lon, c.lat, c.lon);
    const relBearingDeg = headingDeltaDeg(ownship.headingDeg, bearing);

    // Estimate closure rate along line-of-sight
    const ownRad = (ownship.headingDeg * Math.PI) / 180;
    const tgtRad = (c.headingDeg * Math.PI) / 180;
    const brgRad = (bearing * Math.PI) / 180;

    const ownVx = ownship.speedKt * Math.sin(ownRad);
    const ownVy = ownship.speedKt * Math.cos(ownRad);
    const tgtVx = c.speedKt * Math.sin(tgtRad);
    const tgtVy = c.speedKt * Math.cos(tgtRad);

    const losX = Math.sin(brgRad);
    const losY = Math.cos(brgRad);
    const closureKt = (ownVx - tgtVx) * losX + (ownVy - tgtVy) * losY;
    const tauSec = closureKt > 15 ? (distanceNm / closureKt) * 3600 : 999;

    let level: TcasAlertLevel = 'CLEAR';

    const raTriggered =
      !ownship.onGround &&
      ((distanceNm <= 1.25 && absRelAlt <= 650) || (tauSec <= 25 && distanceNm <= 3.0 && absRelAlt <= 800));
    const taTriggered =
      !ownship.onGround &&
      ((distanceNm <= 3.5 && absRelAlt <= 1200) || (tauSec <= 40 && distanceNm <= 5.5 && absRelAlt <= 1500));

    if (raTriggered) {
      // If intruder is above us (relAltFt > 0), command DESCEND unless we're too low (< 1500 ft)
      if (relAltFt > 0 && ownship.altFt > 1500) {
        level = 'RA_DESCEND';
      } else {
        level = 'RA_CLIMB';
      }
    } else if (taTriggered) {
      level = 'TA';
    } else if (distanceNm <= 6 && absRelAlt <= 1500) {
      level = 'PROXIMATE';
    }

    const info: TcasTargetInfo = {
      id: c.id,
      callsign: c.callsign,
      aircraftId: c.aircraftId,
      isMultiplayer: c.isMultiplayer,
      distanceNm: Number(distanceNm.toFixed(2)),
      relAltFt,
      relBearingDeg: Math.round(relBearingDeg),
      level,
      tauSec: Math.min(999, Math.round(tauSec)),
    };

    targets.push(info);

    if (
      !closestTarget ||
      rank[level] > rank[closestTarget.level] ||
      (rank[level] === rank[closestTarget.level] && distanceNm < closestTarget.distanceNm)
    ) {
      closestTarget = info;
    }

    if (rank[level] > rank[highestLevel]) {
      highestLevel = level;
    }
  }

  let advisoryText = 'TCAS CLEAR';
  if (highestLevel === 'RA_CLIMB') advisoryText = 'CLIMB, CLIMB NOW';
  else if (highestLevel === 'RA_DESCEND') advisoryText = 'DESCEND, DESCEND NOW';
  else if (highestLevel === 'TA') advisoryText = 'TRAFFIC, TRAFFIC';
  else if (highestLevel === 'PROXIMATE') advisoryText = 'PROXIMATE TRAFFIC';

  return {
    highestLevel,
    advisoryText,
    targets,
    closestTarget,
  };
}
