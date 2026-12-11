import * as THREE from 'three';
import { AircraftSpec } from '../data/aircraft';
import { FlightControlsInput, FlightState } from './flightPhysics';
import { IlsGuidance } from './ilsAndMarkers';
import { FlightPlan, headingDeltaDeg, initialBearingDeg } from './navigation';
import { TcasAssessment } from './tcas';

export type CockpitControlId =
  | 'stick'
  | 'throttle'
  | 'gear'
  | 'flaps'
  | 'spoiler'
  | 'autopilot'
  | 'brake';

export interface InteractiveCockpitRig {
  root: THREE.Group;
  interactables: THREE.Object3D[];
  update: (
    state: FlightState,
    input: FlightControlsInput,
    tcas: TcasAssessment,
    ils: IlsGuidance | null,
    flightPlan: FlightPlan | null,
    lightsOn: boolean,
    timeSec: number,
  ) => void;
  setHovered: (controlId: CockpitControlId | null) => void;
  dispose: () => void;
}

function makeDialTexture(
  title: string,
  ticks: { angleDeg: number; label?: string; major?: boolean; color?: string }[],
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0c1118';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 86);

  for (const t of ticks) {
    const rad = ((t.angleDeg - 90) * Math.PI) / 180;
    const rOuter = 112;
    const rInner = t.major ? 92 : 102;
    ctx.strokeStyle = t.color ?? (t.major ? '#f8fafc' : '#64748b');
    ctx.lineWidth = t.major ? 3.5 : 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(rad) * rInner, 128 + Math.sin(rad) * rInner);
    ctx.lineTo(128 + Math.cos(rad) * rOuter, 128 + Math.sin(rad) * rOuter);
    ctx.stroke();

    if (t.label) {
      ctx.fillStyle = t.color ?? '#f1f5f9';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.label, 128 + Math.cos(rad) * 74, 128 + Math.sin(rad) * 74);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAttitudeBallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Sky half
  ctx.fillStyle = '#0369a1';
  ctx.fillRect(0, 0, 256, 128);
  // Ground half
  ctx.fillStyle = '#78350f';
  ctx.fillRect(0, 128, 256, 128);

  // Horizon line
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  // Pitch rungs
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2.5;
  for (let d = -30; d <= 30; d += 10) {
    if (d === 0) continue;
    const y = 128 - d * 2.5;
    const w = Math.abs(d) % 20 === 0 ? 46 : 26;
    ctx.beginPath();
    ctx.moveTo(128 - w, y);
    ctx.lineTo(128 + w, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCompassCardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0c1118';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  const labels: Record<number, string> = {
    0: 'N', 30: '3', 60: '6', 90: 'E', 120: '12', 150: '15',
    180: 'S', 210: '21', 240: '24', 270: 'W', 300: '30', 330: '33',
  };

  for (let deg = 0; deg < 360; deg += 10) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? '#f8fafc' : '#64748b';
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(rad) * (major ? 96 : 104), 128 + Math.sin(rad) * (major ? 96 : 104));
    ctx.lineTo(128 + Math.cos(rad) * 116, 128 + Math.sin(rad) * 116);
    ctx.stroke();

    if (labels[deg]) {
      ctx.save();
      ctx.translate(128 + Math.cos(rad) * 76, 128 + Math.sin(rad) * 76);
      ctx.rotate(rad + Math.PI / 2);
      ctx.fillStyle = deg === 0 ? '#38bdf8' : '#f8fafc';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labels[deg], 0, 0);
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the Full Interactive 3D Flight Deck (Stick/Yoke, 3D Gauges & Needles, 3D Throttle,
 * Interactive Switches, and Live PFD + ND/TCAS Screens)
 */
export function buildInteractiveCockpit(spec: AircraftSpec, maxAnisotropy: number): InteractiveCockpitRig {
  const root = new THREE.Group();
  root.name = 'cockpit-3d';

  const interactables: THREE.Object3D[] = [];
  const disposableTextures: THREE.Texture[] = [];

  // Cockpit Materials
  const panelMat = new THREE.MeshStandardMaterial({
    color: spec.manufacturer === 'Airbus' ? '#334155' : '#262b33',
    roughness: 0.72,
    metalness: 0.18,
  });
  const glareMat = new THREE.MeshStandardMaterial({
    color: '#11161f',
    roughness: 0.85,
    metalness: 0.08,
  });
  const bezelMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.35,
    metalness: 0.65,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.22,
    metalness: 0.88,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.82,
    metalness: 0.1,
  });

  // 1. Flight Deck Shell: Glare Shield, Main Instrument Panel, Side Walls, Side Consoles, Floor & Windshield Pillars
  const mainPanel = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.72, 0.16), panelMat);
  mainPanel.position.set(0, -0.37, -1.18);
  mainPanel.rotation.x = -0.18;
  root.add(mainPanel);

  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.12, 0.48), glareMat);
  glareShield.position.set(0, -0.02, -1.12);
  root.add(glareShield);

  // Enclosed left & right lower cabin side walls + side armrest consoles + cockpit floor
  const leftSideWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.1, 1.8), panelMat);
  leftSideWall.position.set(-1.18, -0.52, -0.55);
  root.add(leftSideWall);

  const rightSideWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.1, 1.8), panelMat);
  rightSideWall.position.set(1.18, -0.52, -0.55);
  root.add(rightSideWall);

  const leftConsole = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.35, 1.35), glareMat);
  leftConsole.position.set(-0.92, -0.78, -0.68);
  root.add(leftConsole);

  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.1, 1.9), glareMat);
  floorPan.position.set(0, -1.04, -0.55);
  root.add(floorPan);

  // Lower knee panel & center pedestal
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 1.08), panelMat);
  pedestal.position.set(0.32, -0.78, -0.76);
  pedestal.rotation.x = -0.14;
  root.add(pedestal);

  // Windshield Frame Pillars (left, center post, right, overhead brow)
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.1), glareMat);
  leftPillar.position.set(-1.12, 0.4, -1.04);
  leftPillar.rotation.z = -0.14;
  root.add(leftPillar);

  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.1), glareMat);
  rightPillar.position.set(1.12, 0.4, -1.04);
  rightPillar.rotation.z = 0.14;
  root.add(rightPillar);

  const centerPost = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.88, 0.08), glareMat);
  centerPost.position.set(0.32, 0.4, -1.08);
  root.add(centerPost);

  const overheadBrow = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.14, 0.52), glareMat);
  overheadBrow.position.set(0, 0.84, -0.92);
  root.add(overheadBrow);

  // 2. Live 3D Glass Displays: PFD (Left) & ND/TCAS (Center-Left)
  const pfdCanvas = document.createElement('canvas');
  pfdCanvas.width = 384;
  pfdCanvas.height = 384;
  const pfdCtx = pfdCanvas.getContext('2d')!;
  const pfdTex = new THREE.CanvasTexture(pfdCanvas);
  pfdTex.colorSpace = THREE.SRGBColorSpace;
  pfdTex.anisotropy = maxAnisotropy;
  disposableTextures.push(pfdTex);

  const ndCanvas = document.createElement('canvas');
  ndCanvas.width = 384;
  ndCanvas.height = 384;
  const ndCtx = ndCanvas.getContext('2d')!;
  const ndTex = new THREE.CanvasTexture(ndCanvas);
  ndTex.colorSpace = THREE.SRGBColorSpace;
  ndTex.anisotropy = maxAnisotropy;
  disposableTextures.push(ndTex);

  const buildScreen = (tex: THREE.CanvasTexture, x: number, y: number) => {
    const grp = new THREE.Group();
    grp.position.set(x, y, -1.09);
    grp.rotation.x = -0.18;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.41, 0.03), bezelMat);
    grp.add(frame);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.365, 0.365),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    screen.position.z = 0.017;
    grp.add(screen);
    root.add(grp);
  };
  buildScreen(pfdTex, -0.58, -0.32);
  buildScreen(ndTex, -0.13, -0.32);

  // 3. Six Physical 3D Analog Gauges (3D Bezel Rings + 3D Needles / Rotating Cards)
  const build3DGauge = (
    x: number,
    y: number,
    radius: number,
    dialTex: THREE.CanvasTexture,
    needleColor = 0xffffff,
    dualNeedle = false,
  ) => {
    dialTex.anisotropy = maxAnisotropy;
    disposableTextures.push(dialTex);

    const grp = new THREE.Group();
    grp.position.set(x, y, -1.085);
    grp.rotation.x = -0.18;

    // 3D Recessed Bezel Ring
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 10, 24), bezelMat);
    bezel.position.z = 0.012;
    grp.add(bezel);

    // Dial Face
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.96, 24),
      new THREE.MeshBasicMaterial({ map: dialTex }),
    );
    face.position.z = 0.004;
    grp.add(face);

    // 3D Physical Rotating Primary Needle
    const needlePivot = new THREE.Group();
    needlePivot.position.z = 0.014;
    const needleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.009, radius * 0.78, 0.005),
      new THREE.MeshBasicMaterial({ color: needleColor }),
    );
    needleMesh.position.y = radius * 0.34;
    needlePivot.add(needleMesh);
    grp.add(needlePivot);

    // Optional Secondary Needle (e.g. 1000ft altimeter hand)
    let secondaryPivot: THREE.Group | null = null;
    if (dualNeedle) {
      secondaryPivot = new THREE.Group();
      secondaryPivot.position.z = 0.011;
      const shortMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.013, radius * 0.52, 0.005),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      );
      shortMesh.position.y = radius * 0.22;
      secondaryPivot.add(shortMesh);
      grp.add(secondaryPivot);
    }

    // Center metallic cap
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 10), chromeMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.016;
    grp.add(cap);

    root.add(grp);
    return { grp, face, needlePivot, secondaryPivot };
  };

  // Gauge 1: Airspeed (ASI)
  const maxAsi = spec.id === 'concorde' ? 1200 : 600;
  const asiTicks = Array.from({ length: 13 }, (_, i) => ({
    angleDeg: i * 28,
    major: i % 2 === 0,
    label: i % 2 === 0 ? String(Math.round((i / 12) * maxAsi)) : undefined,
    color: i >= 10 ? '#ef4444' : undefined,
  }));
  const asiGauge = build3DGauge(0.24, -0.21, 0.098, makeDialTexture('IAS KT', asiTicks), 0x38bdf8);

  // Gauge 2: 3D Attitude Indicator (Artificial Horizon)
  const attTex = makeAttitudeBallTexture();
  attTex.anisotropy = maxAnisotropy;
  disposableTextures.push(attTex);
  const attGroup = new THREE.Group();
  attGroup.position.set(0.47, -0.21, -1.085);
  attGroup.rotation.x = -0.18;
  attGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.012, 10, 24), bezelMat));
  const attHorizon = new THREE.Mesh(
    new THREE.CircleGeometry(0.092, 24),
    new THREE.MeshBasicMaterial({ map: attTex }),
  );
  attHorizon.position.z = 0.005;
  attGroup.add(attHorizon);
  // Fixed 3D orange miniature aircraft reticle
  const wingsRef = new THREE.Mesh(
    new THREE.BoxGeometry(0.095, 0.008, 0.008),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
  );
  wingsRef.position.z = 0.018;
  attGroup.add(wingsRef);
  root.add(attGroup);

  // Gauge 3: Altimeter (ALT)
  const altTicks = Array.from({ length: 10 }, (_, i) => ({
    angleDeg: i * 36,
    major: true,
    label: String(i),
  }));
  const altGauge = build3DGauge(0.7, -0.21, 0.098, makeDialTexture('ALT FT', altTicks), 0xf8fafc, true);

  // Gauge 4: Heading Indicator (HSI)
  const hsiTex = makeCompassCardTexture();
  hsiTex.anisotropy = maxAnisotropy;
  disposableTextures.push(hsiTex);
  const hsiGroup = new THREE.Group();
  hsiGroup.position.set(0.24, -0.43, -1.085);
  hsiGroup.rotation.x = -0.18;
  hsiGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.012, 10, 24), bezelMat));
  const hsiCard = new THREE.Mesh(
    new THREE.CircleGeometry(0.093, 24),
    new THREE.MeshBasicMaterial({ map: hsiTex }),
  );
  hsiCard.position.z = 0.005;
  hsiGroup.add(hsiCard);
  const hsiLubber = new THREE.Mesh(
    new THREE.ConeGeometry(0.012, 0.025, 3),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
  );
  hsiLubber.rotation.z = Math.PI;
  hsiLubber.position.set(0, 0.088, 0.016);
  hsiGroup.add(hsiLubber);
  root.add(hsiGroup);

  // Gauge 5: Vertical Speed Indicator (VSI)
  const vsiTicks = [
    { angleDeg: 270, major: true, label: '0' },
    { angleDeg: 315, major: true, label: '+2' },
    { angleDeg: 0, major: true, label: '+4' },
    { angleDeg: 225, major: true, label: '-2' },
    { angleDeg: 180, major: true, label: '-4', color: '#ef4444' },
  ];
  const vsiGauge = build3DGauge(0.47, -0.43, 0.098, makeDialTexture('VSI', vsiTicks), 0x22c55e);

  // Gauge 6: Engine N1 % Thrust Gauge
  const n1Ticks = Array.from({ length: 11 }, (_, i) => ({
    angleDeg: 210 + i * 24,
    major: i % 2 === 0,
    label: i % 2 === 0 ? String(i * 10) : undefined,
    color: i >= 9 ? '#f59e0b' : undefined,
  }));
  const n1Gauge = build3DGauge(0.7, -0.43, 0.098, makeDialTexture('ENG N1%', n1Ticks), 0xf59e0b);

  // 4. Interactive 3D Control Stick (Airbus Sidestick or Boeing Yoke)
  const stickPivot = new THREE.Group();
  const isSidestick = spec.controlType === 'sidestick';
  stickPivot.position.set(isSidestick ? -0.68 : -0.35, -0.74, -0.68);
  root.add(stickPivot);

  const stickInteractiveMeshes: THREE.Mesh[] = [];
  const tagControl = (mesh: THREE.Mesh, id: CockpitControlId, label: string) => {
    mesh.userData.controlId = id;
    mesh.userData.label = label;
    interactables.push(mesh);
    return mesh;
  };

  if (isSidestick) {
    // Airbus Sidestick on left armrest console
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.068, 0.09, 12), gripMat);
    boot.position.y = 0.045;
    stickPivot.add(boot);

    const shaft = tagControl(
      new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.28, 12), gripMat),
      'stick',
      '3D Flight Stick (Drag to Pitch/Roll)',
    );
    shaft.position.y = 0.2;
    stickPivot.add(shaft);
    stickInteractiveMeshes.push(shaft);

    const gripHead = tagControl(
      new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.065), bezelMat),
      'stick',
      '3D Flight Stick (Drag to Pitch/Roll)',
    );
    gripHead.position.set(0, 0.35, 0.01);
    stickPivot.add(gripHead);
    stickInteractiveMeshes.push(gripHead);

    const redBtn = new THREE.Mesh(
      new THREE.SphereGeometry(0.013, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xef4444 }),
    );
    redBtn.position.set(0.024, 0.36, 0.025);
    stickPivot.add(redBtn);
  } else {
    // Boeing / Concorde 3D Control Yoke Column
    const column = tagControl(
      new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.42, 12), chromeMat),
      'stick',
      '3D Control Yoke (Drag to Pitch/Roll)',
    );
    column.position.y = 0.2;
    stickPivot.add(column);
    stickInteractiveMeshes.push(column);

    const yokeHub = new THREE.Group();
    yokeHub.position.set(0, 0.41, 0);
    stickPivot.add(yokeHub);
    stickPivot.userData.yokeHub = yokeHub;

    const crossbar = tagControl(
      new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 0.04), gripMat),
      'stick',
      '3D Control Yoke (Drag to Pitch/Roll)',
    );
    yokeHub.add(crossbar);
    stickInteractiveMeshes.push(crossbar);

    for (const sx of [-0.17, 0.17]) {
      const horn = tagControl(
        new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.22, 10), gripMat),
        'stick',
        '3D Control Yoke (Drag to Pitch/Roll)',
      );
      horn.position.set(sx, 0.1, 0);
      horn.rotation.z = sx > 0 ? -0.1 : 0.1;
      yokeHub.add(horn);
      stickInteractiveMeshes.push(horn);
    }
  }

  // 5. Interactive 3D Throttle Quadrant (2 or 4 levers)
  const throttlePivot = new THREE.Group();
  throttlePivot.position.set(0.28, -0.58, -0.78);
  root.add(throttlePivot);

  const leverCount = spec.engines;
  const throttleMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < leverCount; i++) {
    const offsetX = (i - (leverCount - 1) / 2) * (leverCount === 4 ? 0.055 : 0.085);
    const arm = tagControl(
      new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.22, 8), chromeMat),
      'throttle',
      '3D Throttle Levers (Drag Up/Down)',
    );
    arm.position.set(offsetX, 0.11, 0);
    throttlePivot.add(arm);
    throttleMeshes.push(arm);

    const knob = tagControl(
      new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.036, 0.048), gripMat),
      'throttle',
      '3D Throttle Levers (Drag Up/Down)',
    );
    knob.position.set(offsetX, 0.22, 0);
    throttlePivot.add(knob);
    throttleMeshes.push(knob);
  }

  // 6. Interactive 3D Cockpit Switches & Levers (Gear, Flaps, Spoiler, Autopilot, Brake)
  // Landing Gear Lever (on right of main panel)
  const gearPivot = new THREE.Group();
  gearPivot.position.set(0.88, -0.25, -1.07);
  root.add(gearPivot);
  const gearArm = tagControl(
    new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.11, 8), chromeMat),
    'gear',
    'Landing Gear Lever [G]',
  );
  gearArm.rotation.x = Math.PI / 2;
  gearArm.position.z = 0.055;
  gearPivot.add(gearArm);
  const gearWheelKnob = tagControl(
    new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 12), chromeMat),
    'gear',
    'Landing Gear Lever [G]',
  );
  gearWheelKnob.rotation.z = Math.PI / 2;
  gearWheelKnob.position.z = 0.11;
  gearPivot.add(gearWheelKnob);

  const gearLedMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const gearLed = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.01), gearLedMat);
  gearLed.position.set(0.88, -0.15, -1.07);
  root.add(gearLed);

  // Flaps Lever on right pedestal
  const flapsPivot = new THREE.Group();
  flapsPivot.position.set(0.51, -0.58, -0.74);
  root.add(flapsPivot);
  const flapsHandle = tagControl(
    new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.025), chromeMat),
    'flaps',
    'Flaps Lever [F/V]',
  );
  flapsHandle.position.y = 0.07;
  flapsPivot.add(flapsHandle);

  // Speedbrake / Spoiler Lever on left pedestal
  const spoilerPivot = new THREE.Group();
  spoilerPivot.position.set(0.11, -0.58, -0.74);
  root.add(spoilerPivot);
  const spoilerHandle = tagControl(
    new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.14, 8), gripMat),
    'spoiler',
    'Speedbrake / Spoiler [B]',
  );
  spoilerHandle.position.y = 0.07;
  spoilerPivot.add(spoilerHandle);

  // Autopilot Master Button on Glareshield MCP
  const apMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
  const apButton = tagControl(
    new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.042, 0.03), apMat),
    'autopilot',
    'Autopilot Master [Z]',
  );
  apButton.position.set(0.06, -0.02, -0.92);
  root.add(apButton);

  // Parking Brake Rotary Handle
  const brkMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.3 });
  const brkHandle = tagControl(
    new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.028, 0.028), brkMat),
    'brake',
    'Parking Brake [Space]',
  );
  brkHandle.position.set(0.32, -0.56, -0.45);
  root.add(brkHandle);

  // Subtle internal cockpit flood light
  const panelLight = new THREE.PointLight(0x93c5fd, 1.3, 3.2);
  panelLight.position.set(0, 0.55, -0.55);
  root.add(panelLight);

  let lastScreenRedrawMs = 0;

  const drawPfd = (
    state: FlightState,
    input: FlightControlsInput,
    tcas: TcasAssessment,
    ils: IlsGuidance | null,
  ) => {
    const w = pfdCanvas.width;
    const h = pfdCanvas.height;
    pfdCtx.clearRect(0, 0, w, h);

    // Artificial Horizon clipped in center
    pfdCtx.save();
    pfdCtx.beginPath();
    pfdCtx.rect(72, 42, 240, 260);
    pfdCtx.clip();

    pfdCtx.translate(192, 172);
    pfdCtx.rotate(THREE.MathUtils.degToRad(-state.rollDeg));
    const pitchPx = state.pitchDeg * 4.5;

    // Sky & Ground
    pfdCtx.fillStyle = '#0284c7';
    pfdCtx.fillRect(-260, -260 + pitchPx, 520, 260);
    pfdCtx.fillStyle = '#713f12';
    pfdCtx.fillRect(-260, pitchPx, 520, 260);

    // Horizon line
    pfdCtx.strokeStyle = '#ffffff';
    pfdCtx.lineWidth = 3;
    pfdCtx.beginPath();
    pfdCtx.moveTo(-220, pitchPx);
    pfdCtx.lineTo(220, pitchPx);
    pfdCtx.stroke();

    // Pitch ladder
    pfdCtx.strokeStyle = 'rgba(255,255,255,0.85)';
    pfdCtx.lineWidth = 2;
    pfdCtx.font = 'bold 13px monospace';
    pfdCtx.fillStyle = '#ffffff';
    for (let deg = -30; deg <= 30; deg += 10) {
      if (deg === 0) continue;
      const y = pitchPx - deg * 4.5;
      pfdCtx.beginPath();
      pfdCtx.moveTo(-36, y);
      pfdCtx.lineTo(36, y);
      pfdCtx.stroke();
      pfdCtx.fillText(String(Math.abs(deg)), 44, y + 4);
    }

    // TCAS RA Red/Green Pitch Guidance Band
    if (tcas.highestLevel === 'RA_CLIMB') {
      pfdCtx.fillStyle = 'rgba(239, 68, 68, 0.45)';
      pfdCtx.fillRect(-70, pitchPx - 4 * 4.5, 140, 90);
      pfdCtx.strokeStyle = '#22c55e';
      pfdCtx.lineWidth = 4;
      pfdCtx.strokeRect(-44, pitchPx - 16 * 4.5, 88, 36);
    } else if (tcas.highestLevel === 'RA_DESCEND') {
      pfdCtx.fillStyle = 'rgba(239, 68, 68, 0.45)';
      pfdCtx.fillRect(-70, pitchPx - 90, 140, 82);
      pfdCtx.strokeStyle = '#22c55e';
      pfdCtx.lineWidth = 4;
      pfdCtx.strokeRect(-44, pitchPx + 4 * 4.5, 88, 36);
    }
    pfdCtx.restore();

    // Fixed Center Aircraft Reference Symbol
    pfdCtx.strokeStyle = '#f59e0b';
    pfdCtx.lineWidth = 4;
    pfdCtx.beginPath();
    pfdCtx.moveTo(148, 172);
    pfdCtx.lineTo(180, 172);
    pfdCtx.lineTo(180, 182);
    pfdCtx.moveTo(236, 172);
    pfdCtx.lineTo(204, 172);
    pfdCtx.lineTo(204, 182);
    pfdCtx.stroke();

    // Live ILS Localizer (Bottom) & Glideslope (Right) Scales + Magenta Diamonds when ILS is ON
    if (input.ilsEnabled && ils) {
      // Localizer scale bar
      pfdCtx.strokeStyle = 'rgba(255,255,255,0.6)';
      pfdCtx.lineWidth = 1.5;
      for (const d of [-2, -1, 1, 2]) {
        pfdCtx.beginPath();
        pfdCtx.arc(192 + d * 24, 286, 3, 0, Math.PI * 2);
        pfdCtx.stroke();
      }
      const locX = 192 - Math.max(-2.5, Math.min(2.5, ils.locDots)) * 24;
      pfdCtx.fillStyle = '#e879f9';
      pfdCtx.beginPath();
      pfdCtx.moveTo(locX, 278);
      pfdCtx.lineTo(locX + 7, 286);
      pfdCtx.lineTo(locX, 294);
      pfdCtx.lineTo(locX - 7, 286);
      pfdCtx.closePath();
      pfdCtx.fill();

      // Glideslope scale bar
      for (const d of [-2, -1, 1, 2]) {
        pfdCtx.beginPath();
        pfdCtx.arc(298, 172 + d * 24, 3, 0, Math.PI * 2);
        pfdCtx.stroke();
      }
      const gsY = 172 + Math.max(-2.5, Math.min(2.5, ils.gsDots)) * 24;
      pfdCtx.fillStyle = '#e879f9';
      pfdCtx.beginPath();
      pfdCtx.moveTo(298, gsY - 7);
      pfdCtx.lineTo(305, gsY);
      pfdCtx.lineTo(298, gsY + 7);
      pfdCtx.lineTo(291, gsY);
      pfdCtx.closePath();
      pfdCtx.fill();
    }

    // Marker Beacon Annunciator Badge (OM Blue / MM Amber / IM White)
    if (ils?.markerBeacon) {
      const mColor =
        ils.markerBeacon === 'OM' ? '#38bdf8' : ils.markerBeacon === 'MM' ? '#f59e0b' : '#f8fafc';
      pfdCtx.fillStyle = mColor;
      pfdCtx.fillRect(262, 50, 44, 24);
      pfdCtx.fillStyle = '#020617';
      pfdCtx.font = 'bold 16px monospace';
      pfdCtx.textAlign = 'center';
      pfdCtx.fillText(ils.markerBeacon, 284, 67);
    }

    // Speed Tape (Left)
    pfdCtx.fillStyle = '#0f172a';
    pfdCtx.fillRect(0, 42, 70, 260);
    pfdCtx.fillStyle = '#38bdf8';
    pfdCtx.font = 'bold 21px monospace';
    pfdCtx.textAlign = 'right';
    pfdCtx.fillText(String(Math.round(state.tasKt)), 64, 178);
    pfdCtx.fillStyle = '#94a3b8';
    pfdCtx.font = '11px monospace';
    pfdCtx.fillText(`IAS${Math.round(state.iasKt)}`, 64, 200);
    pfdCtx.fillText(`M${state.mach.toFixed(2)}`, 64, 290);

    // Altitude Tape (Right)
    pfdCtx.fillStyle = '#0f172a';
    pfdCtx.fillRect(314, 42, 70, 260);
    pfdCtx.fillStyle = '#22c55e';
    pfdCtx.font = 'bold 19px monospace';
    pfdCtx.textAlign = 'left';
    pfdCtx.fillText(String(Math.round(state.altFt)), 318, 178);
    pfdCtx.fillStyle = '#e2e8f0';
    pfdCtx.font = '12px monospace';
    const vsSign = state.vsFpm >= 0 ? '+' : '';
    pfdCtx.fillText(`${vsSign}${Math.round(state.vsFpm)}`, 318, 204);

    // Top Flight Mode Annunciator (FMA) — Separate AP, A/T, and ILS indicators!
    pfdCtx.fillStyle = '#020617';
    pfdCtx.fillRect(0, 0, w, 40);
    pfdCtx.font = 'bold 14px monospace';
    pfdCtx.textAlign = 'left';
    pfdCtx.fillStyle = input.autopilot ? '#22c55e' : '#64748b';
    pfdCtx.fillText(input.autopilot ? 'AP' : 'MAN', 10, 25);

    pfdCtx.fillStyle = input.autothrottle ? '#38bdf8' : '#64748b';
    pfdCtx.fillText(input.autothrottle ? 'A/T' : 'THR', 54, 25);

    pfdCtx.fillStyle = state.stalling ? '#ef4444' : state.overspeed ? '#f59e0b' : '#e2e8f0';
    pfdCtx.textAlign = 'center';
    pfdCtx.fillText(
      state.stalling
        ? 'STALL'
        : state.overspeed
          ? 'OVERSPEED'
          : input.ilsEnabled
            ? `ILS ${ils?.locCaptured ? 'LOC' : 'ARM'}${ils?.gsCaptured ? '/GS' : ''}`
            : `THR ${Math.round(state.effectiveThrottle * 100)}%`,
      198,
      25,
    );

    pfdCtx.textAlign = 'right';
    pfdCtx.fillStyle = '#f1f5f9';
    pfdCtx.fillText(`FLP ${input.flaps * 10}`, 374, 25);

    // Bottom Heading & Status Bar
    pfdCtx.fillStyle = '#020617';
    pfdCtx.fillRect(0, 304, w, 80);
    pfdCtx.textAlign = 'center';
    pfdCtx.fillStyle = '#f8fafc';
    pfdCtx.font = 'bold 24px monospace';
    pfdCtx.fillText(`HDG ${String(Math.round(state.headingDeg)).padStart(3, '0')}°`, 192, 336);

    if (tcas.highestLevel === 'RA_CLIMB' || tcas.highestLevel === 'RA_DESCEND') {
      pfdCtx.fillStyle = '#ef4444';
      pfdCtx.font = 'bold 18px monospace';
      pfdCtx.fillText(tcas.advisoryText, 192, 368);
    } else if (tcas.highestLevel === 'TA') {
      pfdCtx.fillStyle = '#f59e0b';
      pfdCtx.font = 'bold 18px monospace';
      pfdCtx.fillText('TRAFFIC TRAFFIC', 192, 368);
    } else {
      pfdCtx.fillStyle = input.gearDown ? '#22c55e' : '#94a3b8';
      pfdCtx.font = 'bold 15px monospace';
      pfdCtx.fillText(`GEAR ${input.gearDown ? 'DOWN' : 'UP'}  ·  ${input.parkingBrake ? 'PARK BRK' : 'BRK OFF'}`, 192, 368);
    }

    pfdTex.needsUpdate = true;
  };

  const drawNd = (state: FlightState, tcas: TcasAssessment, flightPlan: FlightPlan | null) => {
    const w = ndCanvas.width;
    const h = ndCanvas.height;
    ndCtx.fillStyle = '#020617';
    ndCtx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = 225;
    const rMax = 148;

    // Range Rings (10 NM, 20 NM, 40 NM)
    ndCtx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ndCtx.lineWidth = 1.5;
    for (const rRing of [rMax * 0.35, rMax * 0.7, rMax]) {
      ndCtx.beginPath();
      ndCtx.arc(cx, cy, rRing, Math.PI, 0);
      ndCtx.stroke();
    }

    // Header Telemetry
    ndCtx.fillStyle = '#38bdf8';
    ndCtx.font = 'bold 15px monospace';
    ndCtx.textAlign = 'left';
    ndCtx.fillText(`GS ${Math.round(state.groundSpeedKt)}KT`, 14, 24);
    ndCtx.fillStyle = '#f8fafc';
    ndCtx.textAlign = 'center';
    ndCtx.fillText(`TRK ${String(Math.round(state.headingDeg)).padStart(3, '0')}°`, cx, 24);
    ndCtx.textAlign = 'right';
    ndCtx.fillStyle = tcas.highestLevel.startsWith('RA')
      ? '#ef4444'
      : tcas.highestLevel === 'TA'
        ? '#f59e0b'
        : '#22c55e';
    ndCtx.fillText(`TCAS ${tcas.highestLevel === 'CLEAR' ? 'ON' : tcas.highestLevel}`, w - 14, 24);

    // Active Flight Plan Magenta Course Vector
    if (flightPlan && flightPlan.waypoints[flightPlan.activeWaypointIndex]) {
      const wp = flightPlan.waypoints[flightPlan.activeWaypointIndex];
      const brg = initialBearingDeg(state.lat, state.lon, wp.lat, wp.lon);
      const rel = THREE.MathUtils.degToRad(headingDeltaDeg(state.headingDeg, brg));
      const tx = cx + Math.sin(rel) * (rMax * 0.85);
      const ty = cy - Math.cos(rel) * (rMax * 0.85);

      ndCtx.strokeStyle = '#e879f9';
      ndCtx.lineWidth = 2.5;
      ndCtx.beginPath();
      ndCtx.moveTo(cx, cy);
      ndCtx.lineTo(tx, ty);
      ndCtx.stroke();

      ndCtx.fillStyle = '#e879f9';
      ndCtx.beginPath();
      ndCtx.arc(tx, ty, 5, 0, Math.PI * 2);
      ndCtx.fill();

      ndCtx.font = 'bold 14px monospace';
      ndCtx.textAlign = 'left';
      ndCtx.fillText(`WPT ${wp.id} -> ${flightPlan.arrivalIcao}`, 14, 48);
    }

    // TCAS Traffic Blips (40 NM scale)
    tcas.targets.forEach((t, idx) => {
      const normDist = Math.min(1, t.distanceNm / 20);
      const rad = THREE.MathUtils.degToRad(t.relBearingDeg);
      const px = cx + Math.sin(rad) * normDist * rMax;
      const py = cy - Math.cos(rad) * normDist * rMax;

      if (t.level.startsWith('RA')) {
        ndCtx.fillStyle = '#ef4444';
        ndCtx.fillRect(px - 6, py - 6, 12, 12);
      } else if (t.level === 'TA') {
        ndCtx.fillStyle = '#f59e0b';
        ndCtx.beginPath();
        ndCtx.arc(px, py, 6, 0, Math.PI * 2);
        ndCtx.fill();
      } else {
        ndCtx.strokeStyle = t.isMultiplayer ? '#38bdf8' : '#e2e8f0';
        ndCtx.lineWidth = 2;
        ndCtx.beginPath();
        ndCtx.moveTo(px, py - 6);
        ndCtx.lineTo(px + 6, py);
        ndCtx.lineTo(px, py + 6);
        ndCtx.lineTo(px - 6, py);
        ndCtx.closePath();
        ndCtx.stroke();
      }

      const altHun = Math.round(t.relAltFt / 100);
      const altTag = `${altHun >= 0 ? '+' : ''}${altHun}`;
      ndCtx.fillStyle = t.level.startsWith('RA') ? '#fca5a5' : '#cbd5e1';
      ndCtx.font = 'bold 11px monospace';
      ndCtx.textAlign = 'center';
      const labelY = idx % 2 === 0 ? py - 12 : py + 18;
      ndCtx.fillText(`${t.callsign} ${altTag}`, px, labelY);
    });

    // Ownship Yellow Triangle at Center
    ndCtx.strokeStyle = '#facc15';
    ndCtx.lineWidth = 3;
    ndCtx.beginPath();
    ndCtx.moveTo(cx, cy - 12);
    ndCtx.lineTo(cx - 10, cy + 8);
    ndCtx.lineTo(cx + 10, cy + 8);
    ndCtx.closePath();
    ndCtx.stroke();

    ndCtx.fillStyle = '#64748b';
    ndCtx.font = '12px monospace';
    ndCtx.textAlign = 'center';
    ndCtx.fillText('20 NM RANGE  ·  LIVE MULTIPLAYER & AI RADAR', cx, h - 18);

    ndTex.needsUpdate = true;
  };

  return {
    root,
    interactables,
    update(state, input, tcas, ils, flightPlan, lightsOn, timeSec) {
      // Night cockpit dome flood light boost
      panelLight.intensity = lightsOn ? 2.4 : 1.1;

      // 1. Animate 3D Control Stick / Yoke
      const targetPitchRot = -input.pitchInput * 0.32;
      const targetRollRot = -input.rollInput * 0.42;
      if (isSidestick) {
        stickPivot.rotation.x = THREE.MathUtils.lerp(stickPivot.rotation.x, targetPitchRot, 0.22);
        stickPivot.rotation.z = THREE.MathUtils.lerp(stickPivot.rotation.z, targetRollRot, 0.22);
      } else {
        stickPivot.rotation.x = THREE.MathUtils.lerp(stickPivot.rotation.x, targetPitchRot, 0.22);
        const hub = stickPivot.userData.yokeHub as THREE.Group | undefined;
        if (hub) {
          hub.rotation.z = THREE.MathUtils.lerp(hub.rotation.z, targetRollRot * 1.4, 0.22);
        }
      }

      // 2. Animate 3D Throttle Levers (reflects Autothrottle movement too!)
      throttlePivot.rotation.x = THREE.MathUtils.lerp(
        throttlePivot.rotation.x,
        0.55 - state.effectiveThrottle * 1.1,
        0.2,
      );

      // 3. Animate 3D Switches & Levers
      gearPivot.rotation.x = THREE.MathUtils.lerp(gearPivot.rotation.x, input.gearDown ? 0.38 : -0.38, 0.2);
      gearLedMat.color.setHex(
        state.gearDeploy > 0.92 ? 0x22c55e : state.gearDeploy < 0.08 ? 0x475569 : 0xf59e0b,
      );
      flapsPivot.rotation.x = THREE.MathUtils.lerp(flapsPivot.rotation.x, -0.4 + (input.flaps / 3) * 0.9, 0.2);
      spoilerPivot.rotation.x = THREE.MathUtils.lerp(spoilerPivot.rotation.x, input.speedbrake ? 0.5 : -0.3, 0.2);
      apMat.color.setHex(input.autopilot ? 0x22c55e : 0x334155);
      brkHandle.rotation.y = input.parkingBrake ? Math.PI / 2 : 0;

      // 4. Update all 6 Physical 3D Analog Gauges
      const asiNorm = Math.min(1, state.tasKt / maxAsi);
      asiGauge.needlePivot.rotation.z = -THREE.MathUtils.degToRad(asiNorm * 336);

      attHorizon.rotation.z = THREE.MathUtils.degToRad(-state.rollDeg);
      attHorizon.position.y = THREE.MathUtils.clamp(state.pitchDeg * 0.0018, -0.04, 0.04);

      altGauge.needlePivot.rotation.z = -((state.altFt % 1000) / 1000) * Math.PI * 2;
      if (altGauge.secondaryPivot) {
        altGauge.secondaryPivot.rotation.z = -((state.altFt % 10000) / 10000) * Math.PI * 2;
      }

      hsiCard.rotation.z = THREE.MathUtils.degToRad(state.headingDeg);

      const vsClamped = THREE.MathUtils.clamp(state.vsFpm / 4000, -1, 1);
      vsiGauge.needlePivot.rotation.z = THREE.MathUtils.degToRad(90 - vsClamped * 90);

      const n1Norm = THREE.MathUtils.clamp(state.engineN1Pct / 100, 0, 1.05);
      n1Gauge.needlePivot.rotation.z = -THREE.MathUtils.degToRad(210 + n1Norm * 240);

      // 5. Redraw 3D Glass PFD & ND at ~12Hz for smooth performance
      const nowMs = timeSec * 1000;
      if (nowMs - lastScreenRedrawMs > 85) {
        lastScreenRedrawMs = nowMs;
        drawPfd(state, input, tcas, ils);
        drawNd(state, tcas, flightPlan);
      }
    },
    setHovered(controlId) {
      for (const m of stickInteractiveMeshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissive) {
          mat.emissive.setHex(controlId === 'stick' ? 0x0284c7 : 0x000000);
        }
      }
      for (const m of throttleMeshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissive) {
          mat.emissive.setHex(controlId === 'throttle' ? 0xd97706 : 0x000000);
        }
      }
    },
    dispose() {
      disposableTextures.forEach((t) => t.dispose());
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
    },
  };
}
