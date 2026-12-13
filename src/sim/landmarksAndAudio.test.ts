import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AIRCRAFT_FLEET, getAircraftById } from '../data/aircraft';
import { getAirportByIcao } from '../data/airports';
import { getAircraftSoundProfile } from './aircraftSoundProfile';
import { buildStructureStatusList } from './destructibleWorld';
import {
  buildSingleIconicLandmark,
  getIconicLandmarksForAirport,
  getNearbyUniqueLandmarks,
  GLOBAL_ICONIC_LANDMARKS,
} from './iconicLandmarks';

test('all 20 fleet aircraft have distinct acoustic profiles, noise dB scaling, and landing touchdown signatures', () => {
  const c172 = getAircraftSoundProfile(getAircraftById('c172'));
  const g650 = getAircraftSoundProfile(getAircraftById('g650'));
  const a320 = getAircraftSoundProfile(getAircraftById('a320'));
  const b747 = getAircraftSoundProfile(getAircraftById('b747'));
  const a380 = getAircraftSoundProfile(getAircraftById('a380'));
  const f22 = getAircraftSoundProfile(getAircraftById('f22'));
  const concorde = getAircraftSoundProfile(getAircraftById('concorde'));
  const sr71 = getAircraftSoundProfile(getAircraftById('sr71'));

  // Authentic acoustic loudness progression (dB & perceptual gain)
  assert.ok(c172.noiseDb < g650.noiseDb, 'C172 should be quieter than G650');
  assert.ok(g650.noiseDb < a320.noiseDb, 'G650 business jet should be quieter than A320');
  assert.ok(a320.noiseDb < b747.noiseDb, 'A320 should be quieter than 4-engine B747');
  assert.ok(b747.noiseDb < f22.noiseDb, 'Commercial B747 should be quieter than F-22 fighter');
  assert.ok(f22.noiseDb < sr71.noiseDb, 'SR-71 Mach 3 turbojet should be loudest in fleet');
  assert.ok(c172.noiseGainScale < a320.noiseGainScale && a320.noiseGainScale < sr71.noiseGainScale);

  // Distinct touchdown bogie tire chirps & gear thuds
  assert.equal(c172.bogieChirps, 1);
  assert.equal(a320.bogieChirps, 2);
  assert.equal(b747.bogieChirps, 3);
  assert.equal(a380.bogieChirps, 3);
  assert.equal(concorde.bogieChirps, 3);
  assert.ok(a380.gearThudGain > c172.gearThudGain * 2.5);
  assert.equal(c172.hasThrustReverser, false);
  assert.equal(a320.hasThrustReverser, true);
  assert.ok(f22.afterburnerRoar > 0.8);

  // Every aircraft in fleet resolves valid finite parameters
  for (const ac of AIRCRAFT_FLEET) {
    const p = getAircraftSoundProfile(ac);
    assert.ok(p.noiseDb >= 65 && p.noiseDb <= 125, `${ac.id} noiseDb out of bounds: ${p.noiseDb}`);
    assert.ok(p.tireChirpHz[0] > p.tireChirpHz[1], `${ac.id} tire chirp pitch should sweep down`);
    assert.ok(p.baseFreqHz[1] > p.baseFreqHz[0], `${ac.id} engine pitch should rise with N1`);
  }
});

