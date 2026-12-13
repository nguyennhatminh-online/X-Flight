import test from 'node:test';
import assert from 'node:assert/strict';
import { getAircraftById, getApproachSpeedKt } from '../data/aircraft';
import { getAirportByIcao, RunwaySpec } from '../data/airports';
import {
  createApproachFlightState,
  DEFAULT_WEATHER,
  FlightControlsInput,
  stepFlightPhysics,
} from './flightPhysics';
import {
  computeLnavGuidance,
  evaluateAutolandCapability,
  evaluateIlsAndMarkers,
  evaluatePapiLights,
} from './ilsAndMarkers';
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

  const omPos = destinationPoint(vvnb.lat, vvnb.lon, approachBearing, 4.9);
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

test('Optical PAPI-4 displays authentic ICAO Red/White lamps across all 5 glidepath bands', () => {
  assert.deepEqual(evaluatePapiLights(3.8).lamps, ['WHITE', 'WHITE', 'WHITE', 'WHITE']);
  assert.deepEqual(evaluatePapiLights(3.3).lamps, ['WHITE', 'WHITE', 'WHITE', 'RED']);
  assert.deepEqual(evaluatePapiLights(3.0).lamps, ['WHITE', 'WHITE', 'RED', 'RED']);
  assert.deepEqual(evaluatePapiLights(2.65).lamps, ['WHITE', 'RED', 'RED', 'RED']);
  assert.deepEqual(evaluatePapiLights(2.1).lamps, ['RED', 'RED', 'RED', 'RED']);
  assert.equal(evaluatePapiLights(3.0).advisory, 'ON GLIDESLOPE');
});

test('CAT III Autoland capability validates both aircraft avionics and runway ILS category', () => {
  const vvnb = getAirportByIcao('VVNB');
  const cat3Rwy = vvnb.runways[0]; // 11R 3800m CONCRETE
  const grassRwy: RunwaySpec = { ...cat3Rwy, id: '09', surface: 'GRASS', lengthM: 1100 };
  const cat1Rwy: RunwaySpec = { ...cat3Rwy, id: '09', surface: 'ASPHALT', lengthM: 1800 };

  assert.equal(evaluateAutolandCapability(getAircraftById('a320'), cat3Rwy).supported, true);
  assert.equal(evaluateAutolandCapability(getAircraftById('b747'), cat3Rwy).supported, true);
  assert.equal(evaluateAutolandCapability(getAircraftById('concorde'), cat3Rwy).supported, true);

  assert.equal(evaluateAutolandCapability(getAircraftById('c172'), cat3Rwy).supported, false);
  assert.equal(evaluateAutolandCapability(getAircraftById('f16'), cat3Rwy).supported, false);
  assert.equal(evaluateAutolandCapability(getAircraftById('atr72'), cat3Rwy).supported, false);

  assert.equal(evaluateAutolandCapability(getAircraftById('a320'), cat1Rwy).supported, false);
  assert.equal(evaluateAutolandCapability(getAircraftById('a320'), grassRwy).supported, false);
});

