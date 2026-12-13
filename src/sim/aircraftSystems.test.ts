import assert from 'node:assert/strict';
import test from 'node:test';
import { AIRCRAFT_FLEET, getAircraftById } from '../data/aircraft';
import { getDefaultVariantId, getVariantsForAircraft, resolveAircraftWithVariant } from '../data/aircraftVariants';
import { getAirportByIcao, resolveRunwayEnd } from '../data/airports';
import { getAcousticEnvironmentMix } from './aircraftSoundProfile';
import {
  capWreckageSites,
  computeControlStickPose,
  computeGroundLightProjection,
  computePassengerWindowTouchFeel,
  computeRollingDigitOffsets,
  computeRollingDrumState,
  convertAltitudeValue,
  convertBaroPressureValue,
  convertDistanceValue,
  convertSpeedValue,
  convertVerticalSpeedValue,
  formatBaroPressure,
  getAircraftCapabilities,
  getCockpitControlStyle,
  getConcordeNoseKinematics,
  getUnitLabels,
  PersistedWreckageSite,
  stepSkinTemperatureC,
} from './aircraftSystems';
import {
  createInitialFlightState,
  DEFAULT_WEATHER,
  FlightControlsInput,
  stepFlightPhysics,
} from './flightPhysics';

test('Aircraft capabilities matrix enforces reverse thrust, APU, flaps, spoilers, and Concorde visor', () => {
  const a320 = getAircraftCapabilities('a320');
  assert.equal(a320.hasReverseThrust, true);
  assert.equal(a320.hasApu, true);
  assert.equal(a320.hasFlaps, true);
  assert.equal(a320.hasSpoilers, true);
  assert.equal(a320.hasDroopNoseVisor, false);

  const c172 = getAircraftCapabilities('c172');
  assert.equal(c172.hasReverseThrust, false);
  assert.equal(c172.hasApu, false);
  assert.equal(c172.hasFlaps, true);
  assert.equal(c172.hasSpoilers, false);

  const atr72 = getAircraftCapabilities('atr72');
  assert.equal(atr72.hasReverseThrust, true);
  assert.equal(atr72.hasApu, false);
  assert.equal(atr72.hasSpoilers, false);

  const concorde = getAircraftCapabilities('concorde');
  assert.equal(concorde.hasReverseThrust, true);
  assert.equal(concorde.hasApu, false);
  assert.equal(concorde.hasFlaps, false);
  assert.equal(concorde.hasSpoilers, false);
  assert.equal(concorde.hasDroopNoseVisor, true);

  const sr71 = getAircraftCapabilities('sr71');
  assert.equal(sr71.hasReverseThrust, false);
  assert.equal(sr71.hasApu, false);
  assert.equal(sr71.hasFlaps, false);
  assert.equal(sr71.hasSpoilers, false);
});

test('Concorde 4-position nose & visor kinematics map accurately', () => {
  assert.deepEqual(getConcordeNoseKinematics('UP'), { noseDroopDeg: 0, visorDeploy01: 1, label: 'UP' });
  assert.deepEqual(getConcordeNoseKinematics('VISOR'), { noseDroopDeg: 0, visorDeploy01: 0, label: 'VISOR' });
  assert.deepEqual(getConcordeNoseKinematics('5'), { noseDroopDeg: 5, visorDeploy01: 0, label: '5°' });
  assert.deepEqual(getConcordeNoseKinematics('12.5'), { noseDroopDeg: 12.5, visorDeploy01: 0, label: '12.5°' });
});

test('Standard vs Metric unit conversions are physically exact', () => {
  assert.equal(convertSpeedValue(100, 'standard'), 100);
  assert.ok(Math.abs(convertSpeedValue(100, 'metric') - 185.2) < 0.01);

  assert.equal(convertAltitudeValue(1000, 'standard'), 1000);
  assert.ok(Math.abs(convertAltitudeValue(1000, 'metric') - 304.8) < 0.01);

  assert.equal(convertVerticalSpeedValue(1000, 'standard'), 1000);
  assert.ok(Math.abs(convertVerticalSpeedValue(1000, 'metric') - 5.08) < 0.01);

  assert.equal(convertDistanceValue(10, 'standard'), 10);
  assert.ok(Math.abs(convertDistanceValue(10, 'metric') - 18.52) < 0.01);
});

