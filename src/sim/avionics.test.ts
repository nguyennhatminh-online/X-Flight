import test from 'node:test';
import assert from 'node:assert/strict';
import { getAirportByIcao } from '../data/airports';
import { computeLnavGuidance, evaluateIlsAndMarkers } from './ilsAndMarkers';
import { buildFlightPlan, destinationPoint, normalizeHeading } from './navigation';
import { computeSolarEnvironment } from './solarTime';

test('solar time reflects real timezone and day/night across Tokyo vs London at same UTC timestamp', () => {
  // 03:00 UTC on June 15 -> Tokyo (UTC+9) is 12:00 Noon (DAY), London (UTC+0) is 03:00 AM (NIGHT)
  const utcMs = Date.UTC(2026, 5, 15, 3, 0, 0);
  const tokyo = computeSolarEnvironment(utcMs, 35.5494, 139.7798);
  const london = computeSolarEnvironment(utcMs, 51.47, -0.4543);
  const hanoi = computeSolarEnvironment(utcMs, 21.2212, 105.8072);

  assert.equal(tokyo.utcOffsetHours, 9);
  assert.equal(tokyo.localTimeStr, '12:00');
  assert.equal(tokyo.phase, 'DAY');
  assert.ok(tokyo.sunElevationDeg > 55, `Expected high sun in Tokyo noon, got ${tokyo.sunElevationDeg}`);

  assert.equal(london.utcOffsetHours, 0);
  assert.equal(london.localTimeStr, '03:00');
  assert.equal(london.lightsOn, true);
  assert.ok(london.sunElevationDeg < 0, `Expected sun below horizon in London at 03:00, got ${london.sunElevationDeg}`);

  assert.equal(hanoi.utcOffsetHours, 7);
  assert.equal(hanoi.localTimeStr, '10:00');
  assert.equal(hanoi.phase, 'DAY');
});

test('LNAV Cross-Track Error steers firmly back toward magenta leg', () => {
  const fp = buildFlightPlan('VVNB', 'VVTS', 34000, 450, '11R', '25R');
  // Put aircraft on leg 2 (index 2: from SID to TOC), displaced 1.5 NM RIGHT of track
  fp.activeWaypointIndex = 2;
  const fromWp = fp.waypoints[1];
  const toWp = fp.waypoints[2];
  const midLat = (fromWp.lat + toWp.lat) / 2;
  const midLon = (fromWp.lon + toWp.lon) / 2;

  const base = computeLnavGuidance(midLat, midLon, 440, 440, 0, 0, fp)!;
  assert.ok(Math.abs(base.xteNm) < 0.25, `Expected near-zero XTE on centerline, got ${base.xteNm}`);

  // Displace 1.5 NM to the right of leg track
  const rightPt = destinationPoint(midLat, midLon, normalizeHeading(base.legTrackDeg + 90), 1.5);
  const rightGuid = computeLnavGuidance(rightPt.lat, rightPt.lon, 440, 440, 0, 0, fp)!;
  assert.ok(rightGuid.xteNm > 1.0, `Expected positive XTE right of leg, got ${rightGuid.xteNm}`);

  // Commanded heading should turn LEFT of legTrackDeg to intercept back onto the magenta route
  const delta = ((rightGuid.commandedHeadingDeg - rightGuid.legTrackDeg + 540) % 360) - 180;
  assert.ok(delta < -10, `Expected left intercept turn when right of course, got delta ${delta}`);
});

test('ILS detects OM, MM, IM marker beacons along extended runway centerline and computes LOC/GS', () => {
  const vvnb = getAirportByIcao('VVNB');
  const rwy = vvnb.runways[0]; // 11R, heading 110
  const approachBearing = normalizeHeading(rwy.headingDeg + 180); // 290 (out along approach)

  // Compute position 4.0 NM out on approach centerline (Outer Marker)
  const omPos = destinationPoint(vvnb.lat, vvnb.lon, approachBearing, 4.9);
  // Test exact threshold-referenced positions by stepping along approach until OM, MM, IM trigger
  let sawOM = false;
  let sawMM = false;
  let sawIM = false;

  for (let d = 0.05; d <= 5.5; d += 0.05) {
    const pt = destinationPoint(vvnb.lat, vvnb.lon, approachBearing, d);
    const ils = evaluateIlsAndMarkers(pt.lat, pt.lon, 1500, rwy.headingDeg, false, vvnb, rwy);
    if (ils.markerBeacon === 'OM') sawOM = true;
    if (ils.markerBeacon === 'MM') sawMM = true;
    if (ils.markerBeacon === 'IM') sawIM = true;
  }

  assert.equal(sawOM, true, 'Expected Outer Marker (OM) trigger along approach');
  assert.equal(sawMM, true, 'Expected Middle Marker (MM) trigger along approach');
  assert.equal(sawIM, true, 'Expected Inner Marker (IM) trigger along approach');

  const sample = evaluateIlsAndMarkers(omPos.lat, omPos.lon, 1600, rwy.headingDeg, false, vvnb, rwy);
  assert.equal(sample.locCaptured, true);
  assert.ok(Math.abs(sample.locDots) < 1.0);
});
