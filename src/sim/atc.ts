import { AirportSpec, RunwaySpec } from '../data/airports';
import { WeatherState } from './flightPhysics';

export type AtcRequestType =
  | 'PUSHBACK_TAXI'
  | 'TAKEOFF'
  | 'CLIMB_CRUISE'
  | 'APPROACH'
  | 'LANDING'
  | 'EMERGENCY';

export interface AtcMessage {
  id: string;
  timestamp: string;
  sender: string;
  frequency: string;
  text: string;
  role: 'PILOT' | 'ATC' | 'MULTIPLAYER';
}

export function formatUtcTime(): string {
  const now = new Date();
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}Z`;
}

export function generateAtcExchange(
  request: AtcRequestType,
  callsign: string,
  airport: AirportSpec,
  runway: RunwaySpec,
  weather: WeatherState,
  cruiseAltFt: number,
): { pilotMsg: AtcMessage; atcMsg: AtcMessage } {
  const ts = formatUtcTime();
  const windStr = `${String(Math.round(weather.windDirDeg)).padStart(3, '0')} at ${Math.round(weather.windSpeedKt)} knots`;
  const qnhStr = `QNH ${Math.round(weather.qnhHpa)}`;
  const fl = Math.round(cruiseAltFt / 100);
  const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  let pilotText = '';
  let atcText = '';
  let station = `${airport.icao} Tower`;
  let freq = airport.towerFreq;

  switch (request) {
    case 'PUSHBACK_TAXI':
      station = `${airport.icao} Ground`;
      freq = airport.groundFreq;
      pilotText = `${station}, ${callsign}, ready to taxi runway ${runway.id} with information Alpha.`;
      atcText = `${callsign}, ${station}, taxi to holding point runway ${runway.id} via main taxiway, ${qnhStr}.`;
      break;
    case 'TAKEOFF':
      pilotText = `${station}, ${callsign}, holding runway ${runway.id}, ready for departure.`;
      atcText = `${callsign}, wind ${windStr}, ${qnhStr}, runway ${runway.id} cleared for takeoff. Fly runway heading ${String(runway.headingDeg).padStart(3, '0')}.`;
      break;
    case 'CLIMB_CRUISE':
      station = `${airport.icao} Control`;
      freq = '125.900';
      pilotText = `${station}, ${callsign}, requesting climb to Flight Level ${fl}.`;
      atcText = `${callsign}, radar contact, climb and maintain FL${fl}, proceed direct active flight plan waypoint.`;
      break;
    case 'APPROACH':
      station = `${airport.icao} Approach`;
      freq = '119.700';
      pilotText = `${station}, ${callsign}, requesting ILS approach vectors runway ${runway.id}.`;
      atcText = `${callsign}, expect ILS runway ${runway.id}, localizer ${runway.ilsFreq} MHz, descend to ${airport.elevationFt + 3000} feet, ${qnhStr}.`;
      break;
    case 'LANDING':
      pilotText = `${station}, ${callsign}, established final runway ${runway.id}, requesting landing clearance.`;
      atcText = `${callsign}, ${station}, wind ${windStr}, runway ${runway.id} cleared to land. Report runway vacated.`;
      break;
    case 'EMERGENCY':
      pilotText = `MAYDAY MAYDAY MAYDAY, ${station}, ${callsign}, declaring emergency, requesting immediate priority vector to runway ${runway.id}!`;
      atcText = `${callsign}, roger MAYDAY, all traffic cleared, proceed direct runway ${runway.id}, emergency services standing by, wind ${windStr}.`;
      break;
  }

  return {
    pilotMsg: {
      id: `p-${uid}`,
      timestamp: ts,
      sender: callsign,
      frequency: freq,
      text: pilotText,
      role: 'PILOT',
    },
    atcMsg: {
      id: `a-${uid}`,
      timestamp: ts,
      sender: station,
      frequency: freq,
      text: atcText,
      role: 'ATC',
    },
  };
}