test('Rolling-digit mechanical drums match exact divisions (Altimeter=20, IAS=1, Mach=0.001)', () => {
  // Altimeter step = 20 (10k, 1k, 100s + continuous 00/20/40/60/80 wheel)
  const alt1 = computeRollingDrumState(1250, 'altimeter_20');
  assert.equal(alt1.columns.length, 4);
  assert.equal(alt1.columns[0].currentLabel, '0');
  assert.equal(alt1.columns[1].currentLabel, '1');
  assert.equal(alt1.columns[2].currentLabel, '2');
  assert.equal(alt1.columns[3].currentLabel, '40');
  assert.equal(alt1.columns[3].nextLabel, '60');
  assert.ok(Math.abs(alt1.columns[3].scrollFrac - 0.5) < 1e-6);

  // Synchronized carry across 9980 -> 10000
  const altCarry = computeRollingDrumState(9990, 'altimeter_20');
  assert.equal(altCarry.columns[0].currentLabel, '0');
  assert.equal(altCarry.columns[1].currentLabel, '9');
  assert.equal(altCarry.columns[2].currentLabel, '9');
  assert.equal(altCarry.columns[3].currentLabel, '80');
  assert.equal(altCarry.columns[3].nextLabel, '00');
  assert.ok(altCarry.columns[2].scrollFrac > 0.4, 'hundreds drum should smoothly roll during 80..100');
  assert.ok(altCarry.columns[1].scrollFrac > 0.4, 'thousands drum should smoothly roll at 9990');
  assert.ok(altCarry.columns[0].scrollFrac > 0.4, 'ten-thousands drum should smoothly roll at 9990');

  // IAS / Speedometer step = 1 (4 rolling digits: 0000..9999)
  const ias1 = computeRollingDrumState(254.6, 'ias_1');
  assert.equal(ias1.columns.length, 4);
  assert.equal(ias1.columns[0].currentLabel, '0');
  assert.equal(ias1.columns[1].currentLabel, '2');
  assert.equal(ias1.columns[2].currentLabel, '5');
  assert.equal(ias1.columns[3].currentLabel, '4');
  assert.equal(ias1.columns[3].nextLabel, '5');
  assert.ok(Math.abs(ias1.columns[3].scrollFrac - 0.6) < 1e-6);

  const iasCarry = computeRollingDrumState(99.95, 'ias_1');
  assert.equal(iasCarry.columns[2].currentLabel, '9');
  assert.ok(iasCarry.columns[2].scrollFrac > 0.3, 'tens IAS wheel should smoothly carry near 99.95');

  // Machmeter step = 0.001 (X.XXX)
  const mach = computeRollingDrumState(2.0457, 'mach_0001');
  assert.equal(mach.columns.length, 4);
  assert.equal(mach.decimalAfterIndex, 0);
  assert.equal(mach.columns[0].currentLabel, '2');
  assert.equal(mach.columns[1].currentLabel, '0');
  assert.equal(mach.columns[2].currentLabel, '4');
  assert.equal(mach.columns[3].currentLabel, '5');
  assert.ok(Math.abs(mach.columns[3].scrollFrac - 0.7) < 1e-5);
});

