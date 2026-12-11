import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRPORTS, getAirportByIcao } from '../data/airports';
import {
  buildFlightPlan,
  haversineNm,
  headingDeltaDeg,
  initialBearingDeg,
  latLonToLocalMeters,
  latLonToTile,
  localMetersToLatLon,
} from './navigation';
import { evaluateTcas, OwnshipNavState, TrafficContact } from './tcas';

test('all 12 requested global airports exist with 2026 runways across 5 regions', () => {
  const required = ['VVNB', 'VVTS', 'VVDN', 'VVVH', 'VTBS', 'VTBD', 'RJTT', 'RJAA', 'EGLL', 'EGKK', 'KSFO', 'KLAX'];
  const icaos = AIRPORTS.map((a) => a.icao);
  for (const code of required) {
    assert.ok(icaos.includes(code), `Missing airport ${code}`);
  }
  // Verify VTBS has the 2026 3-runway layout (01L, 01R, 02L)
  const vtbs = getAirportByIcao('VTBS');
  assert.equal(vtbs.runways.length, 3);
  assert.ok(vtbs.runways.some((r) => r.id === '01L'));
  assert.ok(vtbs.runways.some((r) => r.id === '02L'));
});

test('great-circle distance and bearing VVNB -> VVTS are realistic', () => {
  const vvnb = getAirportByIcao('VVNB');
  const vvts = getAirportByIcao('VVTS');
  const dist = haversineNm(vvnb.lat, vvnb.lon, vvts.lat, vvts.lon);
  // Hanoi to HCMC is ~620-640 NM
  assert.ok(dist > 600 && dist < 660, `Expected ~628 NM, got ${dist}`);
  const brg = initialBearingDeg(vvnb.lat, vvnb.lon, vvts.lat, vvts.lon);
  assert.ok(brg > 165 && brg < 185, `Expected southerly bearing ~175 deg, got ${brg}`);
});

test('flight plan generator produces ordered waypoints from DEP to ARR', () => {
  const fp = buildFlightPlan('VVNB', 'RJTT', 35000, 460);
  assert.equal(fp.departureIcao, 'VVNB');
  assert.equal(fp.arrivalIcao, 'RJTT');
  assert.ok(fp.waypoints.length >= 6);
  assert.equal(fp.waypoints[0].type, 'DEP');
  assert.equal(fp.waypoints[fp.waypoints.length - 1].type, 'ARR');
  assert.ok(fp.totalDistanceNm > 1800 && fp.totalDistanceNm < 2200);
});

test('local meters <-> lat/lon roundtrip and Web Mercator tile indices', () => {
  const originLat = 21.2212;
  const originLon = 105.8072;
  const geo = localMetersToLatLon(originLat, originLon, 1500, -2500);
  const back = latLonToLocalMeters(originLat, originLon, geo.lat, geo.lon);
  assert.ok(Math.abs(back.x - 1500) < 0.5);
  assert.ok(Math.abs(back.z - -2500) < 0.5);

  const tile = latLonToTile(originLat, originLon, 14);
  assert.ok(tile.x >= 0 && tile.x < Math.pow(2, 14));
  assert.ok(tile.y >= 0 && tile.y < Math.pow(2, 14));
});

test('heading delta takes shortest angular path across 360/0 boundary', () => {
  assert.equal(headingDeltaDeg(350, 10), 20);
  assert.equal(headingDeltaDeg(10, 350), -20);
});

test('TCAS triggers TA and RA advisories accurately and suppresses RA on ground', () => {
  const ownAir: OwnshipNavState = {
    lat: 21.2212,
    lon: 105.8072,
    altFt: 5000,
    headingDeg: 90,
    speedKt: 250,
    vsFpm: 0,
    onGround: false,
  };

  // Intruder ~0.6 NM ahead and 200 ft above -> RA_DESCEND
  const closeIntruder: TrafficContact = {
    id: 'ai-1',
    callsign: 'HVN214',
    aircraftId: 'a321',
    isMultiplayer: false,
    lat: 21.2212,
    lon: 105.818,
    altFt: 5200,
    headingDeg: 270,
    speedKt: 250,
    vsFpm: 0,
  };

  const raResult = evaluateTcas(ownAir, [closeIntruder]);
  assert.equal(raResult.highestLevel, 'RA_DESCEND');
  assert.equal(raResult.advisoryText, 'DESCEND, DESCEND NOW');

  // Same intruder when ownship is on the ground -> suppressed to PROXIMATE/CLEAR
  const groundResult = evaluateTcas({ ...ownAir, onGround: true, altFt: 40 }, [closeIntruder]);
  assert.notEqual(groundResult.highestLevel, 'RA_DESCEND');
  assert.notEqual(groundResult.highestLevel, 'RA_CLIMB');

  // Distant intruder ~2.5 NM away, 950 ft vertical separation -> TA (inside 1200ft TA, outside 800ft RA)
  const taIntruder: TrafficContact = {
    ...closeIntruder,
    id: 'ai-2',
    lon: 105.852,
    altFt: 5950,
  };
  const taResult = evaluateTcas(ownAir, [taIntruder]);
  assert.equal(taResult.highestLevel, 'TA');
});
