import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AircraftId, AircraftSpec, getAircraftById, getApproachSpeedKt } from '../data/aircraft';
import { AirportSpec, getAirportByIcao, getAllKnownAirports, RunwaySpec } from '../data/airports';
import { FlightAudioEngine } from '../sim/audio';
import {
  AircraftRig,
  buildProceduralAircraft,
  fetchGlbManifest,
  loadCustomGlbIntoRig,
} from '../sim/aircraftModel';
import {
  ConcordeNoseMode,
  getAircraftCapabilities,
  PersistedDebrisChunk,
  PersistedWreckageSite,
  UnitSystem,
} from '../sim/aircraftSystems';
import { buildInteractiveCockpit, CockpitControlId, InteractiveCockpitRig } from '../sim/cockpit3d';
import {
  ConflictZoneAssessment,
  evaluateConflictZoneThreat,
  resolveAntiAirEngagement,
} from '../sim/conflictZones';
import { createCrashEffectController } from '../sim/crashPhysics';
import {
  buildStructureStatusList,
  createDestructibleWorldController,
  resolveObjectImpact,
  StructureStatusItem,
} from '../sim/destructibleWorld';
import {
  createApproachFlightState,
  createDefaultAircraftLights,
  createGateColdAndDarkState,
  createInitialFlightState,
  FlightControlsInput,
  FlightState,
  SpawnMode,
  stepFlightPhysics,
  WeatherState,
} from '../sim/flightPhysics';
import { createGroundLightProjectorRig } from '../sim/groundLights3d';
import { evaluateGpws, GpwsAlert } from '../sim/gpws';
import {
  computeLnavGuidance,
  evaluateAutolandCapability,
  evaluateIlsAndMarkers,
  IlsGuidance,
  LnavGuidance,
} from '../sim/ilsAndMarkers';
import { evaluateMidAirCollision } from '../sim/midAirCollision';
import { FlightPlan, haversineNm, latLonToLocalMeters } from '../sim/navigation';
import { buildSatelliteWorld, GraphicsQuality } from '../sim/satelliteWorld';
import { ServerCollisionEvent } from '../sim/serverCollision';
import { computeSolarEnvironment, SolarEnvironment } from '../sim/solarTime';
import { evaluateTcas, TcasAssessment, TrafficContact } from '../sim/tcas';
import { sampleLocalTerrainY } from '../sim/terrainElevation';
import { TILE_GRID_SPECS } from '../sim/tileGridConfig';
import {
  assessWaterSurface,
  WATER_RESCUE_WINDOW_MS,
  WaterDistressPing,
  WaterRescueResolution,
  WaterSurfaceAssessment,
} from '../sim/waterRescue';

export type CameraMode = 'cockpit' | 'engineer' | 'window' | 'chase' | 'wing' | 'tower' | 'satellite';
export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
export type TimeScale = 1 | 2 | 5 | 10 | 20;

export interface FlightTrailPoint {
  lat: number;
  lon: number;
  altFt: number;
}

export interface TouchControlInput {
  pitch: number;
  roll: number;
  yaw: number;
  active: boolean;
}

export interface HudTelemetrySnapshot {
  state: FlightState;
  controls: FlightControlsInput;
  tcas: TcasAssessment;
  gpws: GpwsAlert;
  ils: IlsGuidance;
  lnav: LnavGuidance | null;
  solar: SolarEnvironment;
  trail: FlightTrailPoint[];
  mouseDeflection: { x: number; y: number };
  hoveredControlLabel: string | null;
  customGlbActive: boolean;
  impactBanner: string | null;
  structureStatuses: StructureStatusItem[];
  conflict: ConflictZoneAssessment;
  cockpitLookOffset: { yawDeg: number; pitchDeg: number };
}

export interface FlightCanvasHandle {
  respawn: (
    airport: AirportSpec,
    runway: RunwaySpec,
    aircraft: AircraftSpec,
    spawnMode?: SpawnMode,
  ) => void;
  setControlPatch: (patch: Partial<FlightControlsInput>) => void;
  setTouchInput: (input: TouchControlInput) => void;
  clearTrail: () => void;
  resetCockpitView: () => void;
  setMuted: (muted: boolean) => void;
  loadLocalGlb: (
    url: string,
    calibration: { scale: number; rotationYDeg: number; gearOffsetY: number },
  ) => Promise<boolean>;
  triggerTestCrash: (reason?: string) => void;
  triggerTestWaterDitch: (depthM?: number) => void;
  handleServerCollision: (ev: ServerCollisionEvent, selfId: string | null) => void;
  handleRescueResult: (res: WaterRescueResolution, selfId: string | null) => void;
  getSnapshot: () => HudTelemetrySnapshot;
}

interface FlightCanvasProps {
  phase: GamePhase;
  airport: AirportSpec;
  runway: RunwaySpec;
  aircraft: AircraftSpec;
  cameraMode: CameraMode;
  weather: WeatherState;
  flightPlan: FlightPlan | null;
  lnavEnabled: boolean;
  mouseControlEnabled: boolean;
  timeScale: TimeScale;
  graphicsQuality: GraphicsQuality;
  timeOffsetHours: number;
  unitSystem: UnitSystem;
  persistedWreckage: PersistedWreckageSite[];
  trafficContacts: TrafficContact[];
  boardedHostId: string | null;
  selfId?: string | null;
  distressPings?: WaterDistressPing[];
  onTelemetry: (snap: HudTelemetrySnapshot) => void;
  onCrashed: (finalState: FlightState) => void;
  onSaveWreckageSite?: (site: PersistedWreckageSite) => void;
  onWaterDitch?: (ditch: { lat: number; lon: number; waterDepthM: number; seaZone: string }) => void;
  onCameraModeCycle: () => void;
  onToggleMouseControl: () => void;
  onCycleTimeScale: () => void;
  onPauseToggle: () => void;
  onMuteToggle: () => void;
  onHudCollapseToggle: () => void;
  onSendMultiplayerState: (state: FlightState, controls: FlightControlsInput) => void;
  onReportOnlineCollision?: (targetId: string, fatal: boolean) => void;
  onWaypointAdvance: (newIndex: number) => void;
}

// Pre-allocated scratch math objects (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