test('10 NM Approach spawn + full CAT III ILS Autoland flies OM -> MM -> IM -> FLARE -> safe touchdown & ROLLOUT stop', () => {
  const vvnb = getAirportByIcao('VVNB');
  const rwy = vvnb.runways[0]; // 11R CONCRETE 3800m
  const a320 = getAircraftById('a320');
  const vApp = getApproachSpeedKt(a320);

  let state = createApproachFlightState(vvnb, rwy, a320, 10);
  const initialIls = evaluateIlsAndMarkers(
    state.lat,
    state.lon,
    state.altFt,
    state.headingDeg,
    state.onGround,
    vvnb,
    rwy,
    a320,
    true,
    true,
    state.groundSpeedKt,
  );
  assert.ok(Math.abs(initialIls.dmeNm - 10.0) < 0.15, `Expected 10 NM DME spawn, got ${initialIls.dmeNm}`);
  assert.equal(initialIls.locCaptured, true);
  assert.equal(initialIls.gsCaptured, true);
  assert.deepEqual(initialIls.papi.lamps, ['WHITE', 'WHITE', 'RED', 'RED']);
  assert.equal(initialIls.autolandPhase, 'LAND_ARMED');

  const controls: FlightControlsInput = {
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    throttle: 0.42,
    flaps: 2,
    gearDown: false,
    speedbrake: false,
    brakes: false,
    parkingBrake: false,
    autopilot: true,
    autothrottle: true,
    ilsEnabled: true,
    apTargetHeadingDeg: rwy.headingDeg,
    apTargetAltFt: Math.round(state.altFt),
    apTargetSpeedKt: vApp + 12,
  };

  // Test with realistic 12 kt crosswind!
  const crosswindWeather = { ...DEFAULT_WEATHER, windDirDeg: normalizeHeading(rwy.headingDeg + 75), windSpeedKt: 12 };

  let sawOM = false;
  let sawMM = false;
  let sawIM = false;
  let sawLand3 = false;
  let sawFlare = false;
  let sawRollout = false;
  let sawComplete = false;
  let touchdownCrossTrackM = 999;
  let touchedDown = false;

  // Step up to 340 seconds of simulated flight at 25 Hz (dt = 0.04s)
  for (let i = 0; i < 8500; i++) {
    const ils = evaluateIlsAndMarkers(
      state.lat,
      state.lon,
      state.altFt,
      state.headingDeg,
      state.onGround,
      vvnb,
      rwy,
      a320,
      controls.ilsEnabled,
      controls.autopilot,
      state.groundSpeedKt,
    );

    if (ils.markerBeacon === 'OM') sawOM = true;
    if (ils.markerBeacon === 'MM') sawMM = true;
    if (ils.markerBeacon === 'IM') sawIM = true;
    if (ils.autolandPhase === 'LAND_3') sawLand3 = true;
    if (ils.autolandPhase === 'FLARE') sawFlare = true;
    if (ils.autolandPhase === 'ROLLOUT') sawRollout = true;
    if (ils.autolandPhase === 'COMPLETE') {
      sawComplete = true;
      break;
    }

    controls.ilsCourseDeg = ils.courseDeg;
    controls.ilsLocDots = ils.locDots;
    controls.ilsGsDots = ils.gsDots;
    controls.ilsTargetAltFt = ils.targetGsAltFt;
    controls.ilsLocCaptured = ils.locCaptured;
    controls.ilsGsCaptured = ils.gsCaptured;
    controls.ilsCrossTrackM = ils.crossTrackM;
    controls.ilsApproachDistNm = ils.approachDistNm;
    controls.ilsAutolandSupported = ils.autolandSupported;
    controls.ilsAutolandPhase = ils.autolandPhase;

    if (!state.onGround && ils.autolandSupported) {
      if (ils.approachDistNm <= 5.6) controls.gearDown = true;
      if (ils.approachDistNm <= 4.2) controls.flaps = 3;
      controls.apTargetSpeedKt =
        ils.approachDistNm > 6.2 ? vApp + 12 : ils.approachDistNm > 4.0 ? vApp + 6 : vApp;
    }

    const wasAirborne = !state.onGround;
    state = stepFlightPhysics(state, controls, a320, crosswindWeather, 0.04);
    if (wasAirborne && state.onGround) {
      touchedDown = true;
      touchdownCrossTrackM = Math.abs(ils.crossTrackM);
    }
    assert.equal(state.crashed, false, `Autoland crashed unexpectedly: ${state.crashReason}`);
  }

  assert.equal(sawOM, true, 'Expected Outer Marker on 10 NM approach');
  assert.equal(sawMM, true, 'Expected Middle Marker on 10 NM approach');
  assert.equal(sawIM, true, 'Expected Inner Marker on 10 NM approach');
  assert.equal(sawLand3, true, 'Expected CAT III LAND 3 phase');
  assert.equal(sawFlare, true, 'Expected CAT III FLARE phase');
  assert.equal(touchedDown, true, 'Expected smooth Autoland touchdown on runway');
  assert.ok(touchdownCrossTrackM < 18, `Expected touchdown within 18m of centerline, got ${touchdownCrossTrackM}m`);
  assert.equal(sawRollout, true, 'Expected CAT III ROLLOUT braking phase');
  assert.equal(sawComplete, true, 'Expected Autoland rollout to slow cleanly to complete stop');
});