test('Passenger window touch sensation reflects subsonic cold soak, ground neutral, Concorde Mach 2 heat, and scorching overspeed', () => {
  // 1. Ground neutral
  const ground = computePassengerWindowTouchFeel({
    skinTempC: 20,
    oatC: 20,
    mach: 0,
    altFt: 40,
    maxSkinTempC: 122,
  });
  assert.equal(ground.level, 'NEUTRAL');
  assert.ok(ground.innerPaneTempC > 18 && ground.innerPaneTempC < 25);

  // 2. Subsonic high-altitude cruise (FL360, -56°C OAT, skin ~ -26°C) -> Cold glass
  const subsonic = computePassengerWindowTouchFeel({
    skinTempC: -26,
    oatC: -56,
    mach: 0.8,
    altFt: 36000,
    maxSkinTempC: 122,
  });
  assert.equal(subsonic.level, 'COLD');
  assert.ok(subsonic.innerPaneTempC > 0 && subsonic.innerPaneTempC < 10);
  assert.ok(subsonic.frostIntensity > 0.3);

  // 3. Concorde Mach 2.02 cruise (skin ~126°C) -> Famously hot/warm glass (~55°C)
  const concordeCruise = computePassengerWindowTouchFeel({
    skinTempC: 126,
    oatC: -56.5,
    mach: 2.02,
    altFt: 58000,
    maxSkinTempC: 162,
  });
  assert.equal(concordeCruise.level, 'HOT');
  assert.ok(concordeCruise.innerPaneTempC >= 48 && concordeCruise.innerPaneTempC <= 63);
  assert.ok(concordeCruise.heatGlowIntensity > 0.5);

  // 4. Extreme thermal overspeed near meltdown -> Scorching danger
  const scorching = computePassengerWindowTouchFeel({
    skinTempC: 165,
    oatC: -40,
    mach: 2.4,
    altFt: 42000,
    maxSkinTempC: 162,
  });
  assert.equal(scorching.level, 'SCORCHING');
  assert.ok(scorching.innerPaneTempC >= 64);
});

test('Skin temperature solver heats up on extreme overspeed and triggers thermal meltdown', () => {
  const a320Caps = getAircraftCapabilities('a320');
  let temp = 15;
  let melted = false;
  for (let i = 0; i < 40; i++) {
    const res = stepSkinTemperatureC({
      currentSkinTempC: temp,
      oatC: 15,
      mach: 1.65,
      iasKt: 760,
      maxSpeedKt: 510,
      maxMach: 0.86,
      densitySigma: 0.9,
      dt: 0.5,
      capabilities: a320Caps,
    });
    temp = res.skinTempC;
    if (res.melted) {
      melted = true;
      break;
    }
  }
  assert.equal(melted, true, 'Excessive overspeed must heat skin past maxSkinTempC and trigger meltdown');
  assert.ok(temp >= a320Caps.maxSkinTempC);
});

test('stepFlightPhysics decelerates faster with reverse thrust on A320 and blocks flaps/spoilers/APU on Concorde', () => {
  const ap = getAirportByIcao('VVNB');
  const rwy = resolveRunwayEnd(ap, '11R');
  const a320 = getAircraftById('a320');

  const baseState = createInitialFlightState(ap, rwy, a320);
  baseState.speedMs = 65; // ~126 KT landing rollout
  baseState.tasKt = 126;
  baseState.iasKt = 126;
  baseState.groundSpeedKt = 126;

  const baseCtrl: FlightControlsInput = {
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    throttle: 0,
    flaps: 0,
    gearDown: true,
    speedbrake: false,
    brakes: false,
    parkingBrake: false,
    autopilot: false,
    autothrottle: false,
    ilsEnabled: false,
    apTargetHeadingDeg: rwy.headingDeg,
    apTargetAltFt: 8000,
    apTargetSpeedKt: 250,
    enginesRunning: true,
    batteryOn: true,
    reverseThrust: false,
  };

  let coastState = { ...baseState };
  let revState = { ...baseState };
  for (let i = 0; i < 80; i++) {
    coastState = stepFlightPhysics(coastState, baseCtrl, a320, DEFAULT_WEATHER, 0.05);
    revState = stepFlightPhysics(revState, { ...baseCtrl, reverseThrust: true }, a320, DEFAULT_WEATHER, 0.05);
  }
  assert.equal(revState.reverseThrustActive, true);
  assert.ok(revState.reverseThrustDeploy > 0.85);
  assert.ok(revState.speedMs < coastState.speedMs - 8, 'Reverse thrust must produce strong rollout deceleration');

  // Concorde: no APU, no flaps, no spoilers, 12.5 nose mode
  const concorde = getAircraftById('concorde');
  let cState = createInitialFlightState(ap, rwy, concorde);
  cState = stepFlightPhysics(
    cState,
    { ...baseCtrl, apuRunning: true, flaps: 3, speedbrake: true, concordeNoseMode: '12.5' },
    concorde,
    DEFAULT_WEATHER,
    0.5,
  );
  assert.equal(cState.hasApu, false);
  assert.equal(cState.apuRunning, false);
  assert.equal(cState.hasFlaps, false);
  assert.equal(cState.hasSpoilers, false);
  assert.equal(cState.concordeNoseMode, '12.5');
  assert.ok(cState.concordeNoseDroopDeg > 0);
});

