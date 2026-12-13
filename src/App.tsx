import { useCallback, useEffect, useRef, useState } from 'react';
import { AircraftId, hasAircraftFlightEngineer } from './data/aircraft';
import { getDefaultVariantId, resolveAircraftWithVariant } from './data/aircraftVariants';
import { AirportSpec, getAirportByIcao, registerDynamicAirport, resolveRunwayEnd } from './data/airports';
import {
  CameraMode,
  FlightCanvas,
  FlightCanvasHandle,
  GamePhase,
  HudTelemetrySnapshot,
  TimeScale,
} from './components/FlightCanvas';
import { ActiveDrawer, FlightHud } from './components/FlightHud';
import { SatelliteMapDrawer } from './components/SatelliteMapDrawer';
import { SettingsDrawer } from './components/SettingsDrawer';
import { StatusModals } from './components/StatusModals';
import { TacticalDrawers } from './components/TacticalDrawers';
import { TitleDispatchScreen } from './components/TitleDispatchScreen';
import { TouchJoystick } from './components/TouchJoystick';
import { AtcMessage, AtcRequestType, formatUtcTime, generateAtcExchange } from './sim/atc';
import {
  createDefaultAircraftLights,
  createInitialFlightState,
  DEFAULT_WEATHER,
  FlightControlsInput,
  FlightState,
  SpawnMode,
  WeatherState,
} from './sim/flightPhysics';
import { evaluateIlsAndMarkers } from './sim/ilsAndMarkers';
import { MultiplayerClient } from './sim/multiplayerClient';
import { buildFlightPlan, FlightPlan, haversineNm } from './sim/navigation';
import { GraphicsQuality } from './sim/satelliteWorld';
import { computeSolarEnvironment } from './sim/solarTime';
import { TrafficContact } from './sim/tcas';
import { evaluateConflictZoneThreat } from './sim/conflictZones';
import { WaterDistressPing } from './sim/waterRescue';
import {
  appendPersistedWreckageSite,
  capWreckageSites,
  loadPersistedWreckage,
  PersistedWreckageSite,
  savePersistedWreckageSites,
  UnitSystem,
} from './sim/aircraftSystems';

const TIME_SCALE_ORDER: TimeScale[] = [1, 2, 5, 10, 20];