test('Prince Palace Hotel Bangkok exists ONCE globally at exact GPS coordinates with 10-story podium + 2 round + 1 rect towers', () => {
  const allPph = GLOBAL_ICONIC_LANDMARKS.filter((l) => l.type === 'prince-palace-hotel');
  assert.equal(allPph.length, 1, 'Prince Palace Hotel must exist ONLY ONCE globally (no duplicates)');
  const pph = allPph[0];
  assert.ok(Math.abs(pph.lat - 13.7534) < 0.01 && Math.abs(pph.lon - 100.517) < 0.01);
  assert.equal(pph.podiumFloors, 10);
  assert.equal(pph.roundTowers, 2);
  assert.equal(pph.rectTowers, 1);

  // Both VTBS and VTBD see the SAME single original instance by ID
  const vtbs = getAirportByIcao('VTBS');
  const vtbd = getAirportByIcao('VTBD');
  const nearVtbs = getIconicLandmarksForAirport(vtbs).find((l) => l.id === pph.id);
  const nearVtbd = getIconicLandmarksForAirport(vtbd).find((l) => l.id === pph.id);
  assert.ok(nearVtbs && nearVtbd && nearVtbs.id === nearVtbd.id);

  const disposables = { geometries: [] as THREE.BufferGeometry[], materials: [] as THREE.Material[] };
  const built = buildSingleIconicLandmark(pph, 0, 0, 0, disposables);
  assert.ok(built.destructible.id === pph.id);
  assert.ok(built.destructible.tiers && built.destructible.tiers.length === 3);
  assert.ok(disposables.geometries.length > 10);
  disposables.geometries.forEach((g) => g.dispose());
  disposables.materials.forEach((m) => m.dispose());
});

test('every global landmark has unique ID, authentic real-world GPS coordinates, and zero cloned duplicates', () => {
  const ids = new Set<string>();
  for (const lm of GLOBAL_ICONIC_LANDMARKS) {
    assert.ok(!ids.has(lm.id), `Duplicate landmark ID found: ${lm.id}`);
    ids.add(lm.id);
    assert.ok(lm.lat >= -85 && lm.lat <= 85, `${lm.id} invalid lat`);
    assert.ok(lm.lon >= -180 && lm.lon <= 180, `${lm.id} invalid lon`);
  }

  // World Trade Center Twin Towers exist ONCE in Manhattan (40.7127, -74.0134)
  const wtcTowers = GLOBAL_ICONIC_LANDMARKS.filter((l) => l.type === 'wtc-tower');
  assert.equal(wtcTowers.length, 2, 'Exactly 2 WTC Twin Towers (North & South) globally');
  assert.ok(wtcTowers.every((t) => Math.abs(t.lat - 40.712) < 0.01 && Math.abs(t.lon - -74.013) < 0.01));

  // Verify real-world proximity lookup for major world landmarks
  assert.ok(getNearbyUniqueLandmarks(3.1579, 101.7116, 10).some((l) => l.type === 'petronas-twin-towers'));
  assert.ok(getNearbyUniqueLandmarks(43.6426, -79.3871, 10).some((l) => l.type === 'cn-tower'));
  assert.ok(getNearbyUniqueLandmarks(29.9792, 31.1342, 10).some((l) => l.type === 'giza-pyramid'));
  assert.ok(getNearbyUniqueLandmarks(-22.9519, -43.2105, 10).some((l) => l.type === 'christ-redeemer'));

  // Remote ocean coordinate must return ZERO fake fallback landmarks
  assert.equal(getNearbyUniqueLandmarks(0, -160, 50).length, 0);
});

test('buildStructureStatusList tracks Twin Towers & impacted landmarks cleanly for compact corner crash card', () => {
  const list = buildStructureStatusList(
    [
      {
        id: 'KJFK-twin-tower-0',
        label: 'World Trade Center North (Tower 1)',
        kind: 'twin-tower',
        collapsed: true,
        damaged: true,
        collapseProgress: 0.64,
      },
      {
        id: 'KJFK-twin-tower-1',
        label: 'World Trade Center South (Tower 2)',
        kind: 'twin-tower',
        collapsed: false,
        damaged: false,
        collapseProgress: 0,
      },
      {
        id: 'KJFK-rwy-light-1',
        label: 'RWY 31L Edge Light',
        kind: 'runway-light',
        collapsed: false,
        damaged: false,
        collapseProgress: 0,
      },
    ],
    'KJFK-twin-tower-0',
  );

  assert.equal(list.length, 2, 'Should include Twin Towers and exclude intact runway lights');
  assert.equal(list[0].id, 'KJFK-twin-tower-0');
  assert.equal(list[0].condition, 'COLLAPSED');
  assert.equal(list[0].collapsePct, 64);
  assert.equal(list[0].struckByPlayer, true);
  assert.equal(list[1].id, 'KJFK-twin-tower-1');
  assert.equal(list[1].condition, 'INTACT');
});