test('capWreckageSites deduplicates, sorts newest-first, and caps saved crash sites', () => {
  const sites: PersistedWreckageSite[] = Array.from({ length: 20 }, (_, i) => ({
    id: `site-${i}`,
    lat: 21.2 + i * 0.01,
    lon: 105.8,
    aircraftId: 'a320',
    aircraftName: 'A320',
    cause: 'Impact',
    timestamp: 1000 + i * 100,
    melted: i % 2 === 0,
    chunks: [],
  }));
  const capped = capWreckageSites(sites, 14);
  assert.equal(capped.length, 14);
  assert.equal(capped[0].id, 'site-19');
  assert.equal(capped[13].id, 'site-6');
});

test('Radio Altimeter and Barometer (inHg vs mb) rolling drums & unit conversions work accurately', () => {
  assert.equal(getUnitLabels('standard').pressure, 'inHg');
  assert.equal(getUnitLabels('metric').pressure, 'mb');

  // Baro pressure conversion (1013.25 hPa == 29.92 inHg)
  assert.ok(Math.abs(convertBaroPressureValue(1013.25, 'standard') - 29.921) < 0.01);
  assert.equal(convertBaroPressureValue(1013.25, 'metric'), 1013.25);
  assert.equal(formatBaroPressure(1013.25, 'standard', false), '29.92 inHg');
  assert.equal(formatBaroPressure(1013.25, 'metric', false), '1013 mb');
  assert.equal(formatBaroPressure(1013.25, 'standard', true), 'STD 29.92 inHg');
  assert.equal(formatBaroPressure(1013.25, 'metric', true), 'STD 1013 mb');

  // Baro inHg drum: step = 0.01 (XX.XX, decimalAfterIndex = 1)
  const inHgDrum = computeRollingDrumState(29.924, 'baro_inhg_001');
  assert.equal(inHgDrum.columns.length, 4);
  assert.equal(inHgDrum.decimalAfterIndex, 1);
  assert.equal(inHgDrum.columns[0].currentLabel, '2');
  assert.equal(inHgDrum.columns[1].currentLabel, '9');
  assert.equal(inHgDrum.columns[2].currentLabel, '9');
  assert.equal(inHgDrum.columns[3].currentLabel, '2');
  assert.equal(inHgDrum.columns[3].nextLabel, '3');
  assert.ok(Math.abs(inHgDrum.columns[3].scrollFrac - 0.4) < 1e-5);

  // Baro mb drum: step = 1 (XXXX)
  const mbDrum = computeRollingDrumState(1013.5, 'baro_mb_1');
  assert.equal(mbDrum.columns.length, 4);
  assert.equal(mbDrum.columns[0].currentLabel, '1');
  assert.equal(mbDrum.columns[1].currentLabel, '0');
  assert.equal(mbDrum.columns[2].currentLabel, '1');
  assert.equal(mbDrum.columns[3].currentLabel, '3');
  assert.equal(mbDrum.columns[3].nextLabel, '4');
  assert.ok(Math.abs(mbDrum.columns[3].scrollFrac - 0.5) < 1e-5);

  // Radio Altimeter drum: step = 1 (0000..9999)
  const raDrum = computeRollingDrumState(345.75, 'radio_alt_1');
  assert.equal(raDrum.columns.length, 4);
  assert.equal(raDrum.columns[0].currentLabel, '0');
  assert.equal(raDrum.columns[1].currentLabel, '3');
  assert.equal(raDrum.columns[2].currentLabel, '4');
  assert.equal(raDrum.columns[3].currentLabel, '5');
  assert.equal(raDrum.columns[3].nextLabel, '6');
  assert.ok(Math.abs(raDrum.columns[3].scrollFrac - 0.75) < 1e-5);
});

