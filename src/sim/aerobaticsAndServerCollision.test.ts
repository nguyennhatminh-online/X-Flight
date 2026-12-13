import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getAircraftById } from '../data/aircraft';
import { getAirportByIcao } from '../data/airports';
import { quatFromHeadingPitchRoll, extractBasisAndAngles } from './attitudeMath';
import {
  createInitialFlightState,
  FlightControlsInput,
  stepFlightPhysics,
  WeatherState,
} from './flightPhysics';
import { detectServerMidAirCollisions, ServerPilotState } from './serverCollision';
import {
  buildBruTileSatelliteFallbackUrl,
  buildSharpMapTileUrl,
  tileToEpsg3857Bbox,
} from './sharpMap';

const CALM_WEATHER: WeatherState = {
  metar: 'KJFK 121200Z 00000KT 10SM SKC 15/05 A2992',
  windDirDeg: 0,
  windSpeedKt: 0,
  visibilityM: 16000,
  cloudCoverPct: 0,
  precipMm: 0,
  tempC: 15,
  dewpointC: 5,
  qnhHpa: 1013,
  condition: 'CLEAR',
  source: 'fallback',
};

function makeAirborneFighter(headingDeg: number, pitchDeg: number, rollDeg: number, speedKt = 340) {
  const airport = getAirportByIcao('KJFK');
  const runway = airport.runways[0];
  const fighter = getAircraftById('f22');
  const st = createInitialFlightState(airport, runway, fighter);
  st.onGround = false;
  st.y = 3200; // ~10,500 ft
  st.altFt = 10500;
  st.aglFt = 10500;
  st.speedMs = speedKt / 1.94384;
  st.tasKt = speedKt;
  st.iasKt = speedKt * 0.88;
  st.groundSpeedKt = speedKt;
  st.gearDeploy = 0;
  st.headingDeg = headingDeg;
  st.pitchDeg = pitchDeg;
  st.rollDeg = rollDeg;
  const q = quatFromHeadingPitchRoll(headingDeg, pitchDeg, rollDeg);
  st.qx = q.x;
  st.qy = q.y;
  st.qz = q.z;
  st.qw = q.w;
  const basis = extractBasisAndAngles(q);
  st.inverted = basis.inverted;
  return { fighter, st };
}

function makeManualControls(overrides: Partial<FlightControlsInput> = {}): FlightControlsInput {
  return {
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    throttle: 0.9,
    flaps: 0,
    gearDown: false,
    speedbrake: false,
    brakes: false,
    parkingBrake: false,
    autopilot: false,
    autothrottle: false,
    ilsEnabled: false,
    apTargetHeadingDeg: 0,
    apTargetAltFt: 10000,
    apTargetSpeedKt: 340,
    ...overrides,
  };
}

