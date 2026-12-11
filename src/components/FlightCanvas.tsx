import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AircraftId, AircraftSpec, getAircraftById } from '../data/aircraft';
import { AirportSpec, RunwaySpec } from '../data/airports';
import { FlightAudioEngine } from '../sim/audio';
import {
  AircraftRig,
  buildProceduralAircraft,
  fetchGlbManifest,
  loadCustomGlbIntoRig,
} from '../sim/aircraftModel';
import { buildInteractiveCockpit, CockpitControlId, InteractiveCockpitRig } from '../sim/cockpit3d';
import { createCrashEffectController } from '../sim/crashPhysics';
import {
  checkMidAirCollision,
  createInitialFlightState,
  FlightControlsInput,
  FlightState,
  stepFlightPhysics,
  WeatherState,
} from '../sim/flightPhysics';
import { evaluateGpws, GpwsAlert } from '../sim/gpws';
import { FlightPlan, haversineNm, initialBearingDeg, latLonToLocalMeters } from '../sim/navigation';
import { buildSatelliteWorld } from '../sim/satelliteWorld';
import { evaluateTcas, TcasAssessment, TrafficContact } from '../sim/tcas';

export type CameraMode = 'cockpit' | 'chase' | 'wing' | 'tower';
export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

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
  trail: FlightTrailPoint[];
  mouseDeflection: { x: number; y: number };
  hoveredControlLabel: string | null;
  customGlbActive: boolean;
}