test('Every aircraft family exposes >= 3 authentic variants and resolves overrides without mutating base fleet', () => {
  let totalVariants = 0;
  for (const base of AIRCRAFT_FLEET) {
    const variants = getVariantsForAircraft(base.id);
    assert.ok(variants.length >= 3, `Expected >= 3 variants for ${base.id}, got ${variants.length}`);
    totalVariants += variants.length;
    const defId = getDefaultVariantId(base.id);
    assert.equal(defId, variants[0].variantId);

    for (const v of variants) {
      const resolved = resolveAircraftWithVariant(base.id, v.variantId);
      assert.equal(resolved.id, base.id);
      assert.equal(resolved.variantId, v.variantId);
      assert.equal(resolved.glbFileName, base.glbFileName);
      assert.ok(resolved.wingspanM > 0 && resolved.lengthM > 0 && resolved.maxSpeedKt > 0);
    }
  }
  assert.ok(totalVariants >= 65, `Expected >= 65 total aircraft variants, got ${totalVariants}`);

  // Specific variant override checks (e.g., C172S G1000 Glass vs C172N Analog, B747 VC-25A)
  const c172Glass = resolveAircraftWithVariant('c172', 'c172s-g1000');
  assert.equal(c172Glass.avionicsStyle, 'glass');
  const c172Analog = resolveAircraftWithVariant('c172', 'c172n-steam');
  assert.equal(c172Analog.avionicsStyle, 'analog');
  const af1 = resolveAircraftWithVariant('b747', 'vc25a');
  assert.match(af1.name, /VC-25A|Air Force One/i);
});

test('Interior (cockpit/window) acoustics differ distinctly from exterior (chase/wing/tower) acoustics', () => {
  const cockpit = getAcousticEnvironmentMix('cockpit');
  const windowCam = getAcousticEnvironmentMix('window');
  const chase = getAcousticEnvironmentMix('chase');
  const wing = getAcousticEnvironmentMix('wing');
  const tower = getAcousticEnvironmentMix('tower');

  // Interior vs exterior classification
  assert.equal(cockpit.isInterior, true);
  assert.equal(windowCam.isInterior, true);
  assert.equal(chase.isInterior, false);
  assert.equal(wing.isInterior, false);

  // Fuselage acoustic insulation muffles high frequencies inside vs open-air outside
  assert.ok(windowCam.fuselageLowpassHz < cockpit.fuselageLowpassHz);
  assert.ok(cockpit.fuselageLowpassHz < 1200);
  assert.ok(chase.fuselageLowpassHz > 7000);
  assert.ok(wing.fuselageLowpassHz > 6000);

  // Engine roar & afterburner are substantially louder outside than inside
  assert.ok(cockpit.engineGainMult < chase.engineGainMult * 0.5);
  assert.ok(cockpit.afterburnerMult < chase.afterburnerMult * 0.35);

  // Avionics 400Hz hum & pressurized cabin airflow exist inside only, zero outside
  assert.ok(cockpit.avionicsFanGain > 0);
  assert.ok(windowCam.cabinAirflowGain > cockpit.cabinAirflowGain);
  assert.equal(chase.avionicsFanGain, 0);
  assert.equal(chase.cabinAirflowGain, 0);

  // Touchdown acoustics: inside feels heavy gear thud with muffled tire chirp; outside has loud sharp tire screech
  assert.ok(cockpit.touchdownThudMult > chase.touchdownThudMult);
  assert.ok(cockpit.touchdownTireMult < chase.touchdownTireMult * 0.5);

  // Sonic boom: subtle transonic bump inside supersonic cockpit vs booming double shock outside
  assert.ok(cockpit.sonicBoomMult < chase.sonicBoomMult * 0.3);
  assert.ok(tower.engineGainMult < chase.engineGainMult);
});