describe('Unconstrained 360-degree quaternion pitch & roll physics', () => {
  it('pitches nose DOWN toward earth (Split-S) when pulling stick back while inverted at 180° bank', () => {
    let { fighter, st } = makeAirborneFighter(90, 0, 180, 340);
    assert.equal(st.inverted, true, 'aircraft starts inverted at 180° bank');

    const ctrl = makeManualControls({ pitchInput: 1.0, throttle: 0.9 });
    const startAlt = st.altFt;
    let minPitch = 90;
    let minVsFpm = 0;
    let earlyPitch = 0;
    for (let i = 0; i < 45; i++) {
      st = stepFlightPhysics(st, ctrl, fighter, CALM_WEATHER, 1 / 30);
      if (st.pitchDeg < minPitch) minPitch = st.pitchDeg;
      if (st.vsFpm < minVsFpm) minVsFpm = st.vsFpm;
      if (i === 14) earlyPitch = st.pitchDeg; // after 0.5s of pulling back inverted
    }

    assert.ok(Number.isFinite(st.pitchDeg) && Number.isFinite(st.rollDeg), 'angles remain finite');
    assert.ok(
      earlyPitch < -20,
      `after 0.5s pulling stick back inverted, nose must pitch steeply DOWN toward earth, got earlyPitch=${earlyPitch.toFixed(1)}`,
    );
    assert.ok(
      minPitch < -55,
      `continuing inverted pull-back must plunge past -55° into a Split-S dive, got minPitch=${minPitch.toFixed(1)}`,
    );
    assert.ok(
      minVsFpm < -5000,
      `pulling stick back while inverted must descend rapidly, got minVsFpm=${minVsFpm.toFixed(0)}`,
    );
    assert.ok(st.altFt < startAlt - 200, 'altitude decreases substantially during inverted Split-S pull-through');
  });

  it('pitches nose UP toward sky when pushing stick forward while inverted at 180° bank', () => {
    let { fighter, st } = makeAirborneFighter(90, 0, 180, 340);
    const ctrl = makeManualControls({ pitchInput: -1.0, throttle: 0.95 });
    for (let i = 0; i < 35; i++) {
      st = stepFlightPhysics(st, ctrl, fighter, CALM_WEATHER, 1 / 30);
    }

    assert.ok(
      st.pitchDeg > 12,
      `pushing stick forward while inverted must pitch nose UP toward sky, got pitchDeg=${st.pitchDeg.toFixed(1)}`,
    );
    assert.ok(
      st.vsFpm > 600,
      `pushing stick forward while inverted must climb, got vsFpm=${st.vsFpm.toFixed(0)}`,
    );
  });

  it('carves sharply RIGHT (heading turn, not vertical climb) when pulling stick back at 90° right bank', () => {
    let { fighter, st } = makeAirborneFighter(0, 0, 90, 360);
    const ctrl = makeManualControls({ pitchInput: 1.0, throttle: 1.0 });
    for (let i = 0; i < 45; i++) {
      st = stepFlightPhysics(st, ctrl, fighter, CALM_WEATHER, 1 / 30);
    }

    // Heading started at 0°; pulling back at 90° right bank must pull nose strongly clockwise (>25°)
    assert.ok(
      st.headingDeg > 25 && st.headingDeg < 180,
      `pulling stick back at 90° right bank must turn right, got headingDeg=${st.headingDeg.toFixed(1)}`,
    );
    assert.ok(
      Math.abs(st.pitchDeg) < 25,
      `pulling stick back at 90° bank should carve horizontally, not shoot straight up, got pitchDeg=${st.pitchDeg.toFixed(1)}`,
    );
  });

  it('completes a full unconstrained 360-degree vertical inside loop passing over the top inverted', () => {
    let { fighter, st } = makeAirborneFighter(0, 0, 0, 420);
    const ctrl = makeManualControls({ pitchInput: 1.0, throttle: 1.0 });

    let maxPitch = -90;
    let minPitch = 90;
    let sawInverted = false;
    let returnedUprightAfterInverted = false;

    for (let i = 0; i < 450; i++) {
      st = stepFlightPhysics(st, ctrl, fighter, CALM_WEATHER, 1 / 30);
      assert.ok(Number.isFinite(st.qx) && Number.isFinite(st.qw), 'quaternion stays finite');
      if (st.pitchDeg > maxPitch) maxPitch = st.pitchDeg;
      if (st.pitchDeg < minPitch) minPitch = st.pitchDeg;
      if (st.inverted) sawInverted = true;
      if (sawInverted && !st.inverted && st.pitchDeg > -25 && st.pitchDeg < 25) {
        returnedUprightAfterInverted = true;
        break;
      }
    }

    assert.ok(maxPitch > 75, `must exceed 75° pitch climb without clamp, got maxPitch=${maxPitch.toFixed(1)}`);
    assert.ok(sawInverted, 'must pass smoothly over the top into inverted flight');
    assert.ok(minPitch < -60, `must pull smoothly through steep dive on backside of loop, got minPitch=${minPitch.toFixed(1)}`);
    assert.ok(returnedUprightAfterInverted, 'must complete full 360° loop back to upright flight');
  });

  it('completes a continuous unconstrained 360-degree aileron roll without clamping', () => {
    let { fighter, st } = makeAirborneFighter(0, 0, 0, 350);
    const ctrl = makeManualControls({ rollInput: 1.0, throttle: 0.85 });

    let sawPast90 = false;
    let sawInverted = false;
    let sawNegativeAfterInverted = false;

    for (let i = 0; i < 300; i++) {
      st = stepFlightPhysics(st, ctrl, fighter, CALM_WEATHER, 1 / 30);
      if (st.rollDeg > 95) sawPast90 = true;
      if (st.inverted) sawInverted = true;
      if (sawInverted && st.rollDeg < -45) {
        sawNegativeAfterInverted = true;
        break;
      }
    }

    assert.ok(sawPast90, 'roll must surpass old 78° clamp');
    assert.ok(sawInverted, 'roll must pass smoothly through 180° inverted');
    assert.ok(sawNegativeAfterInverted, 'roll must wrap continuously past ±180° into full 360°');
  });
});