export interface FlightCanvasHandle {
  respawn: (airport: AirportSpec, runway: RunwaySpec, aircraft: AircraftSpec) => void;
  setControlPatch: (patch: Partial<FlightControlsInput>) => void;
  setTouchInput: (input: TouchControlInput) => void;
  clearTrail: () => void;
  setMuted: (muted: boolean) => void;
  loadLocalGlb: (
    url: string,
    calibration: { scale: number; rotationYDeg: number; gearOffsetY: number },
  ) => Promise<boolean>;
  triggerTestCrash: (reason?: string) => void;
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
  trafficContacts: TrafficContact[];
  onTelemetry: (snap: HudTelemetrySnapshot) => void;
  onCrashed: (finalState: FlightState) => void;
  onCameraModeCycle: () => void;
  onToggleMouseControl: () => void;
  onPauseToggle: () => void;
  onMuteToggle: () => void;
  onHudCollapseToggle: () => void;
  onSendMultiplayerState: (state: FlightState, controls: FlightControlsInput) => void;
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
    apTargetHeadingDeg: props.runway.headingDeg,
    apTargetAltFt: 8000,
    apTargetSpeedKt: 250,
    apLnavBearingDeg: null,
  });

  const tcasRef = useRef<TcasAssessment>({
    highestLevel: 'CLEAR',
    advisoryText: 'TCAS CLEAR',
    targets: [],
    closestTarget: null,
  });

  const gpwsRef = useRef<GpwsAlert>({
    code: 'NONE',
    text: '',
    speech: '',
    severity: 'NONE',
  });
  const gpwsHoldUntilMsRef = useRef<number>(0);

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
  const audioRef = useRef<FlightAudioEngine | null>(null);
  const rebuildHooksRef = useRef<{
    rebuildAircraft?: (spec: AircraftSpec) => void;
    rebuildAirport?: (ap: AirportSpec) => void;
    resetCrash?: () => void;
    loadLocalGlb?: (
      url: string,
      cal: { scale: number; rotationYDeg: number; gearOffsetY: number },
    ) => Promise<boolean>;
    triggerCrashVisual?: (reason: string) => void;
    isGlbLoaded?: () => boolean;
  }>({});

  useImperativeHandle(ref, () => ({
    respawn(airport, runway, aircraft) {
      simStateRef.current = createInitialFlightState(airport, runway, aircraft);
      controlsRef.current = {
        ...controlsRef.current,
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
        apTargetHeadingDeg: runway.headingDeg,
        apTargetAltFt: Math.max(6000, airport.elevationFt + 5000),
      };
      gpwsRef.current = { code: 'NONE', text: '', speech: '', severity: 'NONE' };
      gpwsHoldUntilMsRef.current = 0;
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
        trail: [...trailRef.current],
        mouseDeflection: { ...mouseDeflectionRef.current },
        hoveredControlLabel: hoveredLabelRef.current,
        customGlbActive: rebuildHooksRef.current.isGlbLoaded?.() ?? false,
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
    async loadLocalGlb(url, calibration) {
      if (!rebuildHooksRef.current.loadLocalGlb) return false;
      return rebuildHooksRef.current.loadLocalGlb(url, calibration);
    },
    triggerTestCrash(reason = 'Structural impact overload') {
      rebuildHooksRef.current.triggerCrashVisual?.(reason);
    },
    getSnapshot() {
      return {
        state: { ...simStateRef.current },
        controls: { ...controlsRef.current },
        tcas: tcasRef.current,
        gpws: gpwsRef.current,
        trail: [...trailRef.current],
        mouseDeflection: { ...mouseDeflectionRef.current },
        hoveredControlLabel: hoveredLabelRef.current,
        customGlbActive: rebuildHooksRef.current.isGlbLoaded?.() ?? false,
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

    // 1. Satellite World + 2026 Airport Scenery
    const worldRig = buildSatelliteWorld(propsRef.current.airport, maxAnisotropy, isSoftwareGl);
    scene.add(worldRig.root);

    // 2. Ownship Aircraft + Interactive 3D Cockpit
    const aircraftAnchor = new THREE.Group();
    scene.add(aircraftAnchor);

    let activeAircraftRig: AircraftRig | null = null;
    let activeCockpitRig: InteractiveCockpitRig | null = null;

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

    // 3. Crash Shatter Debris Controller
    const crashCtrl = createCrashEffectController();
    scene.add(crashCtrl.root);

    // 4. Live Multiplayer & AI Traffic 3D Aircraft Pool
    const trafficGroup = new THREE.Group();
    scene.add(trafficGroup);
    const trafficRigs = new Map<string, { rig: AircraftRig; aircraftId: string }>();

    // Audio engine
    const audio = new FlightAudioEngine();
    audioRef.current = audio;

    // Camera trauma & orbit offset state
    let cameraTrauma = 0;
    let orbitYaw = 0.65;
    let orbitPitch = 0.24;
    let orbitDist = 72;

    const triggerCrashVisual = (reason: string) => {
      if (simStateRef.current.crashed) return;
      simStateRef.current.crashed = true;
      simStateRef.current.crashReason = reason;
      if (activeAircraftRig) activeAircraftRig.root.visible = false;
      if (activeCockpitRig) activeCockpitRig.root.visible = false;
      _vec3A.set(simStateRef.current.x, simStateRef.current.y, simStateRef.current.z);
      crashCtrl.trigger(_vec3A, simStateRef.current.headingDeg, simStateRef.current.speedMs, propsRef.current.aircraft);
      cameraTrauma = 1.0;
      audio.playCrashExplosion();
      propsRef.current.onCrashed({ ...simStateRef.current });
    };

    rebuildHooksRef.current = {
      rebuildAircraft: (spec) => {
        mountAircraftAndCockpit(spec);
        if (activeAircraftRig) activeAircraftRig.root.visible = true;
      },
      rebuildAirport: (ap) => {
        worldRig.rebuildAirport(ap);
      },
      resetCrash: () => {
        crashCtrl.reset();
        cameraTrauma = 0;
        if (activeAircraftRig) activeAircraftRig.root.visible = true;
      },
      loadLocalGlb: async (url, cal) => {
        if (!activeAircraftRig) return false;
        const ok = await loadCustomGlbIntoRig(activeAircraftRig, propsRef.current.aircraft, url, cal);
        return ok;
      },
      triggerCrashVisual,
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
          case 'KeyG':
            controlsRef.current.gearDown = !controlsRef.current.gearDown;
            audio.playSwitchClick();
            return;
          case 'KeyF':
            controlsRef.current.flaps = Math.min(3, controlsRef.current.flaps + 1) as 0 | 1 | 2 | 3;
            audio.playSwitchClick();
            return;
          case 'KeyV':
            controlsRef.current.flaps = Math.max(0, controlsRef.current.flaps - 1) as 0 | 1 | 2 | 3;
            audio.playSwitchClick();
            return;
          case 'KeyB':
            controlsRef.current.speedbrake = !controlsRef.current.speedbrake;
            audio.playSwitchClick();
            return;
          case 'KeyZ':
            controlsRef.current.autopilot = !controlsRef.current.autopilot;
            if (controlsRef.current.autopilot) {
              controlsRef.current.apTargetHeadingDeg = Math.round(simStateRef.current.headingDeg);
              controlsRef.current.apTargetAltFt = Math.max(3000, Math.round(simStateRef.current.altFt / 500) * 500);
              controlsRef.current.apTargetSpeedKt = Math.max(220, Math.round(simStateRef.current.iasKt));
            }
            audio.playSwitchClick();
            return;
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

    // 3D Interactive Cockpit Raycaster & External Orbit Pointer Controls
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let dragMode: null | 'orbit' | 'stick' | 'throttle' = null;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let stickDragPitch = 0;
    let stickDragRoll = 0;
    let lastHoverRayMs = 0;

    const updateNdc = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.phase !== 'playing') return;
      audio.unlock();
      updateNdc(e);
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      if (propsRef.current.cameraMode === 'cockpit' && activeCockpitRig) {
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
            controlsRef.current.flaps = ((controlsRef.current.flaps + 1) % 4) as 0 | 1 | 2 | 3;
            audio.playSwitchClick();
            return;
          }
          if (ctrlId === 'spoiler') {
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
        }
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

      // Throttled 3D cockpit hover detection
      if (propsRef.current.cameraMode === 'cockpit' && activeCockpitRig) {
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
          renderer.domElement.style.cursor = propsRef.current.mouseControlEnabled ? 'crosshair' : 'default';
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
        aircraft,
        cameraMode,
        weather,
        flightPlan,
        lnavEnabled,
        trafficContacts,
        onTelemetry,
        onSendMultiplayerState,
        onWaypointAdvance,
      } = propsRef.current;

      // Apply weather sky & visibility fog
      const targetSky =
        weather.condition === 'STORM'
          ? skyColorStorm
          : weather.condition === 'OVERCAST' || weather.condition === 'RAIN'
            ? skyColorOvercast
            : skyColorClear;
      (scene.background as THREE.Color).lerp(targetSky, 0.05);
      const fog = scene.fog as THREE.FogExp2;
      fog.color.copy(scene.background as THREE.Color);
      const targetFogDensity =
        weather.visibilityM < 3000 ? 0.00028 : weather.visibilityM < 6000 ? 0.00014 : 0.000048;
      fog.density = THREE.MathUtils.lerp(fog.density, targetFogDensity, 0.05);

      // Update physics only while playing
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
          // Pulling mouse down (+y) pitches nose up (+pitchInput); moving right (+x) rolls right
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

        // LNAV Flight Plan Bearing & Auto-Waypoint Progression
        if (flightPlan && flightPlan.waypoints[flightPlan.activeWaypointIndex]) {
          const wp = flightPlan.waypoints[flightPlan.activeWaypointIndex];
          const distNm = haversineNm(simStateRef.current.lat, simStateRef.current.lon, wp.lat, wp.lon);
          if (distNm < 2.2 && flightPlan.activeWaypointIndex < flightPlan.waypoints.length - 1) {
            onWaypointAdvance(flightPlan.activeWaypointIndex + 1);
          }
          ctrl.apLnavBearingDeg = lnavEnabled
            ? initialBearingDeg(simStateRef.current.lat, simStateRef.current.lon, wp.lat, wp.lon)
            : null;
        } else {
          ctrl.apLnavBearingDeg = null;
        }

        const prevCrashed = simStateRef.current.crashed;
        simStateRef.current = stepFlightPhysics(simStateRef.current, ctrl, aircraft, weather, rawDt);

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

        if (!prevCrashed && simStateRef.current.crashed) {
          // Ground / hard landing crash detected by physics
          if (activeAircraftRig) activeAircraftRig.root.visible = false;
          if (activeCockpitRig) activeCockpitRig.root.visible = false;
          _vec3A.set(simStateRef.current.x, simStateRef.current.y, simStateRef.current.z);
          crashCtrl.trigger(_vec3A, simStateRef.current.headingDeg, simStateRef.current.speedMs, aircraft);
          cameraTrauma = 1.0;
          audio.playCrashExplosion();
          propsRef.current.onCrashed({ ...simStateRef.current });
        }

        // Evaluate GPWS / EGPWS Safety Modes & Radio Altimeter Callouts
        const liveGpws = evaluateGpws({
          aglFt: simStateRef.current.aglFt,
          prevAglFt: simStateRef.current.prevAglFt,
          vsFpm: simStateRef.current.vsFpm,
          iasKt: simStateRef.current.iasKt,
          pitchDeg: simStateRef.current.pitchDeg,
          rollDeg: simStateRef.current.rollDeg,
          gearDown: ctrl.gearDown,
          flaps: ctrl.flaps,
          throttle: ctrl.throttle,
          onGround: simStateRef.current.onGround,
          crashed: simStateRef.current.crashed,
          isAirbus: aircraft.manufacturer === 'Airbus',
        });

        if (liveGpws.severity !== 'NONE') {
          gpwsRef.current = liveGpws;
          gpwsHoldUntilMsRef.current = nowMs + (liveGpws.severity === 'CALLOUT' ? 1850 : 600);
          audio.playGpwsAlert(liveGpws.code, liveGpws.speech, liveGpws.severity);
        } else if (nowMs > gpwsHoldUntilMsRef.current) {
          gpwsRef.current = liveGpws;
        }

        // Evaluate TCAS II & Mid-air Collision against live traffic
        const tcas = evaluateTcas(
          {
            lat: simStateRef.current.lat,
            lon: simStateRef.current.lon,
            altFt: simStateRef.current.altFt,
            headingDeg: simStateRef.current.headingDeg,
            speedKt: simStateRef.current.iasKt,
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
        }
      }

      const st = simStateRef.current;

      // Sync Ownship 3D Transform (exact Y=0 puts tires flush on runway!)
      aircraftAnchor.position.set(st.x, st.y, st.z);
      _euler.set(
        THREE.MathUtils.degToRad(st.pitchDeg),
        THREE.MathUtils.degToRad(-st.headingDeg),
        THREE.MathUtils.degToRad(-st.rollDeg),
        'YXZ',
      );
      aircraftAnchor.quaternion.setFromEuler(_euler);

      if (activeAircraftRig) {
        activeAircraftRig.setGearDeploy(st.gearDeploy);
        activeAircraftRig.setStrobePhase(nowMs / 1000);
        // Hide exterior mesh inside Cockpit View so hull never clips into the windshield
        activeAircraftRig.root.visible = !st.crashed && (phase === 'title' || cameraMode !== 'cockpit');
        // Keep contact shadow clearly above runway surface without Z-fighting
        const shadowOpacity = Math.max(0, 0.48 * (1 - st.aglFt / 180));
        activeAircraftRig.contactShadow.visible = shadowOpacity > 0.02;
        (activeAircraftRig.contactShadow.material as THREE.MeshBasicMaterial).opacity = shadowOpacity;
        activeAircraftRig.contactShadow.position.y = -st.y + 0.06;
      }

      if (activeCockpitRig) {
        activeCockpitRig.root.visible = !st.crashed && phase !== 'title' && cameraMode === 'cockpit';
        if (activeCockpitRig.root.visible) {
          activeCockpitRig.update(st, controlsRef.current, tcasRef.current, flightPlan, nowMs / 1000);
        }
      }

      // Sync Sun shadow target to aircraft so shadows stay razor sharp everywhere
      sunLight.position.set(st.x + 180, st.y + 280, st.z + 130);
      sunLight.target.position.set(st.x, st.y, st.z);

      // Update Satellite Tiles, Clouds, Rain
      worldRig.update(st.lat, st.lon, st.originLat, st.originLon, st.aglFt, weather, rawDt);

      // Update Live Multiplayer & AI Traffic 3D Meshes + Mid-Air Collision Check
      const activeTrafficIds = new Set<string>();
      for (const c of trafficContacts) {
        if (c.crashed) continue;
        const distNm = haversineNm(st.lat, st.lon, c.lat, c.lon);
        if (distNm > 18) continue;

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
        entry.rig.root.position.set(local.x, yM, local.z);
        _euler.set(
          THREE.MathUtils.degToRad(c.pitchDeg ?? 0),
          THREE.MathUtils.degToRad(-c.headingDeg),
          THREE.MathUtils.degToRad(-(c.rollDeg ?? 0)),
          'YXZ',
        );
        entry.rig.root.quaternion.setFromEuler(_euler);
        entry.rig.setStrobePhase(nowMs / 1000);

        // Mid-air collision -> Shatter Aircraft!
        if (phase === 'playing' && !st.crashed && !st.onGround) {
          if (checkMidAirCollision(st.x, st.y, st.z, local.x, yM, local.z, 55)) {
            triggerCrashVisual(`Mid-air collision with ${c.callsign} (${c.aircraftId.toUpperCase()})`);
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

      // Step crash wreckage & explosion particles
      crashCtrl.update(rawDt);

      // Update Web Audio engine
      audio.updateLoop(st.engineN1Pct, st.iasKt, phase !== 'playing', st.crashed);

      // Camera Framing
      if (phase === 'title') {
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
        // Offset lookAt slightly left so the aircraft sits cleanly in the right 60% clear of the dispatch panel
        _vec3A.set(st.x, st.y + aircraft.gearHeightM + 1.5, st.z);
        camera.lookAt(_vec3A);
      } else if (st.crashed) {
        // Dramatic orbiting crash site camera with decaying trauma shake
        orbitYaw += rawDt * 0.35;
        cameraTrauma = Math.max(0, cameraTrauma - rawDt * 0.65);
        const shake = cameraTrauma * cameraTrauma * 2.5;
        camera.position.set(
          st.x + Math.sin(orbitYaw) * 68 + (Math.random() - 0.5) * shake,
          Math.max(12, st.y + 24) + (Math.random() - 0.5) * shake,
          st.z + Math.cos(orbitYaw) * 68 + (Math.random() - 0.5) * shake,
        );
        camera.lookAt(st.x, Math.max(2, st.y + 3), st.z);
      } else if (cameraMode === 'cockpit') {
        // Captain's eye inside 3D interactive cockpit looking out windshield & across 3D stick/gauges
        const [cx, cy, cz] = aircraft.cockpitOffset;
        _vec3A.set(cx - 0.2, aircraft.gearHeightM + cy + 0.16, cz + 0.08);
        _vec3A.applyQuaternion(aircraftAnchor.quaternion).add(aircraftAnchor.position);
        camera.position.copy(_vec3A);

        // Look slightly down to frame both runway horizon AND the 3D stick/gauges/PFD
        _quat.setFromEuler(_euler.set(-0.14, 0, 0));
        camera.quaternion.copy(aircraftAnchor.quaternion).multiply(_quat);
      } else if (cameraMode === 'wing') {
        _vec3A.set(aircraft.wingspanM * 0.38, aircraft.gearHeightM + 3.2, aircraft.lengthM * 0.25);
        _vec3A.applyQuaternion(aircraftAnchor.quaternion).add(aircraftAnchor.position);
        camera.position.lerp(_vec3A, 1 - Math.exp(-9 * rawDt));
        _vec3B.set(0, aircraft.gearHeightM, -aircraft.lengthM * 0.25);
        _vec3B.applyQuaternion(aircraftAnchor.quaternion).add(aircraftAnchor.position);
        camera.lookAt(_vec3B);
      } else if (cameraMode === 'tower') {
        const rwy = propsRef.current.runway;
        const hdgRad = THREE.MathUtils.degToRad(rwy.headingDeg);
        const tx = rwy.offsetX + Math.cos(hdgRad) * (rwy.widthM * 3.2);
        const tz = rwy.offsetZ + Math.sin(hdgRad) * (rwy.widthM * 3.2);
        camera.position.set(tx, 58, tz);
        camera.lookAt(st.x, st.y + aircraft.gearHeightM, st.z);
      } else {
        // Chase External Camera with smooth exponential damping & orbit offset
        const hdgRad = THREE.MathUtils.degToRad(st.headingDeg);
        const totalAngle = hdgRad + Math.PI + orbitYaw * 0.55;
        const dist = Math.max(orbitDist, aircraft.wingspanM * 1.15);
        _vec3C.set(
          st.x + Math.sin(totalAngle) * dist * Math.cos(orbitPitch),
          Math.max(2.5, st.y + aircraft.gearHeightM + dist * Math.sin(orbitPitch) + 4),
          st.z - Math.cos(totalAngle) * dist * Math.cos(orbitPitch),
        );
        camera.position.lerp(_vec3C, 1 - Math.exp(-8 * rawDt));
        camera.lookAt(st.x, st.y + aircraft.gearHeightM + 1.5, st.z);
      }

      renderer.render(scene, camera);

      // Throttled HUD updates (~8 Hz) & Multiplayer telemetry (~5 Hz)
      if (nowMs - lastHudEmitMs > 120) {
        lastHudEmitMs = nowMs;
        onTelemetry({
          state: { ...st },
          controls: { ...controlsRef.current },
          tcas: tcasRef.current,
          gpws: gpwsRef.current,
          trail: trailRef.current,
          mouseDeflection: { ...mouseDeflectionRef.current },
          hoveredControlLabel: hoveredLabelRef.current,
          customGlbActive: activeAircraftRig?.customGlbLoaded ?? false,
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
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      activeAircraftRig?.dispose();
      activeCockpitRig?.dispose();
      worldRig.dispose();
      crashCtrl.dispose();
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
