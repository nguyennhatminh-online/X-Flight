import { useCallback, useEffect, useRef, useState } from 'react';
import { AircraftId, getAircraftById } from './data/aircraft';
import { getAirportByIcao } from './data/airports';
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
  createInitialFlightState,
  DEFAULT_WEATHER,
  FlightControlsInput,
  FlightState,
  WeatherState,
} from './sim/flightPhysics';
import { MultiplayerClient } from './sim/multiplayerClient';
import { buildFlightPlan, FlightPlan } from './sim/navigation';
import { GraphicsQuality } from './sim/satelliteWorld';
import { computeSolarEnvironment } from './sim/solarTime';
import { TrafficContact } from './sim/tcas';

const CAMERA_ORDER: CameraMode[] = ['cockpit', 'chase', 'wing', 'tower'];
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
  const [cameraMode, setCameraMode] = useState<CameraMode>('cockpit');
  const [muted, setMuted] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [mouseControlEnabled, setMouseControlEnabled] = useState(false);
  const [timeScale, setTimeScale] = useState<TimeScale>(1);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>('high');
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
  const runway = airport.runways.find((r) => r.id === runwayId) ?? airport.runways[0];
  const aircraft = getAircraftById(aircraftId);

  const [weather, setWeather] = useState<WeatherState>(DEFAULT_WEATHER);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [flightPlan, setFlightPlan] = useState<FlightPlan | null>(() =>
    buildFlightPlan('VVNB', 'VVTS', 34000, 450, '11R', '25R'),
  );
  const [lnavEnabled, setLnavEnabled] = useState(true);
  const [atcLog, setAtcLog] = useState<AtcMessage[]>([]);

  // Live Multiplayer State
  const [mpConnected, setMpConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState(1);
  const [trafficContacts, setTrafficContacts] = useState<TrafficContact[]>([]);
  const mpClientRef = useRef<MultiplayerClient | null>(null);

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
      },
      tcas: { highestLevel: 'CLEAR', advisoryText: 'TCAS CLEAR', targets: [], closestTarget: null },
      gpws: { code: 'NONE', text: '', speech: '', severity: 'NONE' },
      ils: {
        active: false,
        airportIcao: airport.icao,
        runwayId: runway.id,
        ilsFreq: runway.ilsFreq,
        courseDeg: runway.headingDeg,
        dmeNm: 0,
        locDots: 0,
        gsDots: 0,
        crossTrackM: 0,
        targetGsAltFt: airport.elevationFt,
        locCaptured: false,
        gsCaptured: false,
        markerBeacon: null,
      },
      lnav: null,
      solar: computeSolarEnvironment(Date.now(), airport.lat, airport.lon, 0),
      trail: [{ lat: initState.lat, lon: initState.lon, altFt: initState.altFt }],
      mouseDeflection: { x: 0, y: 0 },
      hoveredControlLabel: null,
      customGlbActive: false,
    };
  });

  const canvasRef = useRef<FlightCanvasHandle | null>(null);

  // Sync game state machine to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // Connect WebSocket Global Multiplayer Client
  useEffect(() => {
    const client = new MultiplayerClient(
      (snap) => {
        setMpConnected(snap.connected);
        setOnlineCount(snap.onlineCount);
        setTrafficContacts(snap.contacts);
      },
      (msg) => {
        setAtcLog((prev) => [msg, ...prev].slice(0, 30));
      },
    );
    mpClientRef.current = client;
    client.connect();
    return () => {
      client.disconnect();
      mpClientRef.current = null;
    };
  }, []);

  // Fetch Online Real-Time Weather whenever airport changes
  const fetchLiveWeather = useCallback(async (icao: string, lat: number, lon: number) => {
    setWeatherLoading(true);
    try {
      const res = await fetch(`/api/weather?icao=${encodeURIComponent(icao)}&lat=${lat}&lon=${lon}`);
      if (res.ok) {
        const data = (await res.json()) as WeatherState;
        setWeather(data);
      }
    } catch {
      // Keep previous or fallback weather cleanly
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveWeather(airport.icao, airport.lat, airport.lon);
  }, [airport.icao, airport.lat, airport.lon, fetchLiveWeather]);

  // Handlers
  const handleSelectAirport = useCallback(
    (icao: string, specificRunwayId?: string) => {
      const nextAp = getAirportByIcao(icao);
      const nextRwy =
        (specificRunwayId && nextAp.runways.find((r) => r.id === specificRunwayId)) ||
        nextAp.runways[0];
      setAirportIcao(nextAp.icao);
      setRunwayId(nextRwy.id);
      canvasRef.current?.respawn(nextAp, nextRwy, aircraft);
    },
    [aircraft],
  );

  const handleSelectRunway = useCallback(
    (nextRwyId: string) => {
      const nextRwy = airport.runways.find((r) => r.id === nextRwyId) ?? airport.runways[0];
      setRunwayId(nextRwy.id);
      canvasRef.current?.respawn(airport, nextRwy, aircraft);
    },
    [airport, aircraft],
  );

  const handleSelectAircraft = useCallback(
    (nextId: AircraftId) => {
      const nextAc = getAircraftById(nextId);
      setAircraftId(nextId);
      canvasRef.current?.respawn(airport, runway, nextAc);
    },
    [airport, runway],
  );

  const handleStartFlight = useCallback(() => {
    setCrashSnapshot(null);
    setPhase('playing');
    document.body.dataset.state = 'playing';
  }, []);

  const handleRespawn = useCallback(() => {
    setCrashSnapshot(null);
    canvasRef.current?.respawn(airport, runway, aircraft);
    setPhase('playing');
  }, [airport, runway, aircraft]);

  const handleCrashed = useCallback((finalState: FlightState) => {
    setCrashSnapshot(finalState);
    // Brief 0.65s dramatic beat to witness the aircraft shatter before showing debrief modal
    window.setTimeout(() => {
      setPhase('gameover');
    }, 650);
  }, []);

  const handleCycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const idx = CAMERA_ORDER.indexOf(prev);
      return CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    });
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
        speedKt: Math.round(state.tasKt),
        vsFpm: Math.round(state.vsFpm),
        gearDown: controls.gearDown,
        crashed: state.crashed,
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
        trafficContacts={trafficContacts}
        onTelemetry={setTelemetry}
        onCrashed={handleCrashed}
        onCameraModeCycle={handleCycleCamera}
        onToggleMouseControl={() => setMouseControlEnabled((v) => !v)}
        onCycleTimeScale={handleCycleTimeScale}
        onPauseToggle={handlePauseToggle}
        onMuteToggle={handleMuteToggle}
        onHudCollapseToggle={() => setHudCollapsed((c) => !c)}
        onSendMultiplayerState={handleSendMultiplayerState}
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
          onlineCount={onlineCount}
          onSelectAirport={(icao) => handleSelectAirport(icao)}
          onSelectRunway={handleSelectRunway}
          onSelectAircraft={handleSelectAircraft}
          onStartFlight={handleStartFlight}
        />
      )}

      {/* Active Flight HUD, Touchscreen Joystick & Tactical Drawers */}
      {phase !== 'title' && (
        <>
          <FlightHud
            callsign={callsign || 'PILOT'}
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
            activeDrawer={activeDrawer}
            telemetry={telemetry}
            onToggleDrawer={setActiveDrawer}
            onCycleCamera={handleCycleCamera}
            onToggleMute={handleMuteToggle}
            onTogglePause={handlePauseToggle}
            onToggleHudCollapse={() => setHudCollapsed((c) => !c)}
            onToggleMouseControl={() => setMouseControlEnabled((v) => !v)}
            onToggleTouchJoystick={() => setTouchJoystickEnabled((v) => !v)}
            onToggleLnav={() => setLnavEnabled((v) => !v)}
            onCycleTimeScale={handleCycleTimeScale}
            onControlPatch={(patch) => canvasRef.current?.setControlPatch(patch)}
          />

          {touchJoystickEnabled && phase === 'playing' && !telemetry.state.crashed && (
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
            onClearTrail={() => canvasRef.current?.clearTrail()}
          />

          <SettingsDrawer
            open={activeDrawer === 'settings'}
            onClose={() => setActiveDrawer(null)}
            aircraft={aircraft}
            graphicsQuality={graphicsQuality}
            onChangeGraphicsQuality={setGraphicsQuality}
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
            aircraft={aircraft}
            customGlbActive={telemetry.customGlbActive}
            onSwitchAirportRunway={(icao, rwy) => handleSelectAirport(icao, rwy)}
            onSwitchAircraft={handleSelectAircraft}
            onUploadGlb={handleUploadGlb}
          />
        </>
      )}

      {/* Pause & Crash Hull-Loss Modals */}
      <StatusModals
        phase={phase}
        finalState={crashSnapshot}
        aircraftName={aircraft.name}
        airportIcao={airport.icao}
        runwayId={runway.id}
        onResume={() => setPhase('playing')}
        onRespawn={handleRespawn}
        onBackToTitle={() => {
          setActiveDrawer(null);
          setPhase('title');
          canvasRef.current?.respawn(airport, runway, aircraft);
        }}
      />
    </div>
  );
}
