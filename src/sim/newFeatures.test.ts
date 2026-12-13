import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAircraftAvionicsStyle,
  getAircraftById,
  hasAircraftFlightEngineer,
} from '../data/aircraft';
import {
  AIRPORTS,
  getAirportByIcao,
  getSelectableRunwayEnds,
  resolveRunwayEnd,
} from '../data/airports';
import {
  createGateColdAndDarkState,
  DEFAULT_WEATHER,
  FlightControlsInput,
  stepFlightPhysics,
} from './flightPhysics';
import { sampleTerrainElevationM } from './terrainElevation';

test('getSelectableRunwayEnds exposes BOTH ends of every runway with exact 180 deg reciprocal headings', () => {
  const vvnb = getAirportByIcao('VVNB');
  const ends = getSelectableRunwayEnds(vvnb);
  assert.equal(ends.length, vvnb.runways.length * 2);

  const r11r = resolveRunwayEnd(vvnb, '11R');
  const r29l = resolveRunwayEnd(vvnb, '29L');
  assert.equal(r11r.id, '11R');
  assert.equal(r29l.id, '29L');
  assert.equal((r11r.headingDeg + 180) % 360, r29l.headingDeg);
  assert.equal(r29l.reciprocalId, '11R');
});

test('3D mountain terrain elevation reflects real peaks while keeping airport plateaus completely flat', () => {
  const vvnb = getAirportByIcao('VVNB');
  // Flat right at airport runway center
  const vvnbCenterElev = sampleTerrainElevationM(vvnb.lat, vvnb.lon, AIRPORTS);
  assert.ok(Math.abs(vvnbCenterElev - vvnb.elevationFt * 0.3048) < 2, 'Airport center should remain flat');

  // Mt. Fuji (35.3606, 138.7274) should rise clearly above 3000 m
  const fujiElev = sampleTerrainElevationM(35.3606, 138.7274, AIRPORTS);
  assert.ok(fujiElev > 3200, `Expected Mt. Fuji elevation > 3200m, got ${fujiElev}`);

  // Tam Dao mountain north of Hanoi (21.4567, 105.6431) should rise above 1200 m
  const tamDaoElev = sampleTerrainElevationM(21.4567, 105.6431, AIRPORTS);
  assert.ok(tamDaoElev > 1200, `Expected Tam Dao elevation > 1200m, got ${tamDaoElev}`);
});

test('Gate Cold & Dark starts powered off (N1 = 0%), powers up with GPU, and spools up on engine start', () => {
  const vvnb = getAirportByIcao('VVNB');
  const rwy = resolveRunwayEnd(vvnb, '11R');
  const concorde = getAircraftById('concorde');

  let state = createGateColdAndDarkState(vvnb, rwy, concorde);
  assert.equal(state.coldAndDark, true);
  assert.equal(state.electricalPowerOn, false);
  assert.equal(state.enginesRunning, false);
  assert.equal(state.engineN1Pct, 0);

  const controls: FlightControlsInput = {
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    throttle: 0,
    flaps: 0,
    gearDown: true,
    speedbrake: false,
    brakes: false,
    parkingBrake: true,
    autopilot: false,
    autothrottle: false,
    ilsEnabled: false,
    apTargetHeadingDeg: rwy.headingDeg,
    apTargetAltFt: 8000,
    apTargetSpeedKt: 250,
    gpuConnected: true,
    batteryOn: true,
    apuRunning: false,
    enginesRunning: false,
  };

  // Call GPU -> electrical bus comes online immediately while engines stay at 0%
  state = stepFlightPhysics(state, controls, concorde, DEFAULT_WEATHER, 0.1);
  assert.equal(state.electricalPowerOn, true);
  assert.equal(state.gpuConnected, true);
  assert.equal(state.engineN1Pct, 0);

  // Start engines with GPU connected -> N1 spools up cleanly toward idle
  controls.enginesRunning = true;
  for (let i = 0; i < 40; i++) {
    state = stepFlightPhysics(state, controls, concorde, DEFAULT_WEATHER, 0.1);
  }
  assert.equal(state.enginesRunning, true);
  assert.ok(state.engineN1Pct >= 20, `Expected idle N1 >= 20%, got ${state.engineN1Pct}`);
});

test('aircraft cockpit avionics styles (Analog / Hybrid / Glass) and Flight Engineer seats match real aircraft', () => {
  assert.equal(getAircraftAvionicsStyle(getAircraftById('c172')), 'analog');
  assert.equal(getAircraftAvionicsStyle(getAircraftById('concorde')), 'analog');
  assert.equal(getAircraftAvionicsStyle(getAircraftById('sr71')), 'analog');

  assert.equal(getAircraftAvionicsStyle(getAircraftById('b747')), 'hybrid');
  assert.equal(getAircraftAvionicsStyle(getAircraftById('b767')), 'hybrid');
  assert.equal(getAircraftAvionicsStyle(getAircraftById('atr72')), 'hybrid');
  assert.equal(getAircraftAvionicsStyle(getAircraftById('c130')), 'hybrid');

  assert.equal(getAircraftAvionicsStyle(getAircraftById('a320')), 'glass');
  assert.equal(getAircraftAvionicsStyle(getAircraftById('b787')), 'glass');
  assert.equal(getAircraftAvionicsStyle(getAircraftById('f22')), 'glass');

  assert.equal(hasAircraftFlightEngineer(getAircraftById('concorde')), true);
  assert.equal(hasAircraftFlightEngineer(getAircraftById('b747')), true);
  assert.equal(hasAircraftFlightEngineer(getAircraftById('c130')), true);
  assert.equal(hasAircraftFlightEngineer(getAircraftById('a320')), false);
  assert.equal(hasAircraftFlightEngineer(getAircraftById('f22')), false);
});