export default function App() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [phase, setPhase] = useState<GamePhase>(autostart ? 'playing' : 'title');
  const [callsign, setCallsign] = useState('HVN320');
  const [airportIcao, setAirportIcao] = useState('VVNB');
  const [runwayId, setRunwayId] = useState('11R');
  const [aircraftId, setAircraftId] = useState<AircraftId>('a320');
  const [variantId, setVariantId] = useState<string>(() => getDefaultVariantId('a320'));
  const [spawnMode, setSpawnMode] = useState<SpawnMode>('runway');
  const [cameraMode, setCameraMode] = useState<CameraMode>('cockpit');
  const [muted, setMuted] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [mouseControlEnabled, setMouseControlEnabled] = useState(false);
  const [timeScale, setTimeScale] = useState<TimeScale>(1);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>('high');
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(() => {
    if (typeof window === 'undefined') return 'standard';
    const saved = window.localStorage.getItem('aeroglobal_unit_system');
    return saved === 'metric' ? 'metric' : 'standard';
  });
  const [persistedWreckage, setPersistedWreckage] = useState<PersistedWreckageSite[]>(() =>
    loadPersistedWreckage(),
  );
  const [timeOffsetHours, setTimeOffsetHours] = useState<number>(0);
  const [touchJoystickEnabled, setTouchJoystickEnabled] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
      navigator.maxTouchPoints > 0
    );
  });
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>(null);

  const airport = getAirportByIcao(airportIcao);
  const runway = resolveRunwayEnd(airport, runwayId);
  const aircraft = resolveAircraftWithVariant(aircraftId, variantId);

  const [weather, setWeather] = useState<WeatherState>(DEFAULT_WEATHER);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [flightPlan, setFlightPlan] = useState<FlightPlan | null>(() =>
    buildFlightPlan('VVNB', 'VVTS', 34000, 450, '11R', '25R'),
  );
  const [lnavEnabled, setLnavEnabled] = useState(true);
  const [atcLog, setAtcLog] = useState<AtcMessage[]>([]);

  // Live Multiplayer State (Zero AI — Online Pilots Only + Boarding + SAR Water Distress Pings!)
  const [mpConnected, setMpConnected] = useState(false);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [onlineCount, setOnlineCount] = useState(1);
  const [trafficContacts, setTrafficContacts] = useState<TrafficContact[]>([]);
  const [distressPings, setDistressPings] = useState<WaterDistressPing[]>([]);
  const [boardedHostId, setBoardedHostId] = useState<string | null>(null);
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const boardedContact = boardedHostId
    ? trafficContacts.find((c) => c.id === boardedHostId && !c.crashed) ?? null
    : null;

  // Crash Snapshot
  const [crashSnapshot, setCrashSnapshot] = useState<FlightState | null>(null);

  // Throttled HUD telemetry snapshot
  const [telemetry, setTelemetry] = useState<HudTelemetrySnapshot>(() => {
    const initState = createInitialFlightState(airport, runway, aircraft);
    return {
      state: initState,
      controls: {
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
        apTargetHeadingDeg: runway.headingDeg,
        apTargetAltFt: 8000,
        apTargetSpeedKt: aircraft.cruiseSpeedKt,
        baroSettingHpa: 1013,
        baroStd: false,
        pressMode: 'AUTO',
        packsOn: true,
        outflowValvePct: 45,
        reliefValveOverride: false,
        lights: createDefaultAircraftLights(false),
      },
      tcas: { highestLevel: 'CLEAR', advisoryText: 'TCAS CLEAR', targets: [], closestTarget: null },
      gpws: { code: 'NONE', text: '', speech: '', severity: 'NONE' },
      ils: evaluateIlsAndMarkers(
        initState.lat,
        initState.lon,
        initState.altFt,
        initState.headingDeg,
        true,
        airport,
        runway,
        aircraft,
        false,
        false,
        0,
      ),
      lnav: null,
      solar: computeSolarEnvironment(Date.now(), airport.lat, airport.lon, 0),
      conflict: evaluateConflictZoneThreat(initState.lat, initState.lon, initState.altFt, true, aircraft, false),
      cockpitLookOffset: { yawDeg: 0, pitchDeg: 0 },
      trail: [{ lat: initState.lat, lon: initState.lon, altFt: initState.altFt }],
      mouseDeflection: { x: 0, y: 0 },
      hoveredControlLabel: null,
      customGlbActive: false,
      impactBanner: null,
      structureStatuses: [],
    };
  });

  const canvasRef = useRef<FlightCanvasHandle | null>(null);
  const lastWeatherCoordRef = useRef<{ lat: number; lon: number; timeMs: number }>({
    lat: airport.lat,
    lon: airport.lon,
    timeMs: 0,
  });

  // Sync game state machine to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // Connect WebSocket Global Multiplayer Client
  useEffect(() => {
    const client = new MultiplayerClient(
      (snap) => {
        setSelfId(snap.selfId);
        setMpConnected(snap.connected);
        setOnlineCount(snap.onlineCount);
        setTrafficContacts(snap.contacts);
        setDistressPings(snap.distressPings);
        setBoardedHostId(snap.boardedHostId);
      },
      (msg) => {
        setAtcLog((prev) => [msg, ...prev].slice(0, 30));
      },
      (collisionEv, ownId) => {
        canvasRef.current?.handleServerCollision(collisionEv, ownId);
      },
      (rescueRes, ownId) => {
        canvasRef.current?.handleRescueResult(rescueRes, ownId);
      },
      (remoteSites) => {
        setPersistedWreckage((prev) => {
          const byId = new Map<string, PersistedWreckageSite>();
          for (const s of prev) byId.set(s.id, s);
          for (const s of remoteSites) byId.set(s.id, s);
          const merged = capWreckageSites(Array.from(byId.values()));
          savePersistedWreckageSites(merged);
          return merged;
        });
      },
    );
    mpClientRef.current = client;
    client.connect();
    return () => {
      client.disconnect();
      mpClientRef.current = null;
    };
  }, []);

  const handleChangeUnitSystem = useCallback((next: UnitSystem) => {
    setUnitSystem(next);
    try {
      window.localStorage.setItem('aeroglobal_unit_system', next);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleToggleUnitSystem = useCallback(() => {
    setUnitSystem((prev) => {
      const next: UnitSystem = prev === 'standard' ? 'metric' : 'standard';
      try {
        window.localStorage.setItem('aeroglobal_unit_system', next);
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleSaveWreckageSite = useCallback((site: PersistedWreckageSite) => {
    setPersistedWreckage((prev) => appendPersistedWreckageSite(prev, site));
    mpClientRef.current?.sendWreckageSite(site);
  }, []);

  // Fetch Online Real-Time Weather for airport OR current live global GPS position
  const fetchLiveWeather = useCallback(async (icao: string, lat: number, lon: number, syncGroundQnh = false) => {
    setWeatherLoading(true);
    try {
      const res = await fetch(`/api/weather?icao=${encodeURIComponent(icao)}&lat=${lat}&lon=${lon}`);
      if (res.ok) {
        const data = (await res.json()) as WeatherState;
        setWeather(data);
        lastWeatherCoordRef.current = { lat, lon, timeMs: Date.now() };
        if (syncGroundQnh && data.qnhHpa) {
          canvasRef.current?.setControlPatch({ baroSettingHpa: Math.round(data.qnhHpa) });
        }
      }
    } catch {
      // Keep previous or fallback weather cleanly
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveWeather(airport.icao, airport.lat, airport.lon, true);
  }, [airport.icao, airport.lat, airport.lon, fetchLiveWeather]);

  // Continuous Global Enroute Weather Auto-Tracking: as aircraft crosses regions (>35 NM or >90s airborne),
  // automatically query real-time Open-Meteo global weather at live GPS lat/lon so OAT, QNH, winds & icing update realistically!
  useEffect(() => {
    if (phase !== 'playing' || telemetry.state.crashed) return;
    const now = Date.now();
    const last = lastWeatherCoordRef.current;
    const distNm = haversineNm(last.lat, last.lon, telemetry.state.lat, telemetry.state.lon);
    const elapsedMs = now - last.timeMs;
    if ((distNm >= 35 && elapsedMs >= 15000) || (!telemetry.state.onGround && elapsedMs >= 90000)) {
      lastWeatherCoordRef.current = { lat: telemetry.state.lat, lon: telemetry.state.lon, timeMs: now };
      void fetchLiveWeather('ENRT', telemetry.state.lat, telemetry.state.lon, false);
    }
  }, [
    phase,
    telemetry.state.crashed,
    telemetry.state.onGround,
    telemetry.state.lat,
    telemetry.state.lon,
    fetchLiveWeather,
  ]);

  // Handlers
  const handleSelectAirport = useCallback(
    (icao: string, specificRunwayId?: string, dynamicAirport?: AirportSpec, modeOverride?: SpawnMode) => {
      if (dynamicAirport) {
        registerDynamicAirport(dynamicAirport);
      }
      const nextAp = dynamicAirport ?? getAirportByIcao(icao);
      const nextRwy = specificRunwayId
        ? resolveRunwayEnd(nextAp, specificRunwayId)
        : nextAp.runways[0];
      const targetMode = modeOverride ?? spawnMode;
      if (modeOverride) setSpawnMode(modeOverride);
      setAirportIcao(nextAp.icao);
      setRunwayId(nextRwy.id);
      if (targetMode === 'satellite') {
        setCameraMode('satellite');
      } else if (targetMode === 'gate') {
        setCameraMode('cockpit');
      }
      canvasRef.current?.respawn(nextAp, nextRwy, aircraft, targetMode);
      mpClientRef.current?.sendRespawn();
    },
    [aircraft, spawnMode],
  );

  const handleSelectRunway = useCallback(
    (nextRwyId: string) => {
      const nextRwy = resolveRunwayEnd(airport, nextRwyId);
      setRunwayId(nextRwy.id);
      canvasRef.current?.respawn(airport, nextRwy, aircraft, spawnMode);
      mpClientRef.current?.sendRespawn();
    },
    [airport, aircraft, spawnMode],
  );

  const handleSelectAircraft = useCallback(
    (nextId: AircraftId) => {
      const nextVariantId = getDefaultVariantId(nextId);
      const nextAc = resolveAircraftWithVariant(nextId, nextVariantId);
      setAircraftId(nextId);
      setVariantId(nextVariantId);
      if (!hasAircraftFlightEngineer(nextAc)) {
        setCameraMode((prev) => (prev === 'engineer' ? 'cockpit' : prev));
      }
      canvasRef.current?.respawn(airport, runway, nextAc, spawnMode);
      mpClientRef.current?.sendRespawn();
    },
    [airport, runway, spawnMode],
  );

  const handleSelectVariant = useCallback(
    (nextVariantId: string) => {
      const nextAc = resolveAircraftWithVariant(aircraftId, nextVariantId);
      setVariantId(nextAc.variantId);
      if (!hasAircraftFlightEngineer(nextAc)) {
        setCameraMode((prev) => (prev === 'engineer' ? 'cockpit' : prev));
      }
      canvasRef.current?.respawn(airport, runway, nextAc, spawnMode);
      mpClientRef.current?.sendRespawn();
    },
    [aircraftId, airport, runway, spawnMode],
  );

  const handleSelectSpawnMode = useCallback(
    (nextMode: SpawnMode) => {
      setSpawnMode(nextMode);
      canvasRef.current?.respawn(airport, runway, aircraft, nextMode);
      mpClientRef.current?.sendRespawn();
    },
    [airport, runway, aircraft],
  );

  const handleStartFlight = useCallback(() => {
    setCrashSnapshot(null);
    if (spawnMode === 'satellite') {
      setCameraMode('satellite');
    } else if (spawnMode === 'gate') {
      setCameraMode('cockpit');
    }
    canvasRef.current?.respawn(airport, runway, aircraft, spawnMode);
    mpClientRef.current?.sendRespawn();
    setPhase('playing');
    document.body.dataset.state = 'playing';
  }, [airport, runway, aircraft, spawnMode]);

  const handleRespawn = useCallback(
    (modeOverride?: SpawnMode) => {
      const targetMode = modeOverride ?? spawnMode;
      if (modeOverride) setSpawnMode(modeOverride);
      setCrashSnapshot(null);
      if (targetMode === 'satellite') setCameraMode('satellite');
      else if (targetMode === 'gate') setCameraMode('cockpit');
      canvasRef.current?.respawn(airport, runway, aircraft, targetMode);
      mpClientRef.current?.sendRespawn();
      setPhase('playing');
    },
    [airport, runway, aircraft, spawnMode],
  );

  const handleCrashed = useCallback((finalState: FlightState) => {
    setCrashSnapshot(finalState);
    const isBuildingCollapse = /collapsed|shattered & collapsed/i.test(finalState.crashReason || '');
    window.setTimeout(() => {
      setPhase('gameover');
    }, isBuildingCollapse ? 2200 : 700);
  }, []);

  const handleCycleCamera = useCallback(() => {
    const order: CameraMode[] = hasAircraftFlightEngineer(aircraft) && !boardedHostId
      ? ['cockpit', 'engineer', 'window', 'chase', 'wing', 'tower', 'satellite']
      : ['cockpit', 'window', 'chase', 'wing', 'tower', 'satellite'];
    setCameraMode((prev) => {
      const idx = order.indexOf(prev);
      return order[(idx + 1) % order.length];
    });
  }, [aircraft, boardedHostId]);

  const handleBoardPilot = useCallback((hostId: string) => {
    mpClientRef.current?.boardPilot(hostId);
    setBoardedHostId(hostId);
    setCameraMode('window');
  }, []);

  const handleLeaveBoardedPilot = useCallback(() => {
    mpClientRef.current?.leaveBoardedPilot();
    setBoardedHostId(null);
    setCameraMode('cockpit');
  }, []);

  const handleCycleTimeScale = useCallback(() => {
    setTimeScale((prev) => {
      const idx = TIME_SCALE_ORDER.indexOf(prev);
      return TIME_SCALE_ORDER[(idx + 1) % TIME_SCALE_ORDER.length];
    });
  }, []);

  const handlePauseToggle = useCallback(() => {
    setPhase((prev) => (prev === 'playing' ? 'paused' : prev === 'paused' ? 'playing' : prev));
  }, []);

  const handleMuteToggle = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      canvasRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleAtcCommand = useCallback(
    (cmd: AtcRequestType) => {
      const { pilotMsg, atcMsg } = generateAtcExchange(
        cmd,
        callsign || 'PILOT',
        airport,
        runway,
        weather,
        flightPlan?.cruiseAltFt ?? 34000,
      );
      setAtcLog((prev) => [atcMsg, pilotMsg, ...prev].slice(0, 30));
      mpClientRef.current?.sendAtcBroadcast(pilotMsg);
    },
    [callsign, airport, runway, weather, flightPlan],
  );

  const handleSendRadioChat = useCallback(
    (text: string) => {
      const msg: AtcMessage = {
        id: `chat-${Date.now()}`,
        timestamp: formatUtcTime(),
        sender: callsign || 'PILOT',
        frequency: '122.800',
        text,
        role: 'PILOT',
      };
      setAtcLog((prev) => [msg, ...prev].slice(0, 30));
      mpClientRef.current?.sendAtcBroadcast(msg);
    },
    [callsign],
  );

  const handleCreateFlightPlan = useCallback(
    (depIcao: string, arrIcao: string, cruiseAltFt: number) => {
      const fp = buildFlightPlan(depIcao, arrIcao, cruiseAltFt, aircraft.cruiseSpeedKt);
      setFlightPlan(fp);
      setLnavEnabled(true);
      if (depIcao !== airportIcao) {
        handleSelectAirport(depIcao);
      }
    },
    [aircraft.cruiseSpeedKt, airportIcao, handleSelectAirport],
  );

  const handleSendMultiplayerState = useCallback(
    (state: FlightState, controls: FlightControlsInput) => {
      mpClientRef.current?.sendTelemetry({
        callsign: callsign || 'PILOT',
        aircraftId: aircraft.id,
        airportIcao: airport.icao,
        lat: state.lat,
        lon: state.lon,
        altFt: Math.round(state.altFt),
        headingDeg: Math.round(state.headingDeg),
        pitchDeg: Math.round(state.pitchDeg),
        rollDeg: Math.round(state.rollDeg),
        qx: Number(state.qx.toFixed(4)),
        qy: Number(state.qy.toFixed(4)),
        qz: Number(state.qz.toFixed(4)),
        qw: Number(state.qw.toFixed(4)),
        speedKt: Math.round(state.tasKt),
        vsFpm: Math.round(state.vsFpm),
        gearDown: controls.gearDown,
        flaps: controls.flaps,
        throttle: Number(state.effectiveThrottle.toFixed(2)),
        mach: Number(state.mach.toFixed(2)),
        crashed: state.crashed,
        hullIntegrityPct: Math.round(state.hullIntegrityPct),
      });
    },
    [callsign, aircraft.id, airport.icao],
  );

  const handleUploadGlb = useCallback(
    async (
      file: File,
      calibration: { scale: number; rotationYDeg: number; gearOffsetY: number },
    ) => {
      const blobUrl = URL.createObjectURL(file);
      const ok = (await canvasRef.current?.loadLocalGlb(blobUrl, calibration)) ?? false;
      URL.revokeObjectURL(blobUrl);
      return ok;
    },
    [],
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090d14]">
      {/* Isolated Persistent 3D WebGL Flight Canvas */}
      <FlightCanvas
        ref={canvasRef}
        phase={phase}
        airport={airport}
        runway={runway}
        aircraft={aircraft}
        cameraMode={cameraMode}
        weather={weather}
        flightPlan={flightPlan}
        lnavEnabled={lnavEnabled}
        mouseControlEnabled={mouseControlEnabled}
        timeScale={timeScale}
        graphicsQuality={graphicsQuality}
        timeOffsetHours={timeOffsetHours}
        unitSystem={unitSystem}
        persistedWreckage={persistedWreckage}
        trafficContacts={trafficContacts}
        boardedHostId={boardedHostId}
        selfId={selfId}
        distressPings={distressPings}
        onTelemetry={setTelemetry}
        onCrashed={handleCrashed}
        onSaveWreckageSite={handleSaveWreckageSite}
        onWaterDitch={(ditch) =>
          mpClientRef.current?.sendWaterDitch({
            callsign: callsign || 'PILOT',
            aircraftId: aircraft.id,
            ...ditch,
          })
        }
        onCameraModeCycle={handleCycleCamera}
        onToggleMouseControl={() => setMouseControlEnabled((v) => !v)}
        onCycleTimeScale={handleCycleTimeScale}
        onPauseToggle={handlePauseToggle}
        onMuteToggle={handleMuteToggle}
        onHudCollapseToggle={() => setHudCollapsed((c) => !c)}
        onSendMultiplayerState={handleSendMultiplayerState}
        onReportOnlineCollision={(targetId, fatal) =>
          mpClientRef.current?.sendCollisionReport(targetId, fatal)
        }
        onWaypointAdvance={(newIndex) =>
          setFlightPlan((prev) => (prev ? { ...prev, activeWaypointIndex: newIndex } : prev))
        }
      />

      {/* Title / Flight Dispatch Screen */}
      {phase === 'title' && (
        <TitleDispatchScreen
          callsign={callsign}
          onCallsignChange={setCallsign}
          selectedAirport={airport}
          selectedRunway={runway}
          selectedAircraft={aircraft}
          selectedVariantId={variantId}
          spawnMode={spawnMode}
          onlineCount={onlineCount}
          onSelectAirport={(icao, dynamicAp) => handleSelectAirport(icao, undefined, dynamicAp)}
          onSelectRunway={handleSelectRunway}
          onSelectAircraft={handleSelectAircraft}
          onSelectVariant={handleSelectVariant}
          onSelectSpawnMode={handleSelectSpawnMode}
          onStartFlight={handleStartFlight}
        />
      )}

      {/* Active Flight HUD, Touchscreen Joystick & Tactical Drawers */}
      {phase !== 'title' && (
        <>
          <FlightHud
            callsign={callsign || 'PILOT'}
            selfId={selfId}
            airport={airport}
            runway={runway}
            aircraft={aircraft}
            weather={weather}
            cameraMode={cameraMode}
            onlineCount={onlineCount}
            mpConnected={mpConnected}
            muted={muted}
            hudCollapsed={hudCollapsed}
            mouseControlEnabled={mouseControlEnabled}
            touchJoystickEnabled={touchJoystickEnabled}
            lnavEnabled={lnavEnabled}
            timeScale={timeScale}
            graphicsQuality={graphicsQuality}
            unitSystem={unitSystem}
            activeDrawer={activeDrawer}
            boardedContact={boardedContact}
            distressPings={distressPings}
            telemetry={telemetry}
            onToggleDrawer={setActiveDrawer}
            onCycleCamera={handleCycleCamera}
            onSelectCamera={setCameraMode}
            onLeaveBoardedPilot={handleLeaveBoardedPilot}
            onRescuePilot={(targetPilotId) => mpClientRef.current?.sendRescuePilot(targetPilotId)}
            onToggleMute={handleMuteToggle}
            onTogglePause={handlePauseToggle}
            onToggleHudCollapse={() => setHudCollapsed((c) => !c)}
            onToggleMouseControl={() => setMouseControlEnabled((v) => !v)}
            onToggleTouchJoystick={() => setTouchJoystickEnabled((v) => !v)}
            onToggleLnav={() => setLnavEnabled((v) => !v)}
            onToggleUnitSystem={handleToggleUnitSystem}
            onCycleTimeScale={handleCycleTimeScale}
            onResetCockpitView={() => canvasRef.current?.resetCockpitView()}
            onControlPatch={(patch) => canvasRef.current?.setControlPatch(patch)}
          />

          {touchJoystickEnabled && phase === 'playing' && !telemetry.state.crashed && !telemetry.state.waterDitched && (
            <TouchJoystick
              throttle={
                telemetry.controls.autothrottle
                  ? telemetry.state.effectiveThrottle
                  : telemetry.controls.throttle
              }
              hudCollapsed={hudCollapsed}
              onTouchInput={(input) => canvasRef.current?.setTouchInput(input)}
              onThrottleChange={(thr) =>
                canvasRef.current?.setControlPatch({
                  throttle: thr,
                  autothrottle: false,
                  ...(thr > 0.25 ? { parkingBrake: false } : {}),
                })
              }
            />
          )}

          <SatelliteMapDrawer
            open={activeDrawer === 'map'}
            onClose={() => setActiveDrawer(null)}
            state={telemetry.state}
            trail={telemetry.trail}
            flightPlan={flightPlan}
            trafficContacts={trafficContacts}
            distressPings={distressPings}
            persistedWreckage={persistedWreckage}
            unitSystem={unitSystem}
            onClearTrail={() => canvasRef.current?.clearTrail()}
            onSelectAirport={(icao, dynamicAp) => {
              handleSelectAirport(icao, undefined, dynamicAp);
              setActiveDrawer(null);
            }}
          />

          <SettingsDrawer
            open={activeDrawer === 'settings'}
            onClose={() => setActiveDrawer(null)}
            aircraft={aircraft}
            state={telemetry.state}
            weather={weather}
            graphicsQuality={graphicsQuality}
            onChangeGraphicsQuality={setGraphicsQuality}
            unitSystem={unitSystem}
            onChangeUnitSystem={handleChangeUnitSystem}
            solar={telemetry.solar}
            timeOffsetHours={timeOffsetHours}
            onChangeTimeOffsetHours={setTimeOffsetHours}
            controls={telemetry.controls}
            onControlPatch={(patch) => canvasRef.current?.setControlPatch(patch)}
          />

          <TacticalDrawers
            activeDrawer={activeDrawer}
            onClose={() => setActiveDrawer(null)}
            airport={airport}
            runway={runway}
            atcLog={atcLog}
            onAtcCommand={handleAtcCommand}
            onSendRadioChat={handleSendRadioChat}
            flightPlan={flightPlan}
            lnavEnabled={lnavEnabled}
            onToggleLnav={() => setLnavEnabled((v) => !v)}
            onCreateFlightPlan={handleCreateFlightPlan}
            weather={weather}
            weatherLoading={weatherLoading}
            onRefreshWeather={() => void fetchLiveWeather(airport.icao, airport.lat, airport.lon)}
            tcas={telemetry.tcas}
            onlineCount={onlineCount}
            trafficContacts={trafficContacts}
            boardedHostId={boardedHostId}
            onBoardPilot={handleBoardPilot}
            onLeaveBoardedPilot={handleLeaveBoardedPilot}
            aircraft={aircraft}
            selectedVariantId={variantId}
            customGlbActive={telemetry.customGlbActive}
            onSwitchAirportRunway={(icao, rwy, dynamicAp, modeOverride) =>
              handleSelectAirport(icao, rwy, dynamicAp, modeOverride)
            }
            onStartApproach10nm={() => {
              setActiveDrawer(null);
              handleRespawn('approach10nm');
            }}
            onSwitchAircraft={handleSelectAircraft}
            onSwitchVariant={handleSelectVariant}
            onUploadGlb={handleUploadGlb}
          />
        </>
      )}

      {/* Pause Modal & Compact Corner Crash Card (with Twin Towers / Landmark Status) */}
      <StatusModals
        phase={phase}
        finalState={crashSnapshot}
        aircraftName={aircraft.name}
        airportIcao={airport.icao}
        runwayId={runway.id}
        structureStatuses={telemetry.structureStatuses}
        onResume={() => setPhase('playing')}
        onRespawn={() => handleRespawn('runway')}
        onRespawnApproach10nm={() => handleRespawn('approach10nm')}
        onBackToTitle={() => {
          setActiveDrawer(null);
          setPhase('title');
          canvasRef.current?.respawn(airport, runway, aircraft, spawnMode);
          mpClientRef.current?.sendRespawn();
        }}
      />
    </div>
  );
}