test('Rolling digital & drum offsets strictly move DOWN (+Y) as value increases and UP (-Y) as value decreases', () => {
  const rowStep = 100;
  // Value increasing: 100.0 -> 100.3 -> 100.7
  const d0 = computeRollingDrumState(100.0, 'ias_1').columns[3];
  const d1 = computeRollingDrumState(100.3, 'ias_1').columns[3];
  const d2 = computeRollingDrumState(100.7, 'ias_1').columns[3];

  const o0 = computeRollingDigitOffsets(d0.scrollFrac, rowStep);
  const o1 = computeRollingDigitOffsets(d1.scrollFrac, rowStep);
  const o2 = computeRollingDigitOffsets(d2.scrollFrac, rowStep);

  // At scrollFrac = 0: nextLabel ('1') starts ABOVE (-100), currentLabel ('0') at 0, prevLabel ('9') BELOW (+100)
  assert.equal(o0.nextY, -100);
  assert.equal(o0.currentY, 0);
  assert.equal(o0.prevY, 100);

  // As value INCREASES, ALL three digits move strictly DOWNWARD (+Y increases!)
  assert.ok(o1.nextY > o0.nextY && o2.nextY > o1.nextY, 'Higher digit must slide DOWN from top on increase');
  assert.ok(o1.currentY > o0.currentY && o2.currentY > o1.currentY, 'Current digit must slide DOWN out bottom on increase');
  assert.ok(o1.prevY > o0.prevY && o2.prevY > o1.prevY);

  // As value DECREASES (100.7 -> 100.3 -> 100.0), digits move strictly UPWARD (-Y decreases!)
  assert.ok(o1.currentY < o2.currentY && o0.currentY < o1.currentY, 'Digits must slide UP on decrease');
  assert.ok(o1.nextY < o2.nextY && o0.nextY < o1.nextY);
});

test('Every aircraft family maps to distinct detailed 3D stick/yoke silhouettes with non-inverted pitch & right-handed roll', () => {
  const seenStyles = new Set<string>();
  for (const spec of AIRCRAFT_FLEET) {
    const style = getCockpitControlStyle(spec.id);
    seenStyles.add(style);

    // Pull back (Key S / pitchInput = +1 -> nose UP):
    // Floor column/stick MUST rotate +X (top pulls BACK toward pilot +Z), or push-pull yoke slides +Z OUT toward pilot!
    const pullUp = computeControlStickPose(style, 1, 0);
    if (style === 'cessna-pushpull') {
      assert.ok(pullUp.pushPullZ > 0, `Cessna push-pull yoke must pull OUT (+Z) when pulling back`);
    } else {
      assert.ok(pullUp.pitchRotX > 0, `${spec.id} (${style}) must tilt BACK (+rotX) when pulling back (pitchInput=+1)`);
    }

    // Push forward (Key W / pitchInput = -1 -> nose DOWN):
    const pushDown = computeControlStickPose(style, -1, 0);
    if (style === 'cessna-pushpull') {
      assert.ok(pushDown.pushPullZ < 0, `Cessna push-pull yoke must push IN (-Z) when pushing forward`);
    } else {
      assert.ok(pushDown.pitchRotX < 0, `${spec.id} (${style}) must tilt FORWARD (-rotX) when pushing forward (pitchInput=-1)`);
    }

    // Bank right (Key D / rollInput = +1 -> right wing DOWN):
    // Right-handed rotation around +Z (pointing back toward pilot) requires negative rotZ so top tilts RIGHT / wheel turns CLOCKWISE!
    const rollRight = computeControlStickPose(style, 0, 1);
    const rollLeft = computeControlStickPose(style, 0, -1);
    assert.ok(rollRight.rollRotZ < 0, `${spec.id} (${style}) must tilt/rotate RIGHT (rotZ < 0) on rollInput=+1`);
    assert.ok(rollLeft.rollRotZ > 0, `${spec.id} (${style}) must tilt/rotate LEFT (rotZ > 0) on rollInput=-1`);
  }

  // Verify all 10 distinct aircraft-family silhouettes are represented across the fleet!
  assert.equal(seenStyles.size, 10);
  assert.equal(getCockpitControlStyle('a320'), 'airbus-sidestick');
  assert.equal(getCockpitControlStyle('b747'), 'boeing-classic-yoke');
  assert.equal(getCockpitControlStyle('b787'), 'boeing-modern-yoke');
  assert.equal(getCockpitControlStyle('concorde'), 'concorde-ramshorn');
  assert.equal(getCockpitControlStyle('g650'), 'gulfstream-myoke');
  assert.equal(getCockpitControlStyle('c172'), 'cessna-pushpull');
  assert.equal(getCockpitControlStyle('atr72'), 'atr-yoke');
  assert.equal(getCockpitControlStyle('c130'), 'c130-wheel');
  assert.equal(getCockpitControlStyle('f16'), 'fighter-sidestick');
  assert.equal(getCockpitControlStyle('su57'), 'fighter-centerstick');
  assert.equal(getCockpitControlStyle('sr71'), 'fighter-centerstick');
});