describe('SharpMap API EPSG:3857 tile & WMS URL generation', () => {
  it('computes exact Web Mercator EPSG:3857 bounding box for Z0 world tile', () => {
    const bbox = tileToEpsg3857Bbox(0, 0, 0);
    assert.ok(Math.abs(bbox.minX + 20037508.342789244) < 1e-3);
    assert.ok(Math.abs(bbox.maxX - 20037508.342789244) < 1e-3);
    assert.ok(Math.abs(bbox.minY + 20037508.342789244) < 1e-3);
    assert.ok(Math.abs(bbox.maxY - 20037508.342789244) < 1e-3);
  });

  it('builds SharpMap WMS GetMap EPSG:3857 URL and XYZ template URLs', () => {
    const wmsUrl = buildSharpMapTileUrl(
      'https://maps.example.org/sharpmap/wms.ashx?LAYERS=satellite',
      11,
      1626,
      898,
      'test-key',
    );
    assert.ok(wmsUrl.includes('SERVICE=WMS'));
    assert.ok(wmsUrl.includes('REQUEST=GetMap'));
    assert.ok(wmsUrl.includes('SRS=EPSG:3857'));
    assert.ok(wmsUrl.includes('BBOX='));
    assert.ok(wmsUrl.includes('apikey=test-key'));

    const xyzUrl = buildSharpMapTileUrl(
      'https://maps.example.org/tiles/{z}/{x}/{y}.png',
      11,
      1626,
      898,
    );
    assert.equal(xyzUrl, 'https://maps.example.org/tiles/11/1626/898.png');

    const fallback = buildBruTileSatelliteFallbackUrl(11, 1626, 898);
    assert.ok(fallback.includes('/tile/11/898/1626'));
  });
});

describe('Server-authoritative online dual-aircraft collision detection', () => {
  function makePilot(overrides: Partial<ServerPilotState>): ServerPilotState {
    return {
      id: 'pilot-a',
      callsign: 'AAL101',
      aircraftId: 'b738',
      lat: 40.6413,
      lon: -73.7781,
      altFt: 5000,
      headingDeg: 90,
      speedKt: 280,
      crashed: false,
      hullIntegrityPct: 100,
      boardedHostId: null,
      ...overrides,
    };
  }

  it('destroys BOTH online aircraft simultaneously on direct mid-air ramming', () => {
    const a = makePilot({ id: 'p-a', callsign: 'AAL101', headingDeg: 90, speedKt: 310 });
    const b = makePilot({ id: 'p-b', callsign: 'DAL202', headingDeg: 270, speedKt: 310 });
    const cooldowns = new Map<string, number>();

    const events = detectServerMidAirCollisions([a, b], cooldowns, 10000);
    assert.equal(events.length, 1, 'should detect exactly 1 collision event');
    const ev = events[0];
    assert.equal(ev.pilotA.fatal, true, 'Pilot A MUST be destroyed');
    assert.equal(ev.pilotB.fatal, true, 'Pilot B MUST be destroyed');
    assert.equal(ev.pilotA.newHullIntegrityPct, 0);
    assert.equal(ev.pilotB.newHullIntegrityPct, 0);
    assert.ok(ev.broadcastText.includes('AAL101') && ev.broadcastText.includes('DAL202'));
  });

  it('does NOT collide a passenger who has boarded another pilot aircraft', () => {
    const host = makePilot({ id: 'host-1', callsign: 'SIA321' });
    const passenger = makePilot({
      id: 'pax-2',
      callsign: 'PAX007',
      boardedHostId: 'host-1',
    });
    const events = detectServerMidAirCollisions([host, passenger], new Map(), 10000);
    assert.equal(events.length, 0, 'boarded passenger must never collide with host aircraft');
  });

  it('damages BOTH aircraft symmetrically on an outer wingtip graze', () => {
    // B738 wingspan ~35.8m -> combined span ~35.8m. Offset ~30m laterally (~84% of combined span)
    const a = makePilot({ id: 'p-a', callsign: 'GOL1907', lat: 40.6413, lon: -73.7781, speedKt: 240, headingDeg: 0 });
    const b = makePilot({
      id: 'p-b',
      callsign: 'N600XL',
      lat: 40.6413,
      lon: -73.7781 + 30 / (111320 * Math.cos((40.6413 * Math.PI) / 180)),
      speedKt: 240,
      headingDeg: 10,
    });
    const events = detectServerMidAirCollisions([a, b], new Map(), 20000);
    assert.equal(events.length, 1);
    const ev = events[0];
    assert.equal(ev.pilotA.fatal, false);
    assert.equal(ev.pilotB.fatal, false);
    assert.ok(ev.pilotA.hullDamagePct > 0 && ev.pilotB.hullDamagePct > 0, 'both aircraft take wingtip damage');
  });
});