export const FlightCanvas = forwardRef<FlightCanvasHandle, FlightCanvasProps>(function FlightCanvas(
  props,
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  // Mutable simulation refs (never cause React re-renders at 60Hz)
  const simStateRef = useRef<FlightState>(
    createInitialFlightState(props.airport, props.runway, props.aircraft),
  );
  const controlsRef = useRef<FlightControlsInput>({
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
    apTargetHeadingDeg: props.runway.headingDeg,
    apTargetAltFt: 10000,
    apTargetSpeedKt: props.aircraft.cruiseSpeedKt,
    apLnavBearingDeg: null,
    apLnavTargetAltFt: null,
    gpuConnected: false,
    batteryOn: true,
    apuRunning: false,
    enginesRunning: true,
    baroSettingHpa: props.weather.qnhHpa || 1013,
    baroStd: false,
    pressMode: 'AUTO',
    packsOn: true,
    outflowValvePct: 45,
    reliefValveOverride: false,
    damageRollBiasDegSec: 0,
    damagePitchBiasDegSec: 0,
    damageDragPenalty: 0,
    reverseThrust: false,
    concordeNoseMode: '5',
    lights: createDefaultAircraftLights(false),
  });

  const tcasRef = useRef<TcasAssessment>({
    highestLevel: 'CLEAR',
    advisoryText: 'TCAS CLEAR',
    targets: [],
    closestTarget: null,
  });
  const conflictRef = useRef<ConflictZoneAssessment>({
    insideZone: null,
    nearestZone: null,
    nearestDistNm: 9999,
    rwrState: 'CLEAR',
    engagementRiskPct: 0,
    warningText: '',
  });
  const cockpitLookRef = useRef<{ yaw: number; pitch: number; targetYaw: number; targetPitch: number }>({
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
  });

  const gpwsRef = useRef<GpwsAlert>({
    code: 'NONE',
    text: '',
    speech: '',
    severity: 'NONE',
  });
  const gpwsHoldUntilMsRef = useRef<number>(0);

  const ilsRef = useRef<IlsGuidance>(
    evaluateIlsAndMarkers(
      simStateRef.current.lat,
      simStateRef.current.lon,
      simStateRef.current.altFt,
      simStateRef.current.headingDeg,
      true,
      props.airport,
      props.runway,
      props.aircraft,
      false,
      false,
      0,
    ),
  );
  const lnavRef = useRef<LnavGuidance | null>(null);
  const solarRef = useRef<SolarEnvironment>(
    computeSolarEnvironment(Date.now(), props.airport.lat, props.airport.lon, props.timeOffsetHours),
  );
  const extraSimTimeMsRef = useRef<number>(0);

  const trailRef = useRef<FlightTrailPoint[]>([
    {
      lat: simStateRef.current.lat,
      lon: simStateRef.current.lon,
      altFt: simStateRef.current.altFt,
    },
  ]);
  const lastTrailPosRef = useRef<{ x: number; z: number }>({
    x: simStateRef.current.x,
    z: simStateRef.current.z,
  });

  const touchInputRef = useRef<TouchControlInput>({
    pitch: 0,
    roll: 0,
    yaw: 0,
    active: false,
  });
  const mouseDeflectionRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const hoveredLabelRef = useRef<string | null>(null);
  const impactBannerRef = useRef<string | null>(null);
  const impactBannerUntilMsRef = useRef<number>(0);
  const lastStruckIdRef = useRef<string | null>(null);
  const audioRef = useRef<FlightAudioEngine | null>(null);
  const rebuildHooksRef = useRef<{
    rebuildAircraft?: (spec: AircraftSpec) => void;
    rebuildAirport?: (ap: AirportSpec) => void;
    resetCrash?: () => void;
    applyGraphicsQuality?: (q: GraphicsQuality) => void;
    loadLocalGlb?: (
      url: string,
      cal: { scale: number; rotationYDeg: number; gearOffsetY: number },
    ) => Promise<boolean>;
    triggerCrashVisual?: (reason: string) => void;
    triggerWaterDitchVisual?: (assess: WaterSurfaceAssessment) => void;
    handleServerCollision?: (ev: ServerCollisionEvent, selfId: string | null) => void;
    handleRescueResult?: (res: WaterRescueResolution, selfId: string | null) => void;
    syncPersistedWreckage?: (sites: PersistedWreckageSite[]) => void;
    isGlbLoaded?: () => boolean;
  }>({});

  // Apply Graphics Quality changes live without remounting WebGL
  useEffect(() => {
    rebuildHooksRef.current.applyGraphicsQuality?.(props.graphicsQuality);
  }, [props.graphicsQuality]);

  // Sync saved crash wreckage debris into 3D scene whenever persisted list updates
  useEffect(() => {
    rebuildHooksRef.current.syncPersistedWreckage?.(props.persistedWreckage);
  }, [props.persistedWreckage]);

  useImperativeHandle(ref, () => ({
    respawn(airport, runway, aircraft, spawnMode = 'runway') {
      const isApproach = spawnMode === 'approach10nm';
      const isGate = spawnMode === 'gate';
      simStateRef.current = isApproach
        ? createApproachFlightState(airport, runway, aircraft, 10)
        : isGate
          ? createGateColdAndDarkState(airport, runway, aircraft)
          : createInitialFlightState(airport, runway, aircraft);

      const cap = evaluateAutolandCapability(aircraft, runway);
      const sysCaps = getAircraftCapabilities(aircraft);
      const vApp = getApproachSpeedKt(aircraft);
      const enableIlsApproach = isApproach && cap.ilsCategory !== 'NONE';
      const defaultConcordeMode: ConcordeNoseMode = isApproach ? '12.5' : isGate || spawnMode === 'runway' ? '5' : 'UP';

      controlsRef.current = {
        ...controlsRef.current,
        pitchInput: 0,
        rollInput: 0,
        yawInput: 0,
        throttle: isApproach ? 0.42 : 0,
        flaps: sysCaps.hasFlaps ? (isApproach ? 2 : 0) : 0,
        gearDown: !isApproach,
        speedbrake: false,
        brakes: false,
        parkingBrake: isGate,
        reverseThrust: false,
        concordeNoseMode: defaultConcordeMode,
        autopilot: enableIlsApproach,
        autothrottle: isApproach,
        ilsEnabled: enableIlsApproach,
        apTargetHeadingDeg: simStateRef.current.headingDeg,
        apTargetAltFt: isApproach
          ? Math.round(simStateRef.current.altFt)
          : Math.max(6000, airport.elevationFt + 5000),
        apTargetSpeedKt: isApproach ? vApp + 12 : aircraft.cruiseSpeedKt,
        gpuConnected: false,
        batteryOn: !isGate,
        apuRunning: false,
        enginesRunning: !isGate,
        baroSettingHpa: Math.round(propsRef.current.weather.qnhHpa || 1013),
        baroStd: false,
        pressMode: 'AUTO',
        packsOn: !isGate,
        outflowValvePct: 45,
        reliefValveOverride: false,
        damageRollBiasDegSec: 0,
        damagePitchBiasDegSec: 0,
        damageDragPenalty: 0,
        lights: createDefaultAircraftLights(isGate),
      };
      cockpitLookRef.current = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 };
      conflictRef.current = evaluateConflictZoneThreat(
        simStateRef.current.lat,
        simStateRef.current.lon,
        simStateRef.current.altFt,
        simStateRef.current.onGround,
        aircraft,
        false,
      );
      gpwsRef.current = { code: 'NONE', text: '', speech: '', severity: 'NONE' };
      gpwsHoldUntilMsRef.current = 0;
      extraSimTimeMsRef.current = 0;
      solarRef.current = computeSolarEnvironment(
        Date.now(),
        airport.lat,
        airport.lon,
        propsRef.current.timeOffsetHours,
      );
      ilsRef.current = evaluateIlsAndMarkers(
        simStateRef.current.lat,
        simStateRef.current.lon,
        simStateRef.current.altFt,
        simStateRef.current.headingDeg,
        simStateRef.current.onGround,
        airport,
        runway,
        aircraft,
        controlsRef.current.ilsEnabled,
        controlsRef.current.autopilot,
        simStateRef.current.groundSpeedKt,
      );
      trailRef.current = [
        {
          lat: simStateRef.current.lat,
          lon: simStateRef.current.lon,
          altFt: simStateRef.current.altFt,
        },
      ];
      lastTrailPosRef.current = { x: simStateRef.current.x, z: simStateRef.current.z };
      mouseDeflectionRef.current = { x: 0, y: 0 };

      rebuildHooksRef.current.resetCrash?.();
      rebuildHooksRef.current.rebuildAirport?.(airport);
      rebuildHooksRef.current.rebuildAircraft?.(aircraft);
      propsRef.current.onTelemetry({
        state: { ...simStateRef.current },
        controls: { ...controlsRef.current },
        tcas: tcasRef.current,
        gpws: gpwsRef.current,
        ils: ilsRef.current,
        lnav: lnavRef.current,
        solar: solarRef.current,
        conflict: conflictRef.current,
        cockpitLookOffset: {
          yawDeg: (cockpitLookRef.current.yaw * 180) / Math.PI,
          pitchDeg: (cockpitLookRef.current.pitch * 180) / Math.PI,
        },
        trail: [...trailRef.current],
        mouseDeflection: { ...mouseDeflectionRef.current },
        hoveredControlLabel: hoveredLabelRef.current,
        customGlbActive: rebuildHooksRef.current.isGlbLoaded?.() ?? false,
        impactBanner: null,
        structureStatuses: [],
      });
    },
    setControlPatch(patch) {
      controlsRef.current = { ...controlsRef.current, ...patch };
      audioRef.current?.unlock();
      audioRef.current?.playSwitchClick();
    },
    setTouchInput(input) {
      touchInputRef.current = input;
      if (input.active) {
        audioRef.current?.unlock();
      }
    },
    clearTrail() {
      trailRef.current = [
        {
          lat: simStateRef.current.lat,
          lon: simStateRef.current.lon,
          altFt: simStateRef.current.altFt,
        },
      ];
      lastTrailPosRef.current = { x: simStateRef.current.x, z: simStateRef.current.z };
    },
    setMuted(muted) {
      audioRef.current?.setMuted(muted);
    },
    resetCockpitView() {
      cockpitLookRef.current = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 };
    },
    async loadLocalGlb(url, calibration) {
      if (!rebuildHooksRef.current.loadLocalGlb) return false;
      return rebuildHooksRef.current.loadLocalGlb(url, calibration);
    },
    triggerTestCrash(reason = 'Structural impact overload') {
      rebuildHooksRef.current.triggerCrashVisual?.(reason);
    },
    triggerTestWaterDitch(depthM = 48) {
      rebuildHooksRef.current.triggerWaterDitchVisual?.({
        isWater: true,
        waterDepthM: depthM,
        seaZoneName: 'Coastal Sea Basin',
        offshoreKm: 3.2,
      });
    },
    handleServerCollision(ev, selfId) {
      rebuildHooksRef.current.handleServerCollision?.(ev, selfId);
    },
    handleRescueResult(res, selfId) {
      rebuildHooksRef.current.handleRescueResult?.(res, selfId);
    },
    getSnapshot() {
      return {
        state: { ...simStateRef.current },
        controls: { ...controlsRef.current },
        tcas: tcasRef.current,
        gpws: gpwsRef.current,
        ils: ilsRef.current,
        lnav: lnavRef.current,
        solar: solarRef.current,
        conflict: conflictRef.current,
        cockpitLookOffset: {
          yawDeg: (cockpitLookRef.current.yaw * 180) / Math.PI,
          pitchDeg: (cockpitLookRef.current.pitch * 180) / Math.PI,
        },
        trail: [...trailRef.current],
        mouseDeflection: { ...mouseDeflectionRef.current },
        hoveredControlLabel: hoveredLabelRef.current,
        customGlbActive: rebuildHooksRef.current.isGlbLoaded?.() ?? false,
        impactBanner: impactBannerRef.current,
        structureStatuses: [],
      };
    },
  }));

  // Mount Three.js WebGLRenderer & Scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Software WebGL Detection (per threejs skill — never alters scene content, only rendering cost)
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    const skyColorClear = new THREE.Color(0x6fb3e8);
    const skyColorOvercast = new THREE.Color(0x64748b);
    const skyColorStorm = new THREE.Color(0x334155);
    const skyColorGolden = new THREE.Color(0xd97742);
    const skyColorNight = new THREE.Color(0x040814);
    const _targetSkyColor = new THREE.Color();
    const sunDayCol = new THREE.Color(0xfff4d6);
    const sunGoldenCol = new THREE.Color(0xff944d);
    const moonCol = new THREE.Color(0x8bb4e8);
    scene.background = skyColorClear.clone();
    scene.fog = new THREE.FogExp2(0x7cbbe8, 0.000055);

    // Mandatory RoomEnvironment PBR Reflections on all devices
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Balanced Warm/Cool 3-Point Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xbce0ff, 0x3b4d3b, 0.9);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff4d6, 2.2);
    sunLight.position.set(160, 260, 120);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 900;
    const d = 140;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.2,
      65000,
    );
    scene.add(camera);

    // 3D Passenger Cabin Window Surround Frame (visible only in Passenger Window View!)
    const cabinWindowGroup = new THREE.Group();
    cabinWindowGroup.visible = false;
    {
      const wallShape = new THREE.Shape();
      wallShape.moveTo(-1.35, -0.82);
      wallShape.lineTo(1.35, -0.82);
      wallShape.lineTo(1.35, 0.82);
      wallShape.lineTo(-1.35, 0.82);
      wallShape.closePath();

      // Rounded oval commercial airliner passenger window cutout
      const winHole = new THREE.Path();
      const hw = 0.25;
      const hh = 0.31;
      const cr = 0.13;
      winHole.moveTo(-hw + cr, -hh);
      winHole.lineTo(hw - cr, -hh);
      winHole.quadraticCurveTo(hw, -hh, hw, -hh + cr);
      winHole.lineTo(hw, hh - cr);
      winHole.quadraticCurveTo(hw, hh, hw - cr, hh);
      winHole.lineTo(-hw + cr, hh);
      winHole.quadraticCurveTo(-hw, hh, -hw, hh - cr);
      winHole.lineTo(-hw, -hh + cr);
      winHole.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
      wallShape.holes.push(winHole);

      const cabinWallGeo = new THREE.ExtrudeGeometry(wallShape, {
        depth: 0.08,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.022,
        bevelSegments: 4,
      });
      const cabinWallMat = new THREE.MeshStandardMaterial({
        color: 0xdbe2ea,
        roughness: 0.65,
        metalness: 0.05,
      });
      const cabinWall = new THREE.Mesh(cabinWallGeo, cabinWallMat);
      cabinWall.position.set(0, 0, -0.58);
      cabinWindowGroup.add(cabinWall);

      // Pull-down window shade lip at top of oval cutout
      const shadeMat = new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.52,
        metalness: 0.04,
      });
      const shade = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.03), shadeMat);
      shade.position.set(0, 0.295, -0.56);
      cabinWindowGroup.add(shade);

      // Subtle cabin interior rim light so wall is readable even at night
      const cabinLight = new THREE.PointLight(0xfff4e0, 0.45, 2.2);
      cabinLight.position.set(-0.2, 0.35, -0.15);
      cabinWindowGroup.add(cabinLight);
    }
    camera.add(cabinWindowGroup);

    // 1. Satellite World + 2026 Airport Scenery
    const worldRig = buildSatelliteWorld(propsRef.current.airport, maxAnisotropy, isSoftwareGl);
    scene.add(worldRig.root);

    // 2. Ownship Aircraft + Interactive 3D Cockpit
    const aircraftAnchor = new THREE.Group();
    scene.add(aircraftAnchor);

    let activeAircraftRig: AircraftRig | null = null;
    let activeCockpitRig: InteractiveCockpitRig | null = null;
    const groundLightRig = createGroundLightProjectorRig();
    scene.add(groundLightRig.root);

    const mountAircraftAndCockpit = (spec: AircraftSpec) => {
      if (activeAircraftRig) {
        aircraftAnchor.remove(activeAircraftRig.root);
        activeAircraftRig.dispose();
      }
      if (activeCockpitRig) {
        aircraftAnchor.remove(activeCockpitRig.root);
        activeCockpitRig.dispose();
      }

      const rig = buildProceduralAircraft(spec);
      rig.contactShadow.renderOrder = 4;
      aircraftAnchor.add(rig.root);
      activeAircraftRig = rig;

      const cockpit = buildInteractiveCockpit(spec, maxAnisotropy);
      // Place 3D cockpit inside aircraft nose above fuselage centerline
      const [cx, cy, cz] = spec.cockpitOffset;
      cockpit.root.position.set(cx, spec.gearHeightM + cy, cz);
      aircraftAnchor.add(cockpit.root);
      activeCockpitRig = cockpit;

      // Check GitHub manifest.json for any drop-in .glb file for this aircraft (zero-404 safe)
      void fetchGlbManifest().then((manifest) => {
        const entry = manifest?.models?.[spec.id];
        if (entry?.file && activeAircraftRig === rig) {
          void loadCustomGlbIntoRig(rig, spec, `/models/aircraft/${entry.file}`, entry);
        }
      });
    };

    mountAircraftAndCockpit(propsRef.current.aircraft);

    // 3. Crash Shatter Debris & Destructible World Collapse Controllers
    const crashCtrl = createCrashEffectController();
    scene.add(crashCtrl.root);
    const destructCtrl = createDestructibleWorldController();
    scene.add(destructCtrl.root);
    const lastHitObjMs = new Map<string, number>();

    // 4. Live Multiplayer & AI Traffic 3D Aircraft Pool
    const trafficGroup = new THREE.Group();
    scene.add(trafficGroup);
    const trafficRigs = new Map<string, { rig: AircraftRig; aircraftId: string }>();

    // 4b. Remote Players' Water Ditching 3D SAR Beacons & Surface Wreck Markers
    const sarBeaconsGroup = new THREE.Group();
    sarBeaconsGroup.name = 'remote-sar-beacons';
    scene.add(sarBeaconsGroup);
    const sarBeaconMeshes = new Map<string, { group: THREE.Group; beam: THREE.Mesh; ring: THREE.Mesh }>();
    const sharedSarFloatGeo = new THREE.CylinderGeometry(2.2, 2.8, 1.2, 12);
    const sharedSarBeamGeo = new THREE.CylinderGeometry(0.6, 3.6, 260, 12, 1, true);
    const sharedSarRingGeo = new THREE.RingGeometry(6, 9, 28);
    sharedSarRingGeo.rotateX(-Math.PI / 2);
    const sharedSarWreckGeo = new THREE.BoxGeometry(18, 2.4, 8);
    const sharedSarFloatMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const sharedSarBeamMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sharedSarRingMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sharedSarWreckMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });

    // Audio engine
    const audio = new FlightAudioEngine();
    audioRef.current = audio;

    // Camera trauma & orbit offset state
    let cameraTrauma = 0;
    let orbitYaw = 0.65;
    let orbitPitch = 0.24;
    let orbitDist = 72;
    let satAltitudeM = 2100;
    let crashCameraFocus: { x: number; y: number; z: number; dist: number } | null = null;
    let chaseHorizX = 0;
    let chaseHorizZ = 1;
    let prevMach = 0;

    const sampleTerrainAt = (x: number, z: number) =>
      sampleLocalTerrainY(propsRef.current.airport, x, z, getAllKnownAirports());

    const buildWreckageSaveCallback = (
      stateSnap: FlightState,
      aircraftSpec: AircraftSpec,
      melted: boolean,
      reason: string,
    ) => {
      return (chunks: PersistedDebrisChunk[]) => {
        const site: PersistedWreckageSite = {
          id: `wreck-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          lat: stateSnap.lat,
          lon: stateSnap.lon,
          aircraftId: aircraftSpec.id,
          aircraftName: aircraftSpec.shortName,
          cause: reason,
          melted,
          timestamp: Date.now(),
          chunks,
        };
        propsRef.current.onSaveWreckageSite?.(site);
      };
    };

    const triggerCrashVisual = (reason: string, forceMelted = false) => {
      if (simStateRef.current.crashed) return;
      const wasWaterDitched = simStateRef.current.waterDitched;
      simStateRef.current.waterDitched = false;
      simStateRef.current.crashed = true;
      simStateRef.current.hullIntegrityPct = 0;
      simStateRef.current.crashReason = reason;
      if (activeAircraftRig) activeAircraftRig.root.visible = false;
      if (activeCockpitRig) activeCockpitRig.root.visible = false;
      if (!wasWaterDitched) {
        const snap = { ...simStateRef.current };
        const melted = forceMelted || snap.thermalMelted;
        _vec3A.set(snap.x, snap.y, snap.z);
        const onSettled = buildWreckageSaveCallback(snap, propsRef.current.aircraft, melted, reason);
        if (melted) {
          crashCtrl.triggerThermalMeltdown(_vec3A, snap.headingDeg, snap.speedMs, propsRef.current.aircraft, onSettled);
        } else {
          crashCtrl.trigger(_vec3A, snap.headingDeg, snap.speedMs, propsRef.current.aircraft, onSettled);
        }
      }
      cameraTrauma = 1.0;
      audio.playCrashExplosion();
      propsRef.current.onCrashed({ ...simStateRef.current });
    };

    const triggerWaterDitchVisual = (waterAssess: WaterSurfaceAssessment) => {
      const st = simStateRef.current;
      if (st.waterDitched || st.crashed) return;
      const impactSpeedMs = st.speedMs;
      const nowEpoch = Date.now();
      st.crashed = false;
      st.waterDitched = true;
      st.waterDepthM = waterAssess.waterDepthM;
      st.waterSeaZone = waterAssess.seaZoneName;
      st.waterDitchStartedMs = nowEpoch;
      st.waterRescueExpiresMs = nowEpoch + WATER_RESCUE_WINDOW_MS;
      st.rescuedByCallsign = null;
      st.y = 0;
      st.aglFt = 0;
      st.speedMs = 0;
      st.iasKt = 0;
      st.tasKt = 0;
      st.groundSpeedKt = 0;
      st.groundSpeedKmh = 0;
      st.onGround = true;

      if (activeAircraftRig) activeAircraftRig.root.visible = false;
      if (activeCockpitRig) activeCockpitRig.root.visible = false;

      _vec3A.set(st.x, 0, st.z);
      crashCtrl.triggerWaterDitch(
        _vec3A,
        st.headingDeg,
        impactSpeedMs,
        propsRef.current.aircraft,
        waterAssess.waterDepthM,
      );
      crashCameraFocus = {
        x: st.x,
        y: -2.5,
        z: st.z,
        dist: Math.max(46, propsRef.current.aircraft.wingspanM * 1.15),
      };
      cameraTrauma = 0.85;
      audio.playCrashExplosion();
      propsRef.current.onWaterDitch?.({
        lat: st.lat,
        lon: st.lon,
        waterDepthM: waterAssess.waterDepthM,
        seaZone: waterAssess.seaZoneName,
      });
    };

    const handleRescueResult = (res: WaterRescueResolution, selfId: string | null) => {
      const nowMs = performance.now();
      impactBannerRef.current = res.broadcastText;
      impactBannerUntilMsRef.current = nowMs + 6500;
      if (selfId && res.ping.pilotId === selfId) {
        const st = simStateRef.current;
        if (res.outcome === 'RESCUED') {
          st.waterDitched = false;
          st.crashed = false;
          st.crashReason = null;
          st.waterDitchStartedMs = null;
          st.waterRescueExpiresMs = null;
          st.rescuedByCallsign = res.rescuerCallsign ?? null;
          st.hullIntegrityPct = 100;
          st.y = 260;
          st.aglFt = 260 * 3.28084;
          st.altFt = st.groundElevationM * 3.28084 + st.aglFt;
          st.onGround = false;
          const safeSpeedMs = Math.max(68, (propsRef.current.aircraft.stallSpeedKt + 55) / 1.94384);
          st.speedMs = safeSpeedMs;
          st.tasKt = safeSpeedMs * 1.94384;
          st.iasKt = st.tasKt;
          controlsRef.current.enginesRunning = true;
          controlsRef.current.throttle = 0.72;
          controlsRef.current.gearDown = false;
          controlsRef.current.parkingBrake = false;
          crashCtrl.reset();
          crashCameraFocus = null;
          if (activeAircraftRig) activeAircraftRig.root.visible = true;
          audio.playSwitchClick();
        } else {
          triggerCrashVisual(res.broadcastText);
        }
      }
    };

    const handleServerCollision = (ev: ServerCollisionEvent, selfId: string | null) => {
      const st = simStateRef.current;
      const nowMs = performance.now();
      const myOutcome =
        selfId && ev.pilotA.id === selfId
          ? ev.pilotA
          : selfId && ev.pilotB.id === selfId
            ? ev.pilotB
            : null;

      // Always render fiery explosion at the collision coordinates for any pilot/spectator within 25 NM
      const distNm = haversineNm(st.lat, st.lon, ev.lat, ev.lon);
      if (distNm <= 25) {
        const loc = latLonToLocalMeters(st.originLat, st.originLon, ev.lat, ev.lon);
        const expY = Math.max(2, ev.altFt / 3.28084 - st.groundElevationM);
        destructCtrl.spawnScorchImpact(_vec3A.set(loc.x, expY, loc.z));
      }

      if (myOutcome) {
        st.hullIntegrityPct = Math.min(st.hullIntegrityPct, myOutcome.newHullIntegrityPct);
        impactBannerRef.current = ev.broadcastText;
        impactBannerUntilMsRef.current = nowMs + 6000;
        if (myOutcome.fatal || st.hullIntegrityPct <= 0) {
          triggerCrashVisual(myOutcome.summary);
        } else {
          controlsRef.current.damageRollBiasDegSec = THREE.MathUtils.clamp(
            (controlsRef.current.damageRollBiasDegSec ?? 0) + myOutcome.rollBiasDegPerSec,
            -18,
            18,
          );
          controlsRef.current.damagePitchBiasDegSec = THREE.MathUtils.clamp(
            (controlsRef.current.damagePitchBiasDegSec ?? 0) + myOutcome.pitchBiasDegPerSec,
            -6,
            6,
          );
          controlsRef.current.damageDragPenalty = Math.min(
            0.45,
            (controlsRef.current.damageDragPenalty ?? 0) + myOutcome.dragPenalty,
          );
          cameraTrauma = Math.max(cameraTrauma, 0.75);
          audio.playWingClipImpact();
        }
      } else {
        // Server-wide visibility: show collision alert banner & audible explosion for nearby spectators
        impactBannerRef.current = ev.broadcastText;
        impactBannerUntilMsRef.current = nowMs + 5500;
        if (distNm <= 5) {
          audio.playCrashExplosion();
          cameraTrauma = Math.max(cameraTrauma, 0.35);
        }
      }
    };

    const applyGraphicsQuality = (quality: GraphicsQuality) => {
      const dpr = window.devicePixelRatio || 1;
      if (isSoftwareGl) {
        renderer.setPixelRatio(quality === 'low' ? 0.75 : 1);
        renderer.shadowMap.enabled = false;
        sunLight.castShadow = false;
      } else {
        const pxRatio =
          quality === 'low'
            ? 0.75
            : quality === 'medium'
              ? 1
              : quality === 'high'
                ? Math.min(dpr, 1.5)
                : Math.min(dpr, 2);
        renderer.setPixelRatio(pxRatio);
        const shadowsOn = quality === 'high' || quality === 'ultra';
        renderer.shadowMap.enabled = shadowsOn;
        sunLight.castShadow = shadowsOn;
      }
      camera.far = TILE_GRID_SPECS[quality].cameraFarM;
      camera.updateProjectionMatrix();
      worldRig.setGraphicsQuality(quality);
    };

    applyGraphicsQuality(propsRef.current.graphicsQuality);

    const syncWreckageToScene = (sites: PersistedWreckageSite[]) => {
      crashCtrl.syncPersistedWreckage(
        sites,
        simStateRef.current.originLat,
        simStateRef.current.originLon,
        sampleTerrainAt,
      );
    };
    syncWreckageToScene(propsRef.current.persistedWreckage);

    rebuildHooksRef.current = {
      rebuildAircraft: (spec) => {
        mountAircraftAndCockpit(spec);
        if (activeAircraftRig) activeAircraftRig.root.visible = true;
      },
      rebuildAirport: (ap) => {
        worldRig.rebuildAirport(ap);
        syncWreckageToScene(propsRef.current.persistedWreckage);
      },
      resetCrash: () => {
        crashCtrl.reset();
        destructCtrl.reset();
        lastHitObjMs.clear();
        impactBannerRef.current = null;
        impactBannerUntilMsRef.current = 0;
        lastStruckIdRef.current = null;
        cameraTrauma = 0;
        crashCameraFocus = null;
        if (activeAircraftRig) activeAircraftRig.root.visible = true;
        syncWreckageToScene(propsRef.current.persistedWreckage);
      },
      applyGraphicsQuality,
      loadLocalGlb: async (url, cal) => {
        if (!activeAircraftRig) return false;
        const ok = await loadCustomGlbIntoRig(activeAircraftRig, propsRef.current.aircraft, url, cal);
        return ok;
      },
      triggerCrashVisual,
      triggerWaterDitchVisual,
      handleServerCollision,
      handleRescueResult,
      syncPersistedWreckage: syncWreckageToScene,
      isGlbLoaded: () => activeAircraftRig?.customGlbLoaded ?? false,
    };

    // Keyboard Input State
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (propsRef.current.phase === 'title') return;

      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        propsRef.current.onPauseToggle();
        return;
      }

      if (propsRef.current.phase !== 'playing') return;

      audio.unlock();

      if (!e.repeat) {
        switch (e.code) {
          case 'KeyC':
            propsRef.current.onCameraModeCycle();
            return;
          case 'KeyM':
            propsRef.current.onMuteToggle();
            return;
          case 'KeyH':
            propsRef.current.onHudCollapseToggle();
            return;
          case 'KeyY':
            propsRef.current.onToggleMouseControl();
            audio.playSwitchClick();
            return;
          case 'KeyT':
            propsRef.current.onCycleTimeScale();
            audio.playSwitchClick();
            return;
          case 'KeyG':
            controlsRef.current.gearDown = !controlsRef.current.gearDown;
            audio.playSwitchClick();
            return;
          case 'KeyF': {
            const caps = getAircraftCapabilities(propsRef.current.aircraft);
            if (!caps.hasFlaps) {
              impactBannerRef.current = `${propsRef.current.aircraft.shortName} HAS NO FLAPS`;
              impactBannerUntilMsRef.current = performance.now() + 1800;
              return;
            }
            controlsRef.current.flaps = Math.min(3, controlsRef.current.flaps + 1) as 0 | 1 | 2 | 3;
            audio.playSwitchClick();
            return;
          }
          case 'KeyV': {
            const caps = getAircraftCapabilities(propsRef.current.aircraft);
            if (!caps.hasFlaps) return;
            controlsRef.current.flaps = Math.max(0, controlsRef.current.flaps - 1) as 0 | 1 | 2 | 3;
            audio.playSwitchClick();
            return;
          }
          case 'KeyB': {
            const caps = getAircraftCapabilities(propsRef.current.aircraft);
            if (!caps.hasSpoilers) {
              impactBannerRef.current = `${propsRef.current.aircraft.shortName} HAS NO SPOILERS`;
              impactBannerUntilMsRef.current = performance.now() + 1800;
              return;
            }
            controlsRef.current.speedbrake = !controlsRef.current.speedbrake;
            audio.playSwitchClick();
            return;
          }
          case 'KeyX':
          case 'F2': {
            const caps = getAircraftCapabilities(propsRef.current.aircraft);
            if (!caps.hasReverseThrust) {
              impactBannerRef.current = `${propsRef.current.aircraft.shortName} HAS NO REVERSE THRUST`;
              impactBannerUntilMsRef.current = performance.now() + 2000;
              return;
            }
            if (!simStateRef.current.onGround) {
              impactBannerRef.current = 'REVERSE THRUST AVAILABLE ON GROUND ONLY';
              impactBannerUntilMsRef.current = performance.now() + 2000;
              return;
            }
            controlsRef.current.reverseThrust = !controlsRef.current.reverseThrust;
            if (controlsRef.current.reverseThrust) {
              controlsRef.current.throttle = 0;
              controlsRef.current.autothrottle = false;
            }
            impactBannerRef.current = controlsRef.current.reverseThrust
              ? 'REVERSE THRUST DEPLOYED'
              : 'REVERSE THRUST STOWED';
            impactBannerUntilMsRef.current = performance.now() + 2000;
            audio.playSwitchClick();
            return;
          }
          case 'KeyZ':
            controlsRef.current.autopilot = !controlsRef.current.autopilot;
            if (controlsRef.current.autopilot) {
              controlsRef.current.apTargetHeadingDeg = Math.round(simStateRef.current.headingDeg);
              controlsRef.current.apTargetAltFt = Math.max(3000, Math.round(simStateRef.current.altFt / 500) * 500);
              controlsRef.current.apTargetSpeedKt = Math.max(220, Math.round(simStateRef.current.iasKt));
            }
            audio.playSwitchClick();
            return;
          case 'KeyR': {
            const lookOffset =
              Math.abs(cockpitLookRef.current.targetYaw) > 0.04 ||
              Math.abs(cockpitLookRef.current.targetPitch) > 0.04;
            if (lookOffset) {
              cockpitLookRef.current.targetYaw = 0;
              cockpitLookRef.current.targetPitch = 0;
            } else {
              const caps = getAircraftCapabilities(propsRef.current.aircraft);
              if (caps.hasReverseThrust && simStateRef.current.onGround && simStateRef.current.enginesRunning) {
                controlsRef.current.reverseThrust = !controlsRef.current.reverseThrust;
                if (controlsRef.current.reverseThrust) {
                  controlsRef.current.throttle = 0;
                  controlsRef.current.autothrottle = false;
                }
                impactBannerRef.current = controlsRef.current.reverseThrust
                  ? 'REVERSE THRUST DEPLOYED'
                  : 'REVERSE THRUST STOWED';
                impactBannerUntilMsRef.current = performance.now() + 2000;
                audio.playSwitchClick();
              }
            }
            return;
          }
          case 'KeyL': {
            const cur = controlsRef.current.lights ?? createDefaultAircraftLights(simStateRef.current.coldAndDark);
            const nextLdg = !cur.landing;
            controlsRef.current.lights = { ...cur, landing: nextLdg, taxi: nextLdg };
            impactBannerRef.current = `LANDING & TAXI LIGHTS: ${nextLdg ? 'ON' : 'OFF'}`;
            impactBannerUntilMsRef.current = performance.now() + 2000;
            audio.playSwitchClick();
            return;
          }
          case 'Space':
            e.preventDefault();
            if (simStateRef.current.onGround && simStateRef.current.iasKt < 12) {
              controlsRef.current.parkingBrake = !controlsRef.current.parkingBrake;
              audio.playSwitchClick();
            } else {
              keys.add('Space');
            }
            return;
        }
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      keys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };

    const onBlur = () => {
      keys.clear();
      dragMode = null;
      mouseDeflectionRef.current = { x: 0, y: 0 };
    };

    // 3D Interactive Cockpit Raycaster, Cockpit Free Look-Around & External Orbit Pointer Controls
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let dragMode: null | 'orbit' | 'stick' | 'throttle' | 'cockpitLook' = null;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let stickDragPitch = 0;
    let stickDragRoll = 0;
    let lastHoverRayMs = 0;

    // 3D SAM Missile Trails & AAA Flak Burst Pool (Active Conflict Zones)
    const samGroup = new THREE.Group();
    scene.add(samGroup);
    const samGeo = new THREE.CylinderGeometry(0.45, 0.9, 26, 6);
    const samMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 });
    const flakGeo = new THREE.SphereGeometry(9, 8, 8);
    const flakMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.72 });
    const activeSamEffects: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number; isFlak: boolean }[] = [];
    let nextSamCheckMs = 0;
    let samInboundUntilMs = 0;
    const lastMidAirHitMs = new Map<string, number>();

    const updateNdc = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onDoubleClick = () => {
      const mode = propsRef.current.cameraMode;
      if (mode === 'cockpit' || mode === 'engineer' || mode === 'window') {
        cockpitLookRef.current.targetYaw = 0;
        cockpitLookRef.current.targetPitch = 0;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.phase !== 'playing') return;
      audio.unlock();
      updateNdc(e);
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      const camMode = propsRef.current.cameraMode;
      const isInsideCockpit = camMode === 'cockpit' || camMode === 'engineer';
      const isLookAroundView = isInsideCockpit || camMode === 'window';

      // Right-button drag ALWAYS initiates smooth 360° free look-around inside cockpit/engineer/window!
      if (isLookAroundView && e.button === 2) {
        dragMode = 'cockpitLook';
        return;
      }

      if (isInsideCockpit && activeCockpitRig && !propsRef.current.boardedHostId) {
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(activeCockpitRig.interactables, false);
        if (hits.length > 0) {
          const ctrlId = hits[0].object.userData.controlId as CockpitControlId | undefined;
          if (ctrlId === 'stick') {
            dragMode = 'stick';
            return;
          }
          if (ctrlId === 'throttle') {
            dragMode = 'throttle';
            return;
          }
          if (ctrlId === 'gear') {
            controlsRef.current.gearDown = !controlsRef.current.gearDown;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'flaps') {
            if (!getAircraftCapabilities(propsRef.current.aircraft).hasFlaps) {
              impactBannerRef.current = `${propsRef.current.aircraft.shortName} HAS NO FLAPS`;
              impactBannerUntilMsRef.current = performance.now() + 1800;
              return;
            }
            controlsRef.current.flaps = ((controlsRef.current.flaps + 1) % 4) as 0 | 1 | 2 | 3;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'spoiler') {
            if (!getAircraftCapabilities(propsRef.current.aircraft).hasSpoilers) {
              impactBannerRef.current = `${propsRef.current.aircraft.shortName} HAS NO SPOILERS`;
              impactBannerUntilMsRef.current = performance.now() + 1800;
              return;
            }
            controlsRef.current.speedbrake = !controlsRef.current.speedbrake;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'autopilot') {
            controlsRef.current.autopilot = !controlsRef.current.autopilot;
            if (controlsRef.current.autopilot) {
              controlsRef.current.apTargetHeadingDeg = Math.round(simStateRef.current.headingDeg);
              controlsRef.current.apTargetAltFt = Math.max(3000, Math.round(simStateRef.current.altFt / 500) * 500);
            }
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'brake') {
            controlsRef.current.parkingBrake = !controlsRef.current.parkingBrake;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'baroStd') {
            const nextStd = !controlsRef.current.baroStd;
            controlsRef.current.baroStd = nextStd;
            if (!nextStd) {
              controlsRef.current.baroSettingHpa = Math.round(propsRef.current.weather.qnhHpa || 1013);
            }
            impactBannerRef.current = nextStd
              ? 'BARO SET: STD 1013 hPa (29.92 inHg)'
              : `BARO SET: LOCAL QNH ${Math.round(controlsRef.current.baroSettingHpa ?? 1013)} hPa`;
            impactBannerUntilMsRef.current = performance.now() + 2400;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'pressMode') {
            controlsRef.current.pressMode = controlsRef.current.pressMode === 'MAN' ? 'AUTO' : 'MAN';
            impactBannerRef.current = `CABIN PRESSURIZATION MODE: ${controlsRef.current.pressMode}`;
            impactBannerUntilMsRef.current = performance.now() + 2400;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'packs') {
            controlsRef.current.packsOn = !(controlsRef.current.packsOn ?? true);
            impactBannerRef.current = `BLEED AIR PACKS: ${controlsRef.current.packsOn ? 'ON' : 'OFF'}`;
            impactBannerUntilMsRef.current = performance.now() + 2400;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'outflowClose') {
            controlsRef.current.pressMode = 'MAN';
            controlsRef.current.outflowValvePct = Math.max(0, (controlsRef.current.outflowValvePct ?? 45) - 15);
            impactBannerRef.current = `MAN OUTFLOW VALVE: ${Math.round(controlsRef.current.outflowValvePct)}%`;
            impactBannerUntilMsRef.current = performance.now() + 2000;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'outflowOpen') {
            controlsRef.current.pressMode = 'MAN';
            controlsRef.current.outflowValvePct = Math.min(100, (controlsRef.current.outflowValvePct ?? 45) + 15);
            impactBannerRef.current = `MAN OUTFLOW VALVE: ${Math.round(controlsRef.current.outflowValvePct)}%`;
            impactBannerUntilMsRef.current = performance.now() + 2000;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'reliefOverride') {
            controlsRef.current.reliefValveOverride = !controlsRef.current.reliefValveOverride;
            impactBannerRef.current = controlsRef.current.reliefValveOverride
              ? 'WARNING: SAFETY RELIEF VALVE OVERRIDDEN — OVERPRESSURE RISK!'
              : 'SAFETY RELIEF VALVE: NORMAL';
            impactBannerUntilMsRef.current = performance.now() + 2800;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'gpu') {
            if (simStateRef.current.onGround && simStateRef.current.groundSpeedKt < 3) {
              controlsRef.current.gpuConnected = !controlsRef.current.gpuConnected;
              impactBannerRef.current = controlsRef.current.gpuConnected
                ? 'EXTERNAL GPU CONNECTED · 115V 400Hz AC BUS ONLINE'
                : 'EXTERNAL GPU DISCONNECTED';
              impactBannerUntilMsRef.current = performance.now() + 2600;
              audio.playSwitchClick();
            }
            return;
          }
          if (ctrlId === 'battery') {
            controlsRef.current.batteryOn = !controlsRef.current.batteryOn;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'apu') {
            if (!getAircraftCapabilities(propsRef.current.aircraft).hasApu) {
              impactBannerRef.current = `${propsRef.current.aircraft.shortName} HAS NO APU — CALL EXTERNAL GPU`;
              impactBannerUntilMsRef.current = performance.now() + 2600;
              return;
            }
            if (controlsRef.current.batteryOn || controlsRef.current.gpuConnected) {
              controlsRef.current.apuRunning = !controlsRef.current.apuRunning;
            } else {
              impactBannerRef.current = 'TURN ON BATTERY OR CALL GPU BEFORE STARTING APU';
              impactBannerUntilMsRef.current = performance.now() + 2600;
            }
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'engStart') {
            const hasApu = getAircraftCapabilities(propsRef.current.aircraft).hasApu;
            if (controlsRef.current.enginesRunning) {
              controlsRef.current.enginesRunning = false;
              controlsRef.current.throttle = 0;
            } else if (controlsRef.current.gpuConnected || (hasApu && controlsRef.current.apuRunning)) {
              controlsRef.current.enginesRunning = true;
              impactBannerRef.current = 'ENGINES IGNITION · SPOOLING TO IDLE N1';
              impactBannerUntilMsRef.current = performance.now() + 2600;
            } else {
              impactBannerRef.current = hasApu
                ? 'CONNECT GPU OR START APU BLEED AIR TO START ENGINES'
                : 'NO APU INSTALLED — CONNECT EXTERNAL GPU TO START ENGINES';
              impactBannerUntilMsRef.current = performance.now() + 2800;
            }
            audio.playSwitchClick();
            return;
          }
        }
        // Clicked on empty cockpit/windshield space -> smooth Free Look-Around (when mouse-fly is OFF)
        if (!propsRef.current.mouseControlEnabled) {
          dragMode = 'cockpitLook';
        }
      } else if (isLookAroundView) {
        dragMode = 'cockpitLook';
      } else {
        dragMode = 'orbit';
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.phase !== 'playing') return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      // Mouse Control Flight Yoke Mode (tracks viewport mouse position with 6% deadzone)
      if (propsRef.current.mouseControlEnabled && e.pointerType === 'mouse' && dragMode === null) {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = THREE.MathUtils.clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
          const ny = THREE.MathUtils.clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
          const deadzone = 0.06;
          const applyDeadzone = (v: number) =>
            Math.abs(v) < deadzone ? 0 : (Math.sign(v) * (Math.abs(v) - deadzone)) / (1 - deadzone);
          mouseDeflectionRef.current = {
            x: applyDeadzone(nx),
            y: applyDeadzone(ny),
          };
          renderer.domElement.style.cursor = 'crosshair';
        }
      }

      if (dragMode === 'cockpitLook') {
        const lk = cockpitLookRef.current;
        lk.targetYaw = THREE.MathUtils.clamp(lk.targetYaw - dx * 0.0055, -2.53, 2.53); // ±145° full look-around
        lk.targetPitch = THREE.MathUtils.clamp(lk.targetPitch - dy * 0.0048, -0.92, 1.28); // Look down to pedestal & UP to Overhead Panel!
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      if (dragMode === 'orbit') {
        orbitYaw -= dx * 0.006;
        orbitPitch = THREE.MathUtils.clamp(orbitPitch + dy * 0.005, 0.05, 1.25);
        return;
      }
      if (dragMode === 'stick') {
        stickDragRoll = THREE.MathUtils.clamp(stickDragRoll + dx * 0.008, -1, 1);
        stickDragPitch = THREE.MathUtils.clamp(stickDragPitch + dy * 0.008, -1, 1);
        return;
      }
      if (dragMode === 'throttle') {
        controlsRef.current.throttle = THREE.MathUtils.clamp(controlsRef.current.throttle - dy * 0.006, 0, 1);
        return;
      }

      // Throttled 3D cockpit & Flight Engineer station hover detection
      const isInsideCockpit =
        propsRef.current.cameraMode === 'cockpit' || propsRef.current.cameraMode === 'engineer';
      if (isInsideCockpit && activeCockpitRig && !propsRef.current.boardedHostId) {
        const now = performance.now();
        if (now - lastHoverRayMs < 65) return;
        lastHoverRayMs = now;
        updateNdc(e);
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(activeCockpitRig.interactables, false);
        if (hits.length > 0) {
          const ctrlId = hits[0].object.userData.controlId as CockpitControlId;
          const label = hits[0].object.userData.label as string;
          hoveredLabelRef.current = label;
          activeCockpitRig.setHovered(ctrlId);
          renderer.domElement.style.cursor = 'pointer';
        } else {
          hoveredLabelRef.current = null;
          activeCockpitRig.setHovered(null);
          renderer.domElement.style.cursor = propsRef.current.mouseControlEnabled ? 'crosshair' : 'grab';
        }
      } else {
        hoveredLabelRef.current = null;
        renderer.domElement.style.cursor = propsRef.current.mouseControlEnabled ? 'crosshair' : 'grab';
      }
    };

    const onPointerUp = () => {
      dragMode = null;
      stickDragPitch = 0;
      stickDragRoll = 0;
    };

    const onWheel = (e: WheelEvent) => {
      if (propsRef.current.phase !== 'playing') return;
      if (propsRef.current.cameraMode === 'cockpit') {
        controlsRef.current.throttle = THREE.MathUtils.clamp(
          controlsRef.current.throttle - e.deltaY * 0.0005,
          0,
          1,
        );
      } else if (propsRef.current.cameraMode === 'satellite') {
        satAltitudeM = THREE.MathUtils.clamp(satAltitudeM + e.deltaY * 2.2, 420, 9500);
      } else {
        orbitDist = THREE.MathUtils.clamp(orbitDist + e.deltaY * 0.06, 26, 220);
      }
    };

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: true });
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Main Simulation & Rendering Loop (paced with afterDraw on Software WebGL!)
    let disposed = false;
    let frameId = 0;
    let lastTimeMs = performance.now();
    let lastHudEmitMs = 0;
    let lastMpEmitMs = 0;
    let titleAngle = 0.55;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const nowMs = performance.now();
      const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;

      const {
        phase,
        airport,
        runway,
        aircraft,
        cameraMode,
        weather,
        flightPlan,
        lnavEnabled,
        timeScale,
        timeOffsetHours,
        trafficContacts,
        boardedHostId,
        onTelemetry,
        onSendMultiplayerState,
        onWaypointAdvance,
      } = propsRef.current;
      const boardedContact = boardedHostId
        ? trafficContacts.find((c) => c.id === boardedHostId && !c.crashed) ?? null
        : null;
      const knownAirports = getAllKnownAirports();

      // Advance timelapse simulation clock offset so 2x..20x smoothly cycles day/night too
      if (phase === 'playing' && timeScale > 1) {
        extraSimTimeMsRef.current += rawDt * (timeScale - 1) * 1000;
      }

      // Compute Real-Time Solar Day/Night Lighting from Timestamp + Current Timezone/Longitude
      const solar = computeSolarEnvironment(
        Date.now() + extraSimTimeMsRef.current,
        simStateRef.current.lat,
        simStateRef.current.lon,
        timeOffsetHours,
      );
      solarRef.current = solar;

      // Apply Weather + Astronomical Solar Day/Night Sky, Fog, and Sun/Moon Lighting
      const weatherSky =
        weather.condition === 'STORM'
          ? skyColorStorm
          : weather.condition === 'OVERCAST' || weather.condition === 'RAIN'
            ? skyColorOvercast
            : skyColorClear;
      _targetSkyColor.copy(skyColorNight).lerp(weatherSky, solar.dayFactor);
      if (solar.twilightFactor > 0.08 && weather.condition !== 'STORM') {
        _targetSkyColor.lerp(skyColorGolden, solar.twilightFactor * 0.42);
      }
      const skyLerp = Math.min(1, rawDt * 6.5);
      (scene.background as THREE.Color).lerp(_targetSkyColor, skyLerp);
      const fog = scene.fog as THREE.FogExp2;
      fog.color.copy(scene.background as THREE.Color);
      const targetFogDensity =
        weather.visibilityM < 3000 ? 0.00024 : weather.visibilityM < 6000 ? 0.00012 : 0.000038;
      fog.density = THREE.MathUtils.lerp(fog.density, targetFogDensity, Math.min(1, rawDt * 3));

      // Update IBL Environment + Sun/Moon Lighting Rig dynamically for genuine Night vs Day contrast
      scene.environmentIntensity = 0.07 + solar.dayFactor * 0.93;
      hemiLight.intensity = 0.07 + solar.dayFactor * 0.85;
      sunLight.intensity = solar.dayFactor > 0.05 ? 0.28 + solar.dayFactor * 2.0 : 0.16;
      if (solar.dayFactor <= 0.05) {
        sunLight.color.copy(moonCol);
      } else if (solar.twilightFactor > 0.2) {
        sunLight.color.copy(sunDayCol).lerp(sunGoldenCol, solar.twilightFactor * 0.75);
      } else {
        sunLight.color.copy(sunDayCol);
      }
      renderer.toneMappingExposure = 0.72 + solar.dayFactor * 0.36;

      // Helper to determine active ILS target airport & runway (current selected airport/runway within 25 NM, else flight plan arrival)
      const getIlsTarget = (): { ap: AirportSpec; rwy: RunwaySpec } => {
        const distCur = haversineNm(simStateRef.current.lat, simStateRef.current.lon, airport.lat, airport.lon);
        if (distCur <= 25) {
          return { ap: airport, rwy: runway };
        }
        if (flightPlan) {
          const arrAp = getAirportByIcao(flightPlan.arrivalIcao);
          const distArr = haversineNm(simStateRef.current.lat, simStateRef.current.lon, arrAp.lat, arrAp.lon);
          if (distArr < 35 || distArr < distCur) {
            const arrRwy = arrAp.runways.find((r) => r.id === flightPlan.arrivalRunway) ?? arrAp.runways[0];
            return { ap: arrAp, rwy: arrRwy };
          }
        }
        return { ap: airport, rwy: runway };
      };

      // Update physics only while playing — with fixed-dt sub-stepping for 1x/2x/5x/10x/20x timelapse!
      if (phase === 'playing') {
        const ctrl = controlsRef.current;

        // Read continuous keyboard + 3D stick + Touchscreen Joystick + Mouse Fly inputs
        const keyPitch =
          (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) -
          (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
        const keyRoll =
          (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
          (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
        const keyYaw = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);

        const touch = touchInputRef.current;
        const mouseActive = propsRef.current.mouseControlEnabled;
        if (!mouseActive) {
          mouseDeflectionRef.current = { x: 0, y: 0 };
        }

        if (dragMode === 'stick') {
          ctrl.pitchInput = stickDragPitch;
          ctrl.rollInput = stickDragRoll;
        } else if (touch.active && (touch.pitch !== 0 || touch.roll !== 0)) {
          ctrl.pitchInput = touch.pitch;
          ctrl.rollInput = touch.roll;
        } else if (keyPitch !== 0 || keyRoll !== 0) {
          ctrl.pitchInput = keyPitch;
          ctrl.rollInput = keyRoll;
        } else if (mouseActive) {
          ctrl.pitchInput = mouseDeflectionRef.current.y;
          ctrl.rollInput = mouseDeflectionRef.current.x;
        } else {
          ctrl.pitchInput = 0;
          ctrl.rollInput = 0;
        }

        ctrl.yawInput = touch.yaw !== 0 ? touch.yaw : keyYaw;
        ctrl.brakes = keys.has('Space');

        if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Equal')) {
          ctrl.throttle = Math.min(1, ctrl.throttle + rawDt * 0.45);
          if (ctrl.throttle > 0.25) ctrl.parkingBrake = false;
        }
        if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('Minus')) {
          ctrl.throttle = Math.max(0, ctrl.throttle - rawDt * 0.45);
        }

        // Fixed-dt sub-stepping so 2x, 5x, 10x, 20x timelapse stays 100% aerodynamically stable!
        const totalSimDt = rawDt * timeScale;
        const subSteps = Math.min(24, Math.max(1, Math.ceil(totalSimDt / 0.04)));
        const stepDt = totalSimDt / subSteps;
        let wpAdvancedThisTick = false;

        for (let s = 0; s < subSteps; s++) {
          if (simStateRef.current.crashed) break;

          // Precision LNAV Cross-Track Error + Wind-Crab Guidance
          const lnavGuid = computeLnavGuidance(
            simStateRef.current.lat,
            simStateRef.current.lon,
            simStateRef.current.groundSpeedKt,
            simStateRef.current.tasKt,
            weather.windDirDeg,
            weather.windSpeedKt,
            flightPlan,
          );
          lnavRef.current = lnavGuid;

          if (lnavGuid && flightPlan) {
            if (lnavGuid.shouldAdvance && !wpAdvancedThisTick) {
              wpAdvancedThisTick = true;
              onWaypointAdvance(flightPlan.activeWaypointIndex + 1);
            }
            ctrl.apLnavBearingDeg = lnavEnabled ? lnavGuid.commandedHeadingDeg : null;
            ctrl.apLnavTargetAltFt = lnavEnabled ? lnavGuid.targetAltFt : null;
          } else {
            ctrl.apLnavBearingDeg = null;
            ctrl.apLnavTargetAltFt = null;
          }

          // Live ILS Localizer, 3° Glideslope, PAPI-4, OM/MM/IM Marker Beacons & CAT III Autoland FMA
          const ilsTarget = getIlsTarget();
          const ilsGuid = evaluateIlsAndMarkers(
            simStateRef.current.lat,
            simStateRef.current.lon,
            simStateRef.current.altFt,
            simStateRef.current.headingDeg,
            simStateRef.current.onGround,
            ilsTarget.ap,
            ilsTarget.rwy,
            aircraft,
            ctrl.ilsEnabled,
            ctrl.autopilot,
            simStateRef.current.groundSpeedKt,
          );
          ilsRef.current = ilsGuid;
          ctrl.ilsCourseDeg = ilsGuid.courseDeg;
          ctrl.ilsLocDots = ilsGuid.locDots;
          ctrl.ilsGsDots = ilsGuid.gsDots;
          ctrl.ilsTargetAltFt = ilsGuid.targetGsAltFt;
          ctrl.ilsLocCaptured = ilsGuid.locCaptured;
          ctrl.ilsGsCaptured = ilsGuid.gsCaptured;
          ctrl.ilsCrossTrackM = ilsGuid.crossTrackM;
          ctrl.ilsApproachDistNm = ilsGuid.approachDistNm;
          ctrl.ilsAutolandSupported = ilsGuid.autolandSupported;
          ctrl.ilsAutolandPhase = ilsGuid.autolandPhase;

          // CAT III ILS Autoland automatic configuration schedule (when supported & engaged!)
          const acSysCaps = getAircraftCapabilities(aircraft);
          if (
            ctrl.ilsEnabled &&
            ctrl.autopilot &&
            ilsGuid.autolandSupported &&
            (ilsGuid.autolandPhase === 'LAND_ARMED' ||
              ilsGuid.autolandPhase === 'LAND_3' ||
              ilsGuid.autolandPhase === 'FLARE')
          ) {
            const vApp = getApproachSpeedKt(aircraft);
            if (ilsGuid.approachDistNm <= 5.6 && !ctrl.gearDown) {
              ctrl.gearDown = true;
            }
            if (acSysCaps.hasFlaps && ilsGuid.approachDistNm <= 4.2 && ctrl.flaps < 3) {
              ctrl.flaps = 3;
            }
            if (acSysCaps.hasDroopNoseVisor && ilsGuid.approachDistNm <= 6.5) {
              ctrl.concordeNoseMode = '12.5';
            }
            if (ctrl.autothrottle) {
              ctrl.apTargetSpeedKt =
                ilsGuid.approachDistNm > 6.2
                  ? vApp + 12
                  : ilsGuid.approachDistNm > 4.0
                    ? vApp + 6
                    : vApp;
            }
          } else if (
            ctrl.ilsEnabled &&
            ctrl.autopilot &&
            ilsGuid.autolandSupported &&
            simStateRef.current.onGround &&
            (ilsGuid.autolandPhase === 'ROLLOUT' || ilsGuid.autolandPhase === 'COMPLETE')
          ) {
            // Auto-deploy ground spoilers & reverse thrust (if supported) & retard throttle on touchdown rollout
            if (acSysCaps.hasSpoilers) ctrl.speedbrake = true;
            if (acSysCaps.hasReverseThrust) ctrl.reverseThrust = ilsGuid.autolandPhase === 'ROLLOUT';
            ctrl.throttle = 0;
            ctrl.autothrottle = false;
            if (ilsGuid.autolandPhase === 'COMPLETE') {
              ctrl.reverseThrust = false;
              ctrl.parkingBrake = true;
              ctrl.autopilot = false;
            }
          } else if (
            ctrl.ilsEnabled &&
            ctrl.autopilot &&
            !ilsGuid.autolandSupported &&
            !simStateRef.current.onGround &&
            ilsGuid.locCaptured &&
            simStateRef.current.aglFt <= 185 &&
            ilsGuid.approachDistNm < 1.2
          ) {
            // CAT I / Non-Autoland Aircraft: disconnect AP at 185 ft Decision Height for manual landing!
            ctrl.autopilot = false;
            impactBannerRef.current = `MINIMUMS · ${ilsGuid.autolandReason} — MANUAL LANDING`;
            impactBannerUntilMsRef.current = nowMs + 4200;
            audio.playSwitchClick();
          }

          const prevCrashed = simStateRef.current.crashed;
          const wasAirborne = !simStateRef.current.onGround;
          const preTouchdownVsFpm = simStateRef.current.vsFpm;
          ctrl.localTerrainOffsetM = sampleLocalTerrainY(
            airport,
            simStateRef.current.x,
            simStateRef.current.z,
            knownAirports,
          );
          simStateRef.current = stepFlightPhysics(simStateRef.current, ctrl, aircraft, weather, stepDt);

          // Authentic per-aircraft landing touchdown sound (tire chirp + gear oleo thud + suspension bump!)
          if (wasAirborne && simStateRef.current.onGround && !simStateRef.current.crashed) {
            audio.playTouchdownSound(aircraft, preTouchdownVsFpm, simStateRef.current.groundSpeedKt);
            cameraTrauma = Math.max(cameraTrauma, Math.min(0.45, Math.abs(preTouchdownVsFpm) / 850));
          }
          if (
            !simStateRef.current.crashed &&
            simStateRef.current.pressStatus === 'CRITICAL_OVERPRESS' &&
            s === 0 &&
            nowMs % 900 < 50
          ) {
            audio.playOverpressureAlarm(true);
          }

          // Append satellite map flight path trace breadcrumb whenever moved >= 80 meters
          const movedSinceTrailM = Math.hypot(
            simStateRef.current.x - lastTrailPosRef.current.x,
            simStateRef.current.z - lastTrailPosRef.current.z,
          );
          if (movedSinceTrailM >= 80) {
            lastTrailPosRef.current = { x: simStateRef.current.x, z: simStateRef.current.z };
            trailRef.current.push({
              lat: simStateRef.current.lat,
              lon: simStateRef.current.lon,
              altFt: simStateRef.current.altFt,
            });
            if (trailRef.current.length > 1500) {
              trailRef.current.shift();
            }
          }

          // Check if the aircraft impacted or ditched into water (coastal ocean / water runway / open sea)
          const crashedIntoWaterOrTouchedWater =
            (!prevCrashed &&
              simStateRef.current.crashed &&
              !simStateRef.current.thermalMelted &&
              simStateRef.current.aglFt < 120 &&
              !/OVERPRESSURE|BURST|MELTDOWN/i.test(simStateRef.current.crashReason || '')) ||
            (wasAirborne &&
              simStateRef.current.onGround &&
              !simStateRef.current.crashed &&
              !simStateRef.current.waterDitched);

          if (crashedIntoWaterOrTouchedWater) {
            const waterAssess = assessWaterSurface(
              simStateRef.current.lat,
              simStateRef.current.lon,
              airport,
              simStateRef.current.x,
              simStateRef.current.z,
              knownAirports,
              Math.max(0, simStateRef.current.groundElevationM),
            );
            if (waterAssess.isWater) {
              triggerWaterDitchVisual(waterAssess);
              break;
            }
          }

          if (!prevCrashed && simStateRef.current.crashed) {
            if (activeAircraftRig) activeAircraftRig.root.visible = false;
            if (activeCockpitRig) activeCockpitRig.root.visible = false;
            const snap = { ...simStateRef.current };
            _vec3A.set(snap.x, snap.y, snap.z);
            const onSettled = buildWreckageSaveCallback(
              snap,
              aircraft,
              snap.thermalMelted,
              snap.crashReason || 'Crash impact',
            );
            if (snap.thermalMelted) {
              crashCtrl.triggerThermalMeltdown(_vec3A, snap.headingDeg, snap.speedMs, aircraft, onSettled);
            } else {
              crashCtrl.trigger(_vec3A, snap.headingDeg, snap.speedMs, aircraft, onSettled);
            }
            cameraTrauma = 1.0;
            audio.playCrashExplosion();
            propsRef.current.onCrashed(snap);
            break;
          }

          // Destructible World Object Collisions (Runway Lights, Twin Towers, Terminals, Vehicles, Ships)
          if (!simStateRef.current.crashed && simStateRef.current.tasKt > 18) {
            const ownRadius = Math.max(5.5, aircraft.wingspanM * 0.25);
            const ownHalfH = Math.max(2.5, aircraft.gearHeightM + 2.5);
            const destructibles = worldRig.getDestructibles();
            for (let di = 0; di < destructibles.length; di++) {
              const obj = destructibles[di];
              if (obj.collapsed) continue;
              const prevHit = lastHitObjMs.get(obj.id) ?? 0;
              if (nowMs - prevHit < 1500) continue;

              // World position of destructible object (handles both static buildings & moving vehicles/ships)
              obj.object3d.getWorldPosition(_vec3B);
              const dx = simStateRef.current.x - _vec3B.x;
              const dz = simStateRef.current.z - _vec3B.z;
              const hitRadius = obj.radiusM + ownRadius;
              if (dx * dx + dz * dz > hitRadius * hitRadius) continue;
              const ownBottomY = simStateRef.current.y;
              const ownTopY = simStateRef.current.y + ownHalfH;
              if (ownBottomY > _vec3B.y + obj.heightM || ownTopY < _vec3B.y - 1.5) continue;

              lastHitObjMs.set(obj.id, nowMs);
              const impact = resolveObjectImpact({
                aircraftDurability: aircraft.structuralDurability,
                aircraftMassFactor: aircraft.massFactor,
                aircraftHullIntegrityPct: simStateRef.current.hullIntegrityPct,
                impactSpeedKt: simStateRef.current.tasKt,
                objectDurability: obj.durability,
                objectKind: obj.kind,
                objectLabel: obj.label,
              });
              _vec3A.set(simStateRef.current.x, Math.max(2, simStateRef.current.y + 2), simStateRef.current.z);

              lastStruckIdRef.current = obj.id;
              obj.damaged = true;
              if (impact.objectDestroyed) {
                destructCtrl.spawnCollapse(obj, _vec3A, simStateRef.current.headingDeg);
                audio.playCrashExplosion();
                if (obj.kind === 'twin-tower' || obj.kind === 'atc-tower' || obj.kind === 'terminal') {
                  crashCameraFocus = {
                    x: _vec3B.x,
                    y: Math.max(40, Math.min(obj.heightM * 0.52, simStateRef.current.y)),
                    z: _vec3B.z,
                    dist: obj.kind === 'twin-tower' ? 240 : 125,
                  };
                }
              } else {
                destructCtrl.spawnScorchImpact(_vec3A);
                audio.playSwitchClick();
              }

              simStateRef.current.hullIntegrityPct = Math.max(
                0,
                simStateRef.current.hullIntegrityPct - impact.aircraftHullDamagePct,
              );
              simStateRef.current.speedMs = Math.max(
                0,
                simStateRef.current.speedMs - impact.speedPenaltyKt / 1.94384,
              );
              impactBannerRef.current = impact.summary;
              impactBannerUntilMsRef.current = nowMs + 4200;
              cameraTrauma = Math.max(cameraTrauma, impact.aircraftDestroyed ? 1.0 : 0.45);

              if (impact.aircraftDestroyed || simStateRef.current.hullIntegrityPct <= 0) {
                triggerCrashVisual(impact.summary);
                break;
              }
            }
          }

          // Evaluate GPWS on each sub-step so altitude callouts (500, 200, 50..) never skip at high timelapse
          const liveGpws = evaluateGpws({
            aglFt: simStateRef.current.aglFt,
            prevAglFt: simStateRef.current.prevAglFt,
            vsFpm: simStateRef.current.vsFpm,
            iasKt: simStateRef.current.iasKt,
            pitchDeg: simStateRef.current.pitchDeg,
            rollDeg: simStateRef.current.rollDeg,
            gearDown: ctrl.gearDown,
            flaps: ctrl.flaps,
            throttle: simStateRef.current.effectiveThrottle,
            onGround: simStateRef.current.onGround,
            crashed: simStateRef.current.crashed,
            isAirbus: aircraft.manufacturer === 'Airbus',
          });
          if (liveGpws.severity !== 'NONE') {
            gpwsRef.current = liveGpws;
            gpwsHoldUntilMsRef.current = nowMs + (liveGpws.severity === 'CALLOUT' ? 1850 : 600);
            audio.playGpwsAlert(liveGpws.code, liveGpws.speech, liveGpws.severity);
          } else if (nowMs > gpwsHoldUntilMsRef.current && s === subSteps - 1) {
            gpwsRef.current = liveGpws;
          }
        }

        // Play Marker Beacon Morse audio when over OM / MM / IM
        if (!simStateRef.current.crashed && ilsRef.current.markerBeacon) {
          audio.playMarkerBeacon(ilsRef.current.markerBeacon);
        }

        // Evaluate TCAS II against live traffic
        const tcas = evaluateTcas(
          {
            lat: simStateRef.current.lat,
            lon: simStateRef.current.lon,
            altFt: simStateRef.current.altFt,
            headingDeg: simStateRef.current.headingDeg,
            speedKt: simStateRef.current.tasKt,
            vsFpm: simStateRef.current.vsFpm,
            onGround: simStateRef.current.onGround,
          },
          trafficContacts,
        );
        tcasRef.current = tcas;

        if (!simStateRef.current.crashed) {
          if (tcas.highestLevel === 'RA_CLIMB' || tcas.highestLevel === 'RA_DESCEND' || tcas.highestLevel === 'TA') {
            audio.playTcasAlert(tcas.highestLevel);
          }
          if (simStateRef.current.stalling) {
            audio.playStallWarning();
          }
          if (
            simStateRef.current.pressStatus === 'CRITICAL_OVERPRESS' ||
            simStateRef.current.pressStatus === 'HIGH_DIFF'
          ) {
            audio.playOverpressureAlarm(simStateRef.current.pressStatus === 'CRITICAL_OVERPRESS');
          }
        }
      }

      const st = simStateRef.current;

      // Evaluate Global Active Conflict Zones / Air Defense SAM Threats & 3D Flak/Missile Visuals
      const conflictAssess = evaluateConflictZoneThreat(
        st.lat,
        st.lon,
        st.altFt,
        st.onGround,
        aircraft,
        nowMs < samInboundUntilMs,
      );
      conflictRef.current = conflictAssess;

      if (phase === 'playing' && !st.crashed && !boardedContact) {
        if (conflictAssess.rwrState === 'LOCKED' || conflictAssess.rwrState === 'MISSILE_LAUNCH') {
          audio.playMissileWarning(conflictAssess.rwrState === 'MISSILE_LAUNCH');
          if (conflictAssess.insideZone && conflictAssess.engagementRiskPct > 0 && nowMs > nextSamCheckMs) {
            nextSamCheckMs = nowMs + (conflictAssess.insideZone.threatLevel === 'EXTREME' ? 4200 : 6800);
            samInboundUntilMs = nowMs + 2800;

            // Spawn visible 3D SAM missile streak & AAA flak burst around aircraft
            const samMesh = new THREE.Mesh(samGeo, samMat);
            const sx = st.x + (Math.random() - 0.5) * 420;
            const sy = Math.max(0, st.y - 360);
            const sz = st.z + (Math.random() - 0.5) * 420;
            samMesh.position.set(sx, sy, sz);
            samGroup.add(samMesh);
            activeSamEffects.push({
              mesh: samMesh,
              vx: (st.x - sx) * 0.85,
              vy: Math.max(140, (st.y - sy) * 0.95),
              vz: (st.z - sz) * 0.85,
              life: 1.6,
              isFlak: false,
            });
            const flak = new THREE.Mesh(flakGeo, flakMat);
            flak.position.set(st.x + (Math.random() - 0.5) * 140, st.y + (Math.random() - 0.5) * 60, st.z + (Math.random() - 0.5) * 140);
            samGroup.add(flak);
            activeSamEffects.push({ mesh: flak, vx: 0, vy: 4, vz: 0, life: 2.2, isFlak: true });

            if (Math.random() * 100 < conflictAssess.engagementRiskPct) {
              const samRes = resolveAntiAirEngagement({
                aircraft,
                gForce: st.gForce,
                mach: st.mach,
                rollDeg: st.rollDeg,
                hullIntegrityPct: st.hullIntegrityPct,
                threatLevel: conflictAssess.insideZone.threatLevel,
              });
              impactBannerRef.current = `${samRes.summary} · ${conflictAssess.insideZone.name}`;
              impactBannerUntilMsRef.current = nowMs + 4200;
              if (!samRes.evaded) {
                cameraTrauma = Math.max(cameraTrauma, samRes.fatal ? 1.0 : 0.65);
                st.hullIntegrityPct = Math.max(0, st.hullIntegrityPct - samRes.hullDamagePct);
                if (samRes.fatal || st.hullIntegrityPct <= 0) {
                  triggerCrashVisual(`${samRes.summary} (${conflictAssess.insideZone.name})`);
                } else {
                  audio.playWingClipImpact();
                  controlsRef.current.damageRollBiasDegSec = (controlsRef.current.damageRollBiasDegSec ?? 0) + (Math.random() > 0.5 ? 4.5 : -4.5);
                  controlsRef.current.damageDragPenalty = Math.min(0.45, (controlsRef.current.damageDragPenalty ?? 0) + 0.14);
                }
              }
            }
          }
        }
      }

      // Step active 3D SAM/Flak projectiles
      for (let i = activeSamEffects.length - 1; i >= 0; i--) {
        const fx = activeSamEffects[i];
        fx.life -= rawDt;
        fx.mesh.position.x += fx.vx * rawDt;
        fx.mesh.position.y += fx.vy * rawDt;
        fx.mesh.position.z += fx.vz * rawDt;
        if (fx.isFlak) {
          fx.mesh.scale.addScalar(rawDt * 0.9);
        }
        if (fx.life <= 0) {
          samGroup.remove(fx.mesh);
          activeSamEffects.splice(i, 1);
        }
      }

      // Trigger Sonic Boom audio shockwave & brief cockpit shudder when breaking Mach 1.0!
      if (phase === 'playing' && !st.crashed && !st.onGround && prevMach < 0.99 && st.mach >= 1.0) {
        audio.playSonicBoom();
        cameraTrauma = Math.max(cameraTrauma, 0.36);
        impactBannerRef.current = `SONIC BOOM · MACH ${st.mach.toFixed(2)} SHOCKWAVE`;
        impactBannerUntilMsRef.current = nowMs + 3400;
      }
      prevMach = st.mach;

      // Sync Ownship 3D Transform directly from 6-DOF attitude quaternion (zero gimbal lock in 360° loops/rolls!)
      aircraftAnchor.position.set(st.x, st.y, st.z);
      aircraftAnchor.quaternion.set(st.qx, st.qy, st.qz, st.qw).normalize();

      const viewingOwnCockpit =
        !boardedContact && phase !== 'title' && (cameraMode === 'cockpit' || cameraMode === 'engineer');

      // Local 5-minute SAR countdown fallback: if unrescued after 5:00 -> normal crash!
      if (st.waterDitched && !st.crashed && st.waterRescueExpiresMs && Date.now() >= st.waterRescueExpiresMs) {
        triggerCrashVisual(`WATER CRASH (${Math.round(st.waterDepthM)}m depth · 5:00 SAR window expired)`);
      }

      if (activeAircraftRig) {
        activeAircraftRig.setGearDeploy(st.gearDeploy);
        activeAircraftRig.setLights(
          controlsRef.current.lights ?? createDefaultAircraftLights(st.coldAndDark),
          nowMs / 1000,
          st.electricalPowerOn,
        );
        const cCtrl = controlsRef.current;
        activeAircraftRig.setControlSurfaces(
          {
            pitchInput: cCtrl.pitchInput,
            rollInput: cCtrl.rollInput,
            yawInput: cCtrl.yawInput,
            flaps: st.hasFlaps ? (cCtrl.flaps ?? 0) / 3 : 0,
            spoilers: st.hasSpoilers ? Boolean(cCtrl.speedbrake) : false,
            gearDeploy: st.gearDeploy,
            concordeNoseMode: cCtrl.concordeNoseMode ?? st.concordeNoseMode,
            hasFlaps: st.hasFlaps,
            hasSpoilers: st.hasSpoilers,
          },
          rawDt,
        );
        activeAircraftRig.setReverseThrust(st.reverseThrustDeploy);
        activeAircraftRig.setThermalGlow(st.skinThermalRatio);
        activeAircraftRig.setEngineVisuals(rawDt, st.engineN1Pct, st.effectiveThrottle);
        activeAircraftRig.setSonicBoom(st.mach, rawDt);
        activeAircraftRig.root.visible = !st.crashed && !st.waterDitched && !boardedContact && !viewingOwnCockpit;
        const shadowOpacity = Math.max(0, 0.48 * solar.dayFactor * (1 - st.aglFt / 180));
        activeAircraftRig.contactShadow.visible = shadowOpacity > 0.02;
        (activeAircraftRig.contactShadow.material as THREE.MeshBasicMaterial).opacity = shadowOpacity;
        activeAircraftRig.contactShadow.position.y = -(st.y - st.terrainHeightM) + 0.06;
      }

      // Ground-only Landing & Taxi Light Pools (illuminates ground area only, no visible 3D cones; dims with illuminated area & atmospheric resistance!)
      groundLightRig.update(
        st,
        aircraft,
        controlsRef.current.lights ?? createDefaultAircraftLights(st.coldAndDark),
        weather,
        solar.dayFactor,
        !boardedContact,
      );

      if (activeCockpitRig) {
        activeCockpitRig.root.visible = !st.crashed && !st.waterDitched && viewingOwnCockpit;
        if (activeCockpitRig.root.visible) {
          const panelLit = Boolean(controlsRef.current.lights?.cabinPanel ?? true) && (solar.lightsOn || true);
          activeCockpitRig.update(
            st,
            controlsRef.current,
            tcasRef.current,
            ilsRef.current,
            flightPlan,
            Boolean(controlsRef.current.lights?.cabinPanel ?? solar.lightsOn) && panelLit,
            nowMs / 1000,
            conflictRef.current,
            propsRef.current.unitSystem,
          );
        }
      }

      // Sync 3D Mobile GPU Cart parked beside nose when Cold & Dark GPU is connected
      worldRig.setGpuCartState(
        !boardedContact && st.gpuConnected && st.onGround,
        st.x,
        st.z,
        st.headingDeg,
      );

      // Active focus coordinates (follows boarded online player if riding aboard another plane!)
      const viewLat = boardedContact ? boardedContact.lat : st.lat;
      const viewLon = boardedContact ? boardedContact.lon : st.lon;
      const viewAglFt = boardedContact ? Math.max(0, boardedContact.altFt - airport.elevationFt) : st.aglFt;

      // Position Sun/Moon Directional Light along astronomical sun direction (above horizon for shadow safety)
      const focusLocal = boardedContact
        ? latLonToLocalMeters(st.originLat, st.originLon, boardedContact.lat, boardedContact.lon)
        : { x: st.x, z: st.z };
      const focusY = boardedContact
        ? Math.max(0, boardedContact.altFt / 3.28084 - st.groundElevationM)
        : st.y;
      const sunElevY = solar.dayFactor > 0.05 ? Math.max(0.22, solar.sunDir.y) : 0.48;
      sunLight.position.set(
        focusLocal.x + solar.sunDir.x * 320,
        focusY + sunElevY * 320,
        focusLocal.z + solar.sunDir.z * 320,
      );
      sunLight.target.position.set(focusLocal.x, focusY, focusLocal.z);

      // Update Earth Engine Satellite + 3D Mountain Terrain Tiles, Nearby Global Airports, Unique Landmarks
      const priorityIcaos = flightPlan ? [airport.icao, flightPlan.arrivalIcao] : [airport.icao];
      worldRig.update(
        viewLat,
        viewLon,
        st.originLat,
        st.originLon,
        viewAglFt,
        weather,
        solar,
        rawDt * Math.min(4, timeScale),
        priorityIcaos,
      );

      // Update Live Online Multiplayer Aircraft 3D Meshes (Zero AI!) + Mid-Air Collision Check
      const activeTrafficIds = new Set<string>();
      for (const c of trafficContacts) {
        if (c.crashed) continue;
        const distNm = haversineNm(viewLat, viewLon, c.lat, c.lon);
        if (distNm > 25 && c.id !== boardedHostId) continue;

        activeTrafficIds.add(c.id);
        let entry = trafficRigs.get(c.id);
        if (!entry || entry.aircraftId !== c.aircraftId) {
          if (entry) {
            trafficGroup.remove(entry.rig.root);
            entry.rig.dispose();
          }
          const tSpec = getAircraftById(c.aircraftId as AircraftId);
          const tRig = buildProceduralAircraft(tSpec);
          tRig.setGearDeploy(c.gearDown ? 1 : 0);
          trafficGroup.add(tRig.root);
          entry = { rig: tRig, aircraftId: c.aircraftId };
          trafficRigs.set(c.id, entry);
        }

        const local = latLonToLocalMeters(st.originLat, st.originLon, c.lat, c.lon);
        const yM = Math.max(0, c.altFt / 3.28084 - st.groundElevationM);
        // Smooth exponential interpolation so multiplayer flights & passenger boarding look silky smooth
        if (entry.rig.root.position.lengthSq() < 0.01) {
          entry.rig.root.position.set(local.x, yM, local.z);
        } else {
          entry.rig.root.position.lerp(_vec3A.set(local.x, yM, local.z), Math.min(1, rawDt * 9));
        }
        if (
          typeof c.qx === 'number' &&
          typeof c.qy === 'number' &&
          typeof c.qz === 'number' &&
          typeof c.qw === 'number'
        ) {
          _quat.set(c.qx, c.qy, c.qz, c.qw).normalize();
        } else {
          _euler.set(
            THREE.MathUtils.degToRad(c.pitchDeg ?? 0),
            THREE.MathUtils.degToRad(-c.headingDeg),
            THREE.MathUtils.degToRad(-(c.rollDeg ?? 0)),
            'YXZ',
          );
          _quat.setFromEuler(_euler);
        }
        entry.rig.root.quaternion.slerp(_quat, Math.min(1, rawDt * 9));
        entry.rig.setGearDeploy(c.gearDown ? 1 : 0);
        entry.rig.setStrobePhase(nowMs / 1000);
        entry.rig.setControlSurfaces(
          {
            pitchInput: THREE.MathUtils.clamp((c.pitchDeg ?? 0) / 28, -0.65, 0.65),
            rollInput: THREE.MathUtils.clamp((c.rollDeg ?? 0) / 45, -0.8, 0.8),
            yawInput: 0,
            flaps: Math.max(0, Math.min(1, (c.flaps ?? 0) / 3)),
            spoilers: false,
            gearDeploy: c.gearDown ? 1 : 0,
          },
          rawDt,
        );
        entry.rig.setEngineVisuals(rawDt, c.speedKt > 40 ? 75 : 22, c.throttle ?? 0.5);
        entry.rig.setSonicBoom(c.mach ?? c.speedKt / 620, rawDt);

        // Online Mid-Air Collision Detection -> Authoritative Server Dual-Aircraft Destruction & Sync
        if (phase === 'playing' && !st.crashed && c.id !== boardedHostId) {
          const prevHitMs = lastMidAirHitMs.get(c.id) ?? 0;
          if (nowMs - prevHitMs > 3000) {
            const otherSpec = getAircraftById(c.aircraftId as AircraftId);
            const col = evaluateMidAirCollision({
              ownX: st.x,
              ownY: st.y,
              ownZ: st.z,
              ownWingspanM: aircraft.wingspanM,
              ownDurability: aircraft.structuralDurability,
              ownHullIntegrityPct: st.hullIntegrityPct,
              ownSpeedKt: st.tasKt,
              ownHeadingDeg: st.headingDeg,
              otherX: local.x,
              otherY: yM,
              otherZ: local.z,
              otherWingspanM: otherSpec.wingspanM,
              otherSpeedKt: c.speedKt,
              otherHeadingDeg: c.headingDeg,
              otherCallsign: c.callsign,
              otherAircraftId: c.aircraftId,
            });
            if (col.collided) {
              lastMidAirHitMs.set(c.id, nowMs);
              // Immediately notify WebSocket server so BOTH aircraft shatter/damage and ALL clients see it!
              propsRef.current.onReportOnlineCollision?.(c.id, col.fatal);
              st.hullIntegrityPct = Math.max(0, st.hullIntegrityPct - col.hullDamagePct);
              impactBannerRef.current = col.summary;
              impactBannerUntilMsRef.current = nowMs + 5200;
              if (col.fatal || st.hullIntegrityPct <= 0) {
                triggerCrashVisual(col.summary);
              } else {
                controlsRef.current.damageRollBiasDegSec = THREE.MathUtils.clamp(
                  (controlsRef.current.damageRollBiasDegSec ?? 0) + col.rollBiasDegPerSec,
                  -18,
                  18,
                );
                controlsRef.current.damagePitchBiasDegSec = THREE.MathUtils.clamp(
                  (controlsRef.current.damagePitchBiasDegSec ?? 0) + col.pitchBiasDegPerSec,
                  -6,
                  6,
                );
                controlsRef.current.damageDragPenalty = Math.min(
                  0.45,
                  (controlsRef.current.damageDragPenalty ?? 0) + col.dragPenalty,
                );
                cameraTrauma = Math.max(cameraTrauma, 0.72);
                audio.playWingClipImpact();
                destructCtrl.spawnScorchImpact(_vec3A.set(st.x, st.y + aircraft.gearHeightM, st.z));
              }
            }
          }
        }
      }
      for (const [id, entry] of trafficRigs.entries()) {
        if (!activeTrafficIds.has(id)) {
          trafficGroup.remove(entry.rig.root);
          entry.rig.dispose();
          trafficRigs.delete(id);
        }
      }

      // Render 3D Pulsing SAR Rescue Beacons + Floating Wreckage for OTHER online players' Water Ditching Pings!
      const activeSarIds = new Set<string>();
      const remotePings = propsRef.current.distressPings ?? [];
      const selfPilotId = propsRef.current.selfId ?? null;
      const sarPulse = 0.5 + 0.5 * Math.sin(nowMs * 0.005);
      const sarRingCycle = ((nowMs * 0.00055) % 1);
      for (const ping of remotePings) {
        if (selfPilotId && ping.pilotId === selfPilotId) continue;
        const distNm = haversineNm(viewLat, viewLon, ping.lat, ping.lon);
        if (distNm > 40) continue;
        activeSarIds.add(ping.pilotId);
        let bEntry = sarBeaconMeshes.get(ping.pilotId);
        if (!bEntry) {
          const g = new THREE.Group();
          const flt = new THREE.Mesh(sharedSarFloatGeo, sharedSarFloatMat);
          flt.position.y = 0.7;
          g.add(flt);
          const wreck = new THREE.Mesh(sharedSarWreckGeo, sharedSarWreckMat);
          wreck.position.set(10, 0.2, 4);
          wreck.rotation.z = 0.28;
          g.add(wreck);
          const beam = new THREE.Mesh(sharedSarBeamGeo, sharedSarBeamMat);
          beam.position.y = 130;
          g.add(beam);
          const ring = new THREE.Mesh(sharedSarRingGeo, sharedSarRingMat);
          ring.position.y = 0.5;
          g.add(ring);
          sarBeaconsGroup.add(g);
          bEntry = { group: g, beam, ring };
          sarBeaconMeshes.set(ping.pilotId, bEntry);
        }
        const loc = latLonToLocalMeters(st.originLat, st.originLon, ping.lat, ping.lon);
        bEntry.group.position.set(loc.x, 0, loc.z);
        bEntry.beam.scale.set(0.85 + sarPulse * 0.35, 1, 0.85 + sarPulse * 0.35);
        bEntry.ring.scale.setScalar(1 + sarRingCycle * 6.5);
      }
      for (const [pid, bEntry] of sarBeaconMeshes.entries()) {
        if (!activeSarIds.has(pid)) {
          sarBeaconsGroup.remove(bEntry.group);
          sarBeaconMeshes.delete(pid);
        }
      }

      // Step crash wreckage (with terrain-aware falling/scattering!), collapsing structures & explosion particles
      crashCtrl.update(rawDt, sampleTerrainAt);
      destructCtrl.update(rawDt, worldRig.getDestructibles());
      if (impactBannerRef.current && nowMs > impactBannerUntilMsRef.current) {
        impactBannerRef.current = null;
      }

      // Update Web Audio engine (distinct per-aircraft timbre, dB loudness, rollout wheel rumble & reversers)
      const reverserActive =
        st.reverseThrustActive ||
        (st.onGround &&
          st.hasReverseThrust &&
          (controlsRef.current.reverseThrust || ilsRef.current.autolandPhase === 'ROLLOUT'));
      const audioAircraft = boardedContact ? getAircraftById(boardedContact.aircraftId as AircraftId) : aircraft;
      const audioN1 = boardedContact ? (boardedContact.speedKt > 25 ? 72 : 24) : st.engineN1Pct;
      const audioIas = boardedContact ? boardedContact.speedKt : st.iasKt;
      audio.updateLoop(
        audioN1,
        audioIas,
        phase !== 'playing',
        st.crashed && !boardedContact,
        audioAircraft,
        boardedContact ? boardedContact.altFt - airport.elevationFt < 40 : st.onGround,
        boardedContact ? boardedContact.speedKt : st.groundSpeedKt,
        reverserActive,
        cameraMode,
        boardedContact ? true : st.electricalPowerOn,
        boardedContact ? true : (controlsRef.current.packsOn ?? true),
      );

      // Camera Framing (supports Ownship + Boarded Live Online Player Aircraft!)
      const activeTargetObj = boardedContact
        ? trafficRigs.get(boardedContact.id)?.rig.root ?? aircraftAnchor
        : aircraftAnchor;
      const activeTargetSpec = boardedContact
        ? getAircraftById(boardedContact.aircraftId as AircraftId)
        : aircraft;
      const showWindowFrame = phase === 'playing' && !st.crashed && cameraMode === 'window';
      cabinWindowGroup.visible = showWindowFrame;

      if (phase === 'title') {
        camera.up.set(0, 1, 0);
        // Live World Showcase Orbit framing the grounded aircraft on the 2026 runway (right two-thirds focus)
        titleAngle += rawDt * 0.14;
        const radius = Math.max(46, aircraft.wingspanM * 1.18);
        const hdgRad = THREE.MathUtils.degToRad(st.headingDeg);
        const ang = hdgRad + Math.PI * 0.72 + Math.sin(titleAngle) * 0.42;
        camera.position.set(
          st.x + Math.sin(ang) * radius,
          st.y + aircraft.gearHeightM + 8.5,
          st.z - Math.cos(ang) * radius,
        );
        _vec3A.set(st.x, st.y + aircraft.gearHeightM + 1.5, st.z);
        camera.lookAt(_vec3A);
      } else if ((st.crashed || st.waterDitched) && !boardedContact) {
        camera.up.set(0, 1, 0);
        // Dramatic orbiting wreck camera (frames water ditch wreckage + sunken hull + SAR beacon OR collapsing tower!)
        orbitYaw += rawDt * 0.24;
        cameraTrauma = Math.max(0, cameraTrauma - rawDt * 0.65);
        const shake = cameraTrauma * cameraTrauma * 2.2;
        const fx = crashCameraFocus?.x ?? st.x;
        const fy = crashCameraFocus?.y ?? (st.waterDitched ? -2 : Math.max(2, st.y + 3));
        const fz = crashCameraFocus?.z ?? st.z;
        const orbitR = crashCameraFocus?.dist ?? (st.waterDitched ? 54 : 68);
        const camH = st.waterDitched ? 22 : Math.max(18, fy + (crashCameraFocus ? 58 : 24));
        camera.position.set(
          fx + Math.sin(orbitYaw) * orbitR + (Math.random() - 0.5) * shake,
          camH + (Math.random() - 0.5) * shake,
          fz + Math.cos(orbitYaw) * orbitR + (Math.random() - 0.5) * shake,
        );
        camera.lookAt(fx, fy, fz);
      } else if (cameraMode === 'engineer' && !boardedContact && activeCockpitRig?.hasFlightEngineer) {
        // 3D Flight Engineer Station Camera (body-frame up so 360° loops/rolls feel authentic!)
        const lk = cockpitLookRef.current;
        const lookAlpha = 1 - Math.exp(-12 * rawDt);
        lk.yaw += (lk.targetYaw - lk.yaw) * lookAlpha;
        lk.pitch += (lk.targetPitch - lk.pitch) * lookAlpha;

        const [cx, cy, cz] = aircraft.cockpitOffset;
        const [ex, ey, ez] = activeCockpitRig.engineerEyeOffset;
        const [lx, ly, lz] = activeCockpitRig.engineerLookTarget;
        _vec3A.set(cx + ex, aircraft.gearHeightM + cy + ey, cz + ez);
        _vec3A.applyQuaternion(aircraftAnchor.quaternion).add(aircraftAnchor.position);
        camera.position.copy(_vec3A);

        camera.up.set(0, 1, 0).applyQuaternion(aircraftAnchor.quaternion);
        _vec3B.set(cx + lx, aircraft.gearHeightM + cy + ly, cz + lz);
        _vec3B.applyQuaternion(aircraftAnchor.quaternion).add(aircraftAnchor.position);
        camera.lookAt(_vec3B);
        if (Math.abs(lk.yaw) > 0.001 || Math.abs(lk.pitch) > 0.001) {
          _quat.setFromEuler(_euler.set(lk.pitch, lk.yaw, 0, 'YXZ'));
          camera.quaternion.multiply(_quat);
        }
      } else if (cameraMode === 'window') {
        // Authentic Passenger Cabin Window View (rotates with body-frame during 360° rolls/loops!)
        const lk = cockpitLookRef.current;
        const lookAlpha = 1 - Math.exp(-12 * rawDt);
        lk.yaw += (lk.targetYaw - lk.yaw) * lookAlpha;
        lk.pitch += (lk.targetPitch - lk.pitch) * lookAlpha;

        const r = activeTargetSpec.fuselageRadiusM;
        const winX = r * 1.06;
        const winY = activeTargetSpec.gearHeightM + r * 0.22;
        const winZ = -activeTargetSpec.lengthM * 0.04;
        _vec3A.set(winX, winY, winZ);
        _vec3A.applyQuaternion(activeTargetObj.quaternion).add(activeTargetObj.position);
        camera.position.copy(_vec3A);

        camera.up.set(0, 1, 0).applyQuaternion(activeTargetObj.quaternion);
        _vec3B.set(
          winX + Math.max(14, activeTargetSpec.wingspanM * 0.55),
          winY - 1.2,
          winZ + activeTargetSpec.lengthM * 0.14,
        );
        _vec3B.applyQuaternion(activeTargetObj.quaternion).add(activeTargetObj.position);
        camera.lookAt(_vec3B);
        if (Math.abs(lk.yaw) > 0.001 || Math.abs(lk.pitch) > 0.001) {
          _quat.setFromEuler(_euler.set(lk.pitch * 0.45, lk.yaw * 0.45, 0, 'YXZ'));
          camera.quaternion.multiply(_quat);
        }
      } else if (cameraMode === 'satellite') {
        camera.up.set(0, 1, 0);
        // High-Altitude SharpMap Orbital Satellite View (top-down over 3D terrain, airports & unique landmarks)
        const tx = activeTargetObj.position.x;
        const ty = activeTargetObj.position.y;
        const tz = activeTargetObj.position.z;
        camera.position.set(tx, ty + satAltitudeM, tz + satAltitudeM * 0.08);
        camera.lookAt(tx, ty, tz);
      } else if (cameraMode === 'cockpit') {
        camera.up.set(0, 1, 0);
        const lk = cockpitLookRef.current;
        const lookAlpha = 1 - Math.exp(-12 * rawDt);
        lk.yaw += (lk.targetYaw - lk.yaw) * lookAlpha;
        lk.pitch += (lk.targetPitch - lk.pitch) * lookAlpha;

        if (boardedContact) {
          // Jumpseat observer view inside boarded live player's nose with look-around
          const [cx, cy, cz] = activeTargetSpec.cockpitOffset;
          _vec3A.set(cx, activeTargetSpec.gearHeightM + cy + 0.45, cz - 0.5);
          _vec3A.applyQuaternion(activeTargetObj.quaternion).add(activeTargetObj.position);
          camera.position.copy(_vec3A);
          _quat.setFromEuler(_euler.set(-0.06 + lk.pitch, lk.yaw, 0, 'YXZ'));
          camera.quaternion.copy(activeTargetObj.quaternion).multiply(_quat);
        } else {
          // Calibrated Captain Eye + Full 360° Free Look-Around (quaternion-coupled: zero gimbal flip in loops!)
          const [cx, cy, cz] = aircraft.cockpitOffset;
          const [ex, ey, ez] = activeCockpitRig?.cameraEyeOffset ?? [-0.36, 0.22, -0.1];
          const pitchOff = activeCockpitRig?.cameraPitchOffsetRad ?? -0.085;
          cameraTrauma = Math.max(0, cameraTrauma - rawDt * 1.4);
          const shake = cameraTrauma * cameraTrauma * 0.08;
          _vec3A.set(
            cx + ex + (shake > 0 ? (Math.random() - 0.5) * shake : 0),
            aircraft.gearHeightM + cy + ey + (shake > 0 ? (Math.random() - 0.5) * shake : 0),
            cz + ez,
          );
          _vec3A.applyQuaternion(aircraftAnchor.quaternion).add(aircraftAnchor.position);
          camera.position.copy(_vec3A);

          _quat.setFromEuler(_euler.set(pitchOff + lk.pitch, lk.yaw, 0, 'YXZ'));
          camera.quaternion.copy(aircraftAnchor.quaternion).multiply(_quat);
        }
      } else if (cameraMode === 'wing') {
        _vec3A.set(
          activeTargetSpec.wingspanM * 0.38,
          activeTargetSpec.gearHeightM + 3.2,
          activeTargetSpec.lengthM * 0.25,
        );
        _vec3A.applyQuaternion(activeTargetObj.quaternion).add(activeTargetObj.position);
        camera.position.lerp(_vec3A, 1 - Math.exp(-9 * rawDt));
        camera.up.set(0, 1, 0).applyQuaternion(activeTargetObj.quaternion);
        _vec3B.set(0, activeTargetSpec.gearHeightM, -activeTargetSpec.lengthM * 0.25);
        _vec3B.applyQuaternion(activeTargetObj.quaternion).add(activeTargetObj.position);
        camera.lookAt(_vec3B);
      } else if (cameraMode === 'tower') {
        camera.up.set(0, 1, 0);
        const rwy = propsRef.current.runway;
        const hdgRad = THREE.MathUtils.degToRad(rwy.headingDeg);
        const tx = rwy.offsetX + Math.cos(hdgRad) * (rwy.widthM * 3.2);
        const tz = rwy.offsetZ + Math.sin(hdgRad) * (rwy.widthM * 3.2);
        camera.position.set(tx, 58, tz);
        camera.lookAt(
          activeTargetObj.position.x,
          activeTargetObj.position.y + activeTargetSpec.gearHeightM,
          activeTargetObj.position.z,
        );
      } else {
        camera.up.set(0, 1, 0);
        // Gimbal-Free 3D Chase Camera: smoothly tracks tail vector across full 360° loops & inverted rolls!
        _vec3A.set(0, 0, 1).applyQuaternion(activeTargetObj.quaternion);
        const horizLen = Math.hypot(_vec3A.x, _vec3A.z);
        if (horizLen > 0.22) {
          const targetHx = _vec3A.x / horizLen;
          const targetHz = _vec3A.z / horizLen;
          const chaseAlpha = 1 - Math.exp(-4.5 * rawDt);
          chaseHorizX += (targetHx - chaseHorizX) * chaseAlpha;
          chaseHorizZ += (targetHz - chaseHorizZ) * chaseAlpha;
          const norm = Math.hypot(chaseHorizX, chaseHorizZ);
          if (norm > 0.001) {
            chaseHorizX /= norm;
            chaseHorizZ /= norm;
          }
        }
        const yawCos = Math.cos(orbitYaw * 0.55);
        const yawSin = Math.sin(orbitYaw * 0.55);
        const dirX = chaseHorizX * yawCos + chaseHorizZ * yawSin;
        const dirZ = -chaseHorizX * yawSin + chaseHorizZ * yawCos;
        const dist = Math.max(orbitDist, activeTargetSpec.wingspanM * 1.15);
        const tx = activeTargetObj.position.x;
        const ty = activeTargetObj.position.y;
        const tz = activeTargetObj.position.z;
        _vec3C.set(
          tx + dirX * dist * Math.cos(orbitPitch),
          Math.max(2.5, ty + activeTargetSpec.gearHeightM + dist * Math.sin(orbitPitch) + 4),
          tz + dirZ * dist * Math.cos(orbitPitch),
        );
        camera.position.lerp(_vec3C, 1 - Math.exp(-8 * rawDt));
        camera.lookAt(tx, ty + activeTargetSpec.gearHeightM + 1.5, tz);
      }

      renderer.render(scene, camera);

      // Smooth 30 Hz HUD updates (prevents stroboscopic reverse-aliasing on rolling digital counters) & 5 Hz multiplayer sync
      if (nowMs - lastHudEmitMs > 33) {
        lastHudEmitMs = nowMs;
        onTelemetry({
          state: { ...st },
          controls: { ...controlsRef.current },
          tcas: tcasRef.current,
          gpws: gpwsRef.current,
          ils: ilsRef.current,
          lnav: lnavRef.current,
          solar: solarRef.current,
          trail: trailRef.current,
          mouseDeflection: { ...mouseDeflectionRef.current },
          hoveredControlLabel: hoveredLabelRef.current,
          customGlbActive: activeAircraftRig?.customGlbLoaded ?? false,
          impactBanner: impactBannerRef.current,
          structureStatuses: buildStructureStatusList(worldRig.getDestructibles(), lastStruckIdRef.current),
          conflict: conflictRef.current,
          cockpitLookOffset: {
            yawDeg: Math.round((cockpitLookRef.current.yaw * 180) / Math.PI),
            pitchDeg: Math.round((cockpitLookRef.current.pitch * 180) / Math.PI),
          },
        });
      }

      if (phase === 'playing' && nowMs - lastMpEmitMs > 200) {
        lastMpEmitMs = nowMs;
        onSendMultiplayerState(st, controlsRef.current);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      samGeo.dispose();
      samMat.dispose();
      flakGeo.dispose();
      flakMat.dispose();
      sharedSarFloatGeo.dispose();
      sharedSarBeamGeo.dispose();
      sharedSarRingGeo.dispose();
      sharedSarWreckGeo.dispose();
      sharedSarFloatMat.dispose();
      sharedSarBeamMat.dispose();
      sharedSarRingMat.dispose();
      sharedSarWreckMat.dispose();
      sarBeaconMeshes.clear();
      activeAircraftRig?.dispose();
      activeCockpitRig?.dispose();
      groundLightRig.dispose();
      worldRig.dispose();
      crashCtrl.dispose();
      destructCtrl.dispose();
      for (const entry of trafficRigs.values()) entry.rig.dispose();
      trafficRigs.clear();
      audio.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="flight-canvas"
      className="fixed inset-0 w-full h-full z-0"
      aria-label="3D Flight Simulator Viewport"
    />
  );
});