test('Landing & taxi ground lights project only onto ground, dimming strictly with illuminated area and atmospheric resistance', () => {
  const base = {
    kind: 'landing' as const,
    enabled: true,
    electricalPowerOn: true,
    aglM: 0,
    lampHeightAboveGearM: 2.2,
    lampForwardOffsetM: 3.0,
    pitchDeg: 0,
    rollDeg: 0,
    visibilityM: 10000,
    precipMm: 0,
    weatherCondition: 'CLEAR' as const,
    dayFactor: 0, // night
  };

  // 1. On ground at night -> bright focused runway pool
  const groundClear = computeGroundLightProjection(base);
  assert.equal(groundClear.visible, true);
  assert.ok(groundClear.areaM2 > 20 && groundClear.brightness > 0.35);

  // 2. Climbing higher expands illuminated ground area A and strictly reduces brightness (1 / Area flux conservation!)
  const lowClimb = computeGroundLightProjection({ ...base, aglM: 18 });
  const highClimb = computeGroundLightProjection({ ...base, aglM: 65 });
  assert.equal(lowClimb.visible, true);
  assert.equal(highClimb.visible, true);
  assert.ok(lowClimb.areaM2 > groundClear.areaM2, 'Higher AGL must spread light over a larger ground area');
  assert.ok(highClimb.areaM2 > lowClimb.areaM2);
  assert.ok(lowClimb.brightness < groundClear.brightness, 'Brightness must decrease as illuminated area expands');
  assert.ok(highClimb.brightness < lowClimb.brightness);

  // 3. Atmospheric resistance (low visibility / fog / heavy rain / storm) strictly attenuates brightness via Beer-Lambert law!
  const rainyFog = computeGroundLightProjection({
    ...base,
    aglM: 12,
    visibilityM: 600,
    precipMm: 14,
    weatherCondition: 'STORM',
  });
  const clearSameAlt = computeGroundLightProjection({ ...base, aglM: 12 });
  assert.ok(rainyFog.atmosphericTransmission < clearSameAlt.atmosphericTransmission);
  assert.ok(
    rainyFog.brightness < clearSameAlt.brightness * 0.65,
    'Heavy fog/rain atmospheric resistance must significantly dim ground pool brightness',
  );

  // 4. Pitching nose UP into the sky so beam never intersects ground -> no ground projection at all!
  const pitchedUpSkyward = computeGroundLightProjection({ ...base, pitchDeg: 10 });
  assert.equal(pitchedUpSkyward.visible, false);
  assert.equal(pitchedUpSkyward.brightness, 0);

  // 5. High altitude above ground -> completely invisible (no mid-air cone!)
  const cruiseAlt = computeGroundLightProjection({ ...base, aglM: 400 });
  assert.equal(cruiseAlt.visible, false);
  assert.equal(cruiseAlt.brightness, 0);

  // 6. Taxi light illuminates a shorter, closer ground area than landing light & turns off cleanly when disabled/unpowered
  const taxiGround = computeGroundLightProjection({
    ...base,
    kind: 'taxi',
    lampHeightAboveGearM: 1.1,
    lampForwardOffsetM: 11,
  });
  assert.equal(taxiGround.visible, true);
  assert.ok(taxiGround.forwardDistM < groundClear.forwardDistM);
  const disabled = computeGroundLightProjection({ ...base, enabled: false });
  assert.equal(disabled.visible, false);
});


