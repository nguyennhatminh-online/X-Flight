import * as THREE from 'three';
import {
  AircraftSpec,
  AvionicsStyle,
  getAircraftAvionicsStyle,
  hasAircraftFlightEngineer,
} from '../data/aircraft';
import {
  computeRollingDigitOffsets,
  computeRollingDrumState,
  convertAltitudeValue,
  convertBaroPressureValue,
  convertSpeedValue,
  convertVerticalSpeedValue,
  getUnitLabels,
  RollingDrumDisplay,
  RollingDrumMode,
  UnitSystem,
} from './aircraftSystems';
import { buildDetailedFlightControl } from './cockpitControls3d';
import { ConflictZoneAssessment } from './conflictZones';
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
  | 'brake'
  | 'gpu'
  | 'battery'
  | 'apu'
  | 'engStart'
  | 'baroStd'
  | 'pressMode'
  | 'packs'
  | 'outflowClose'
  | 'outflowOpen'
  | 'reliefOverride';

export interface InteractiveCockpitRig {
  root: THREE.Group;
  interactables: THREE.Object3D[];
  /** Authentic instrumentation suite style for this aircraft */
  avionicsStyle: AvionicsStyle;
  /** Whether this aircraft includes a 3D Flight Engineer side station */
  hasFlightEngineer: boolean;
  /** Exact pilot eye offset [x, y, z] relative to cockpit root for unobstructed sightline & instrument framing */
  cameraEyeOffset: [number, number, number];
  /** Slight natural look-down pitch angle (radians) so runway horizon and instruments frame cleanly */
  cameraPitchOffsetRad: number;
  /** Flight Engineer seat camera position & look-at offset inside cockpit root */
  engineerEyeOffset: [number, number, number];
  engineerLookTarget: [number, number, number];
  update: (
    state: FlightState,
    input: FlightControlsInput,
    tcas: TcasAssessment,
    ils: IlsGuidance | null,
    flightPlan: FlightPlan | null,
    lightsOn: boolean,
    timeSec: number,
    conflict?: ConflictZoneAssessment | null,
    unitSystem?: UnitSystem,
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

interface RollingDrumVisualOptions {
  bg?: string;
  fineBg?: string;
  border?: string;
  textColor?: string;
  fineColor?: string;
  fontSizePx?: number;
  shading?: boolean;
}

function drawRollingDrumWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  display: RollingDrumDisplay,
  opts: RollingDrumVisualOptions = {},
) {
  const {
    bg = '#090d16',
    fineBg = '#0f172a',
    border = '#64748b',
    textColor = '#f8fafc',
    fineColor = '#fef08a',
    fontSizePx,
    shading = true,
  } = opts;

  ctx.save();
  // Recessed mechanical or digital readout housing bezel
  ctx.fillStyle = bg;
  ctx.fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);

  // Clip strictly inside the odometer window so rolling digits slide cleanly
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Compute column widths (wider for 2-char fine drum like 00/20/40/60/80)
  const weights = display.columns.map((c) => (c.currentLabel.length > 1 ? 1.65 : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const dotSpace = display.decimalAfterIndex != null ? Math.max(6, h * 0.24) : 0;
  const usableW = w - dotSpace;

  let curX = x;
  const rowStep = h * 0.82;
  const centerY = y + h * 0.52;
  const baseFont = fontSizePx ?? Math.max(11, Math.round(h * 0.58));

  for (let i = 0; i < display.columns.length; i++) {
    const col = display.columns[i];
    const colW = (weights[i] / totalWeight) * usableW;

    // Subtle wheel background & divider
    ctx.fillStyle = col.isFineDrum ? fineBg : bg;
    ctx.fillRect(curX, y, colW, h);
    if (i > 0) {
      ctx.strokeStyle = 'rgba(148,163,184,0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(curX, y);
      ctx.lineTo(curX, y + h);
      ctx.stroke();
    }

    // Authentic aviation vertical drum/tape polarity (shared single source of truth):
    // Higher number (nextLabel) sits ABOVE and slides DOWN into center as value increases;
    // Lower number (prevLabel) sits BELOW and slides UP into center as value decreases!
    const offsets = computeRollingDigitOffsets(col.scrollFrac, rowStep);
    ctx.fillStyle = col.isFineDrum ? fineColor : textColor;
    const colFont = col.currentLabel.length > 1 ? Math.max(10, Math.round(baseFont * 0.86)) : baseFont;
    ctx.font = `bold ${colFont}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = curX + colW * 0.5;
    ctx.fillText(col.nextLabel, cx, centerY + offsets.nextY);
    ctx.fillText(col.currentLabel, cx, centerY + offsets.currentY);
    ctx.fillText(col.prevLabel, cx, centerY + offsets.prevY);

    curX += colW;

    if (display.decimalAfterIndex === i) {
      ctx.fillStyle = textColor;
      ctx.font = `bold ${baseFont}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('.', curX + dotSpace * 0.5, centerY + 2);
      curX += dotSpace;
    }
  }

  // Cylindrical drum shading top & bottom for realistic 3D mechanical depth
  if (shading) {
    const shadeGrad = ctx.createLinearGradient(x, y, x, y + h);
    shadeGrad.addColorStop(0, 'rgba(0,0,0,0.65)');
    shadeGrad.addColorStop(0.24, 'rgba(0,0,0,0)');
    shadeGrad.addColorStop(0.76, 'rgba(0,0,0,0)');
    shadeGrad.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.fillStyle = shadeGrad;
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();
}

function drawStaticDialBase(
  ctx: CanvasRenderingContext2D,
  title: string,
  ticks: { angleDeg: number; label?: string; major?: boolean; color?: string }[],
  titleY = 78,
) {
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = '#0c1118';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, 128, titleY);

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
      ctx.font = 'bold 18px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.label, 128 + Math.cos(rad) * 74, 128 + Math.sin(rad) * 74);
    }
  }
}

function makeDynamicRollingDial(
  initialTitle: string,
  ticks: { angleDeg: number; label?: string; major?: boolean; color?: string }[],
  drumMode: RollingDrumMode,
) {
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = 256;
  baseCanvas.height = 256;
  const baseCtx = baseCanvas.getContext('2d')!;
  let currentTitle = initialTitle;
  drawStaticDialBase(baseCtx, initialTitle, ticks, 74);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const updateDrum = (
    value: number,
    titleOverride?: string,
    kollsmanBaro?: { value: number; mode: 'baro_inhg_001' | 'baro_mb_1'; label: string },
  ) => {
    if (titleOverride && titleOverride !== currentTitle) {
      currentTitle = titleOverride;
      drawStaticDialBase(baseCtx, currentTitle, ticks, 74);
    }
    ctx.clearRect(0, 0, 256, 256);
    ctx.drawImage(baseCanvas, 0, 0);
    const drumDisplay = computeRollingDrumState(value, drumMode);
    const winW = drumMode === 'altimeter_20' ? 132 : drumMode === 'ias_1' || drumMode === 'radio_alt_1' ? 114 : 112;
    const winH = 34;
    const winY = kollsmanBaro ? 140 : 148;
    drawRollingDrumWindow(ctx, 128 - winW * 0.5, winY, winW, winH, drumDisplay);

    // Secondary Kollsman Baro rolling window (inHg in Standard, mb in Metric) on Altimeter dial
    if (kollsmanBaro) {
      const kDisplay = computeRollingDrumState(kollsmanBaro.value, kollsmanBaro.mode);
      drawRollingDrumWindow(ctx, 84, 184, 74, 22, kDisplay, {
        bg: '#040812',
        fineBg: '#0c1526',
        border: '#475569',
        textColor: '#38bdf8',
        fineColor: '#7dd3fc',
        fontSizePx: 13,
        shading: true,
      });
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(kollsmanBaro.label, 163, 195);
    }
    tex.needsUpdate = true;
  };
  updateDrum(0);
  return { tex, updateDrum };
}

function makeDynamicAttitudeGyro() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  /**
   * Authentic mechanical Attitude Indicator (Artificial Horizon):
   * - Pitch UP (+pitchDeg): horizon moves DOWN (+Y) so MORE BLUE SKY is visible above fixed wings!
   * - Roll RIGHT (+rollDeg): horizon rotates COUNTER-CLOCKWISE (-rollRad in 2D canvas) so right wing dips toward ground!
   */
  const redraw = (pitchDeg: number, rollDeg: number) => {
    ctx.clearRect(0, 0, 256, 256);
    ctx.save();
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.clip();

    const rollRad = (rollDeg * Math.PI) / 180;
    const pxPerDeg = 2.6;
    const pitchPx = Math.max(-110, Math.min(110, pitchDeg * pxPerDeg));

    ctx.save();
    ctx.translate(128, 128);
    // Counter-clockwise rotation for right bank (+rollDeg -> -rollRad in 2D canvas)
    ctx.rotate(-rollRad);
    // Horizon moves DOWN (+Y) on pitch UP (+pitchDeg)
    ctx.translate(0, pitchPx);

    // Sky (top half) & Ground (bottom half) oversized so full 360° roll/pitch never reveals empty corners
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(-260, -320, 520, 320);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-260, 0, 520, 320);

    // Horizon line
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-260, 0);
    ctx.lineTo(260, 0);
    ctx.stroke();

    // Pitch ladder bars (+5..+60 sky, -5..-60 ground)
    ctx.strokeStyle = '#f8fafc';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = -60; deg <= 60; deg += 10) {
      if (deg === 0) continue;
      const y = -deg * pxPerDeg; // +deg is UP in sky (-Y)
      const halfW = Math.abs(deg) % 20 === 0 ? 34 : 22;
      ctx.lineWidth = Math.abs(deg) % 20 === 0 ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.moveTo(-halfW, y);
      ctx.lineTo(halfW, y);
      ctx.stroke();
      if (Math.abs(deg) % 20 === 0) {
        const lbl = String(Math.abs(deg));
        ctx.fillText(lbl, -halfW - 14, y);
        ctx.fillText(lbl, halfW + 14, y);
      }
    }

    // Sky-pointer bank triangle (rotates with horizon ball)
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(0, -108 - pitchPx);
    ctx.lineTo(-7, -95 - pitchPx);
    ctx.lineTo(7, -95 - pitchPx);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Fixed outer bank-angle scale arc (0, ±10, ±20, ±30, ±45, ±60)
    const bankMarks = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];
    for (const b of bankMarks) {
      const a = ((b - 90) * Math.PI) / 180;
      const rOut = 118;
      const rIn = b === 0 || Math.abs(b) === 30 || Math.abs(b) === 60 ? 105 : 110;
      ctx.strokeStyle = b === 0 ? '#facc15' : '#f8fafc';
      ctx.lineWidth = b === 0 ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * rIn, 128 + Math.sin(a) * rIn);
      ctx.lineTo(128 + Math.cos(a) * rOut, 128 + Math.sin(a) * rOut);
      ctx.stroke();
    }

    // Fixed orange center aircraft wings reference symbol
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(76, 128);
    ctx.lineTo(114, 128);
    ctx.lineTo(114, 136);
    ctx.moveTo(180, 128);
    ctx.lineTo(142, 128);
    ctx.lineTo(142, 136);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(128, 128, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    tex.needsUpdate = true;
  };

  redraw(0, 0);
  return { tex, redraw };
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
 * Builds the Full Interactive 3D Flight Deck properly positioned per cockpit architecture:
 * - airliner-sidestick / airliner-yoke: Captain's left seat aligned with unobstructed left windshield & PFD/ND
 * - fighter-hud: Single-seat centerline bubble canopy with translucent green 3D Glass HUD Combiner + HOTAS
 * - prop-ga: General aviation cockpit with nose cowling & visible spinning nose propeller blur
 */
export function buildInteractiveCockpit(spec: AircraftSpec, maxAnisotropy: number): InteractiveCockpitRig {
  const root = new THREE.Group();
  root.name = 'cockpit-3d';

  const layout = spec.cockpitLayout;
  const isFighter = layout === 'fighter-hud';
  const isGaProp = layout === 'prop-ga';
  const isAirliner = !isFighter && !isGaProp;

  // Calibrated eye alignment relative to cockpit root so pilot looks cleanly over glareshield onto runway
  const cameraEyeOffset: [number, number, number] = isFighter
    ? [0.0, 0.24, -0.06]
    : isGaProp
      ? [-0.22, 0.21, -0.1]
      : [-0.36, 0.22, -0.1];
  const cameraPitchOffsetRad = isFighter ? -0.065 : -0.085;

  const interactables: THREE.Object3D[] = [];
  const disposableTextures: THREE.Texture[] = [];

  // Cockpit Materials
  const panelColor = isFighter
    ? '#1a202c'
    : isGaProp
      ? '#374151'
      : spec.manufacturer === 'Airbus'
        ? '#334155'
        : '#262b33';
  const panelMat = new THREE.MeshStandardMaterial({
    color: panelColor,
    roughness: 0.74,
    metalness: 0.18,
  });
  const glareMat = new THREE.MeshStandardMaterial({
    color: '#0f141c',
    roughness: 0.86,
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

  // 1. Flight Deck Shell tailored to CockpitLayout
  const panelWidth = isFighter ? 1.62 : isGaProp ? 1.85 : 2.68;
  const mainPanel = new THREE.Mesh(new THREE.BoxGeometry(panelWidth, 0.68, 0.16), panelMat);
  mainPanel.position.set(0, -0.41, -1.18);
  mainPanel.rotation.x = -0.18;
  root.add(mainPanel);

  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(panelWidth + 0.08, 0.1, 0.44), glareMat);
  glareShield.position.set(0, -0.07, -1.12);
  root.add(glareShield);

  const halfWall = isFighter ? 0.78 : isGaProp ? 0.88 : 1.24;
  const leftSideWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 1.8), panelMat);
  leftSideWall.position.set(-halfWall, -0.54, -0.55);
  root.add(leftSideWall);

  const rightSideWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 1.8), panelMat);
  rightSideWall.position.set(halfWall, -0.54, -0.55);
  root.add(rightSideWall);

  const leftConsole = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 1.3), glareMat);
  leftConsole.position.set(-halfWall + 0.2, -0.78, -0.66);
  root.add(leftConsole);

  if (isFighter) {
    const rightConsole = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 1.3), glareMat);
    rightConsole.position.set(halfWall - 0.2, -0.78, -0.66);
    root.add(rightConsole);
  }

  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(halfWall * 2 + 0.1, 0.1, 1.9), glareMat);
  floorPan.position.set(0, -1.04, -0.55);
  root.add(floorPan);

  const pedestal = new THREE.Mesh(
    new THREE.BoxGeometry(isFighter ? 0.36 : 0.58, 0.46, 1.04),
    panelMat,
  );
  pedestal.position.set(isFighter ? 0 : 0.28, -0.8, -0.76);
  pedestal.rotation.x = -0.14;
  root.add(pedestal);

  // Windshield / Canopy Frame (Zero center obstruction for Fighter HUD & cleanly offset for Airliner Captain!)
  if (isFighter) {
    // Sleek panoramic bubble canopy bow arch — completely open center sightline!
    const canopyArch = new THREE.Mesh(
      new THREE.TorusGeometry(0.84, 0.036, 8, 28, Math.PI),
      glareMat,
    );
    canopyArch.position.set(0, 0.05, -0.86);
    root.add(canopyArch);

    // Subtle tinted nose radome edge visible far below HUD
    const noseTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 1.6, 8),
      new THREE.MeshStandardMaterial({ color: spec.liveryPrimary, roughness: 0.48, metalness: 0.42 }),
    );
    noseTip.rotation.x = -Math.PI / 2;
    noseTip.position.set(0, -0.34, -2.2);
    root.add(noseTip);
  } else {
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.96, 0.09), glareMat);
    leftPillar.position.set(-halfWall + 0.06, 0.41, -1.04);
    leftPillar.rotation.z = -0.14;
    root.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.96, 0.09), glareMat);
    rightPillar.position.set(halfWall - 0.06, 0.41, -1.04);
    rightPillar.rotation.z = 0.14;
    root.add(rightPillar);

    // Center windshield divider sits at x = +0.26 (well right of Captain eye at x = -0.36, never blocks runway!)
    if (isAirliner) {
      const centerPost = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.92, 0.075), glareMat);
      centerPost.position.set(0.26, 0.41, -1.08);
      root.add(centerPost);
    }

    const overheadBrow = new THREE.Mesh(new THREE.BoxGeometry(panelWidth + 0.04, 0.14, 0.52), glareMat);
    overheadBrow.position.set(0, 0.88, -0.92);
    root.add(overheadBrow);
  }

  // Visible nose cowling + spinning nose propeller disc for single-engine GA aircraft (Cessna 172)
  let nosePropSpinner: THREE.Group | null = null;
  if (isGaProp) {
    const cowl = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.34, 1.15),
      new THREE.MeshStandardMaterial({ color: spec.liveryPrimary, roughness: 0.4, metalness: 0.2 }),
    );
    cowl.position.set(0, -0.26, -1.78);
    root.add(cowl);

    nosePropSpinner = new THREE.Group();
    nosePropSpinner.position.set(0, -0.2, -2.42);
    const propBlurDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.86, 24),
      new THREE.MeshBasicMaterial({
        color: 0x1e293b,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    nosePropSpinner.add(propBlurDisc);
    const propBlade = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 0.065, 0.02),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.55 }),
    );
    nosePropSpinner.add(propBlade);
    root.add(nosePropSpinner);
  }

  // 2. Fighter 3D Glass HUD Combiner (Translucent Green Holographic Avionics projected over windshield)
  let hudCanvas: HTMLCanvasElement | null = null;
  let hudCtx: CanvasRenderingContext2D | null = null;
  let hudTex: THREE.CanvasTexture | null = null;

  if (isFighter) {
    hudCanvas = document.createElement('canvas');
    hudCanvas.width = 512;
    hudCanvas.height = 512;
    hudCtx = hudCanvas.getContext('2d')!;
    hudTex = new THREE.CanvasTexture(hudCanvas);
    hudTex.colorSpace = THREE.SRGBColorSpace;
    disposableTextures.push(hudTex);

    const hudGroup = new THREE.Group();
    hudGroup.position.set(0, 0.2, -0.96);

    // Side combiner struts
    for (const sx of [-0.21, 0.21]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.38, 0.025), bezelMat);
      strut.position.set(sx, 0, 0);
      strut.rotation.x = 0.22;
      hudGroup.add(strut);
    }

    // Subtle green-tinted glass combiner backing
    const glassBack = new THREE.Mesh(
      new THREE.PlaneGeometry(0.41, 0.38),
      new THREE.MeshBasicMaterial({
        color: 0x052e16,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    );
    glassBack.rotation.x = 0.22;
    glassBack.renderOrder = 5;
    hudGroup.add(glassBack);

    // Glowing holographic HUD overlay plane (crisp day & night)
    const hudOverlay = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.37),
      new THREE.MeshBasicMaterial({
        map: hudTex,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    hudOverlay.rotation.x = 0.22;
    hudOverlay.position.z = 0.005;
    hudOverlay.renderOrder = 6;
    hudGroup.add(hudOverlay);

    root.add(hudGroup);
  }

  // 3. Avionics Suite Architecture: Analog Steam Gauges vs Hybrid EFIS+Analog vs Full Glass Cockpit
  const avionicsStyle = getAircraftAvionicsStyle(spec);
  const hasFlightEngineer = hasAircraftFlightEngineer(spec);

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

  const buildScreen = (tex: THREE.CanvasTexture, x: number, y: number, size = 0.38) => {
    const grp = new THREE.Group();
    grp.position.set(x, y, -1.09);
    grp.rotation.x = -0.18;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(size + 0.035, size + 0.035, 0.03), bezelMat);
    grp.add(frame);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    screen.position.z = 0.017;
    grp.add(screen);
    root.add(grp);
  };

  if (avionicsStyle === 'glass') {
    if (isFighter) {
      buildScreen(pfdTex, -0.26, -0.35, 0.36);
      buildScreen(ndTex, 0.26, -0.35, 0.36);
    } else {
      // Modern Full Glass Cockpit: Wide Captain PFD + ND + Center/FO MFD
      buildScreen(pfdTex, -0.58, -0.35, 0.4);
      buildScreen(ndTex, -0.12, -0.35, 0.4);
      buildScreen(ndTex, 0.56, -0.35, 0.34);
    }
  } else if (avionicsStyle === 'hybrid') {
    // Hybrid Cockpit (B747, B767, ATR72, C130): Classic EFIS PFD + ND paired with large central analog dials
    buildScreen(pfdTex, -0.6, -0.36, 0.33);
    buildScreen(ndTex, -0.22, -0.36, 0.33);
  } else {
    // Pure Analog Steam-Gauge Cockpit (C172, Concorde, SR-71): NO glass PFD in front of pilot!
    // Only a compact classic CRT radar/weather scope tucked far right on supersonic Concorde/SR-71
    if (!isGaProp) {
      buildScreen(ndTex, isFighter ? 0.42 : 0.62, -0.4, isFighter ? 0.22 : 0.25);
    }
  }

  // 4. Physical 3D Analog Steam Gauges (Prominent primary 6-pack for Analog, Center Cluster for Hybrid, Compact Standby for Glass)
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

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.01, 10, 24), bezelMat);
    bezel.position.z = 0.012;
    grp.add(bezel);

    const face = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.96, 24),
      new THREE.MeshBasicMaterial({ map: dialTex }),
    );
    face.position.z = 0.004;
    grp.add(face);

    const needlePivot = new THREE.Group();
    needlePivot.position.z = 0.014;
    const needleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, radius * 0.78, 0.005),
      new THREE.MeshBasicMaterial({ color: needleColor }),
    );
    needleMesh.position.y = radius * 0.34;
    needlePivot.add(needleMesh);
    grp.add(needlePivot);

    let secondaryPivot: THREE.Group | null = null;
    if (dualNeedle) {
      secondaryPivot = new THREE.Group();
      secondaryPivot.position.z = 0.011;
      const shortMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.011, radius * 0.52, 0.005),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      );
      shortMesh.position.y = radius * 0.22;
      secondaryPivot.add(shortMesh);
      grp.add(secondaryPivot);
    }

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.012, 10), chromeMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.016;
    grp.add(cap);

    root.add(grp);
    return { grp, face, needlePivot, secondaryPivot };
  };

  const isAnalog = avionicsStyle === 'analog';
  const isHybrid = avionicsStyle === 'hybrid';
  const gaugeScale = isAnalog
    ? (isFighter ? 0.088 : 0.106)
    : isHybrid
      ? 0.098
      : isFighter
        ? 0.064
        : 0.072;
  const gBaseX = isAnalog
    ? (isFighter ? -0.34 : -0.58)
    : isHybrid
      ? 0.14
      : isFighter
        ? 0.58
        : 0.14;
  const gColStep = isAnalog
    ? (isFighter ? 0.2 : 0.24)
    : isHybrid
      ? 0.23
      : isFighter
        ? 0.15
        : 0.17;
  const gTopY = isAnalog ? -0.23 : -0.26;
  const gBotY = isAnalog ? -0.47 : -0.46;

  const maxAsi = spec.maxSpeedKt > 1400 ? 2000 : spec.maxSpeedKt > 900 ? 1400 : spec.maxSpeedKt < 220 ? 200 : 600;
  const asiTicks = Array.from({ length: 13 }, (_, i) => ({
    angleDeg: i * 28,
    major: i % 2 === 0,
    label: i % 2 === 0 ? String(Math.round((i / 12) * maxAsi)) : undefined,
    color: i >= 10 ? '#ef4444' : undefined,
  }));
  const asiDynamic = makeDynamicRollingDial('IAS KT', asiTicks, 'ias_1');
  const asiGauge = build3DGauge(gBaseX, gTopY, gaugeScale, asiDynamic.tex, 0x38bdf8);

  const attGyro = makeDynamicAttitudeGyro();
  attGyro.tex.anisotropy = maxAnisotropy;
  disposableTextures.push(attGyro.tex);
  const attGroup = new THREE.Group();
  attGroup.position.set(isFighter && !isAnalog ? -0.58 : gBaseX + gColStep, gTopY, -1.085);
  attGroup.rotation.x = -0.18;
  attGroup.add(new THREE.Mesh(new THREE.TorusGeometry(gaugeScale, 0.01, 10, 24), bezelMat));
  const attHorizon = new THREE.Mesh(
    new THREE.CircleGeometry(gaugeScale * 0.94, 28),
    new THREE.MeshBasicMaterial({ map: attGyro.tex }),
  );
  attHorizon.position.z = 0.005;
  attGroup.add(attHorizon);
  root.add(attGroup);

  const altTicks = Array.from({ length: 10 }, (_, i) => ({
    angleDeg: i * 36,
    major: true,
    label: String(i),
  }));
  const altDynamic = makeDynamicRollingDial('ALT FT', altTicks, 'altimeter_20');
  const altGauge = build3DGauge(
    isFighter && !isAnalog ? 0.58 : gBaseX + gColStep * 2,
    isFighter && !isAnalog ? -0.44 : gTopY,
    gaugeScale,
    altDynamic.tex,
    0xf8fafc,
    true,
  );

  const hsiTex = makeCompassCardTexture();
  hsiTex.anisotropy = maxAnisotropy;
  disposableTextures.push(hsiTex);
  const hsiGroup = new THREE.Group();
  hsiGroup.position.set(isFighter && !isAnalog ? -0.58 : gBaseX, gBotY, -1.085);
  hsiGroup.rotation.x = -0.18;
  hsiGroup.add(new THREE.Mesh(new THREE.TorusGeometry(gaugeScale, 0.01, 10, 24), bezelMat));
  const hsiCard = new THREE.Mesh(
    new THREE.CircleGeometry(gaugeScale * 0.95, 24),
    new THREE.MeshBasicMaterial({ map: hsiTex }),
  );
  hsiCard.position.z = 0.005;
  hsiGroup.add(hsiCard);
  const hsiLubber = new THREE.Mesh(
    new THREE.ConeGeometry(0.01, 0.022, 3),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
  );
  hsiLubber.rotation.z = Math.PI;
  hsiLubber.position.set(0, gaugeScale * 0.88, 0.016);
  hsiGroup.add(hsiLubber);
  root.add(hsiGroup);

  const vsiTicks = [
    { angleDeg: 270, major: true, label: '0' },
    { angleDeg: 315, major: true, label: '+2' },
    { angleDeg: 0, major: true, label: '+4' },
    { angleDeg: 225, major: true, label: '-2' },
    { angleDeg: 180, major: true, label: '-4', color: '#ef4444' },
  ];
  const vsiGauge = build3DGauge(
    isFighter && !isAnalog ? -0.09 : gBaseX + gColStep,
    isFighter && !isAnalog ? -0.61 : gBotY,
    isFighter && !isAnalog ? 0.062 : gaugeScale,
    makeDialTexture('VSI', vsiTicks),
    0x22c55e,
  );

  const n1Ticks = Array.from({ length: 11 }, (_, i) => ({
    angleDeg: 210 + i * 24,
    major: i % 2 === 0,
    label: i % 2 === 0 ? String(i * 10) : undefined,
    color: i >= 9 ? '#f59e0b' : undefined,
  }));
  const n1Gauge = build3DGauge(
    isFighter && !isAnalog ? 0.09 : gBaseX + gColStep * 2,
    isFighter && !isAnalog ? -0.61 : gBotY,
    isFighter && !isAnalog ? 0.062 : gaugeScale,
    makeDialTexture(spec.hasPropellers ? 'RPM %' : 'ENG N1%', n1Ticks),
    0xf59e0b,
  );

  // Smooth Rolling-Digit Machmeter (step = 0.001) & Radio Altimeter (step = 1) on Analog & Hybrid cockpits
  let analogMachGauge: ReturnType<typeof build3DGauge> | null = null;
  let machDynamic: ReturnType<typeof makeDynamicRollingDial> | null = null;
  let radioAltGauge: ReturnType<typeof build3DGauge> | null = null;
  let radioAltDynamic: ReturnType<typeof makeDynamicRollingDial> | null = null;
  if (isAnalog || isHybrid) {
    const machMax = spec.maxMach > 1.5 ? Math.ceil(spec.maxMach) : 1;
    const machTicks = Array.from({ length: 9 }, (_, i) => ({
      angleDeg: 210 + i * 30,
      major: i % 2 === 0,
      label: i % 2 === 0 ? (machMax * (i / 8)).toFixed(1) : undefined,
      color: i >= 7 ? '#ef4444' : undefined,
    }));
    machDynamic = makeDynamicRollingDial('MACH', machTicks, 'mach_0001');
    analogMachGauge = build3DGauge(
      isAnalog ? gBaseX + gColStep * 3 : gBaseX + gColStep * 3 - 0.04,
      gTopY,
      gaugeScale * 0.92,
      machDynamic.tex,
      0xf43f5e,
    );

    const raTicks = [
      { angleDeg: 210, major: true, label: '0', color: '#22c55e' },
      { angleDeg: 240, major: true, label: '2', color: '#f59e0b' },
      { angleDeg: 270, major: true, label: '5' },
      { angleDeg: 315, major: true, label: '10' },
      { angleDeg: 0, major: true, label: '15' },
      { angleDeg: 45, major: true, label: '20' },
      { angleDeg: 90, major: true, label: '25' },
    ];
    radioAltDynamic = makeDynamicRollingDial('RAD ALT', raTicks, 'radio_alt_1');
    radioAltGauge = build3DGauge(
      isAnalog ? gBaseX + gColStep * 3 : gBaseX + gColStep * 3 - 0.04,
      gBotY,
      gaugeScale * 0.92,
      radioAltDynamic.tex,
      0x22c55e,
    );
  }

  // 5. Detailed Interactive 3D Control Stick / Yoke (10 distinct silhouettes per aircraft family!)
  const tagControl = (mesh: THREE.Mesh, id: CockpitControlId, label: string) => {
    mesh.userData.controlId = id;
    mesh.userData.label = label;
    interactables.push(mesh);
    return mesh;
  };
  const flightControlRig = buildDetailedFlightControl(
    spec,
    (mesh, label) => tagControl(mesh, 'stick', label),
    disposableTextures,
  );
  root.add(flightControlRig.mountGroup);
  const stickInteractiveMeshes = flightControlRig.interactiveMeshes;

  // 6. Interactive 3D Throttle Quadrant (Left HOTAS for fighters, center pedestal for airliners/GA)
  const throttlePivot = new THREE.Group();
  throttlePivot.position.set(isFighter ? -0.46 : 0.26, -0.6, -0.78);
  root.add(throttlePivot);

  const leverCount = Math.min(4, Math.max(1, spec.engines));
  const throttleMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < leverCount; i++) {
    const offsetX = (i - (leverCount - 1) / 2) * (leverCount === 4 ? 0.052 : 0.08);
    const arm = tagControl(
      new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.21, 8), chromeMat),
      'throttle',
      '3D Throttle Levers (Drag Up/Down)',
    );
    arm.position.set(offsetX, 0.105, 0);
    throttlePivot.add(arm);
    throttleMeshes.push(arm);

    const knob = tagControl(
      new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.048), gripMat),
      'throttle',
      '3D Throttle Levers (Drag Up/Down)',
    );
    knob.position.set(offsetX, 0.21, 0);
    throttlePivot.add(knob);
    throttleMeshes.push(knob);
  }

  // 7. Interactive 3D Cockpit Switches & Levers (Gear, Flaps, Spoiler, Autopilot, Brake)
  const gearPivot = new THREE.Group();
  gearPivot.position.set(isFighter ? -0.62 : isGaProp ? 0.64 : 0.88, -0.28, -1.07);
  root.add(gearPivot);
  const gearArm = tagControl(
    new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.1, 8), chromeMat),
    'gear',
    'Landing Gear Lever [G]',
  );
  gearArm.rotation.x = Math.PI / 2;
  gearArm.position.z = 0.05;
  gearPivot.add(gearArm);
  const gearWheelKnob = tagControl(
    new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.018, 12), chromeMat),
    'gear',
    'Landing Gear Lever [G]',
  );
  gearWheelKnob.rotation.z = Math.PI / 2;
  gearWheelKnob.position.z = 0.1;
  gearPivot.add(gearWheelKnob);

  const gearLedMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const gearLed = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.018, 0.01), gearLedMat);
  gearLed.position.set(isFighter ? -0.62 : isGaProp ? 0.64 : 0.88, -0.18, -1.07);
  root.add(gearLed);

  const flapsPivot = new THREE.Group();
  flapsPivot.position.set(isFighter ? -0.52 : 0.49, -0.6, -0.62);
  root.add(flapsPivot);
  const flapsHandle = tagControl(
    new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.13, 0.024), chromeMat),
    'flaps',
    'Flaps Lever [F/V]',
  );
  flapsHandle.position.y = 0.065;
  flapsPivot.add(flapsHandle);

  const spoilerPivot = new THREE.Group();
  spoilerPivot.position.set(isFighter ? -0.34 : 0.09, -0.6, -0.62);
  root.add(spoilerPivot);
  const spoilerHandle = tagControl(
    new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.011, 0.13, 8), gripMat),
    'spoiler',
    'Speedbrake / Spoiler [B]',
  );
  spoilerHandle.position.y = 0.065;
  spoilerPivot.add(spoilerHandle);

  const apMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
  const apButton = tagControl(
    new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.04, 0.028), apMat),
    'autopilot',
    'Autopilot Master [Z]',
  );
  apButton.position.set(isFighter ? 0 : -0.05, -0.07, -0.92);
  root.add(apButton);

  const brkMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.3 });
  const brkHandle = tagControl(
    new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.026, 0.026), brkMat),
    'brake',
    'Parking Brake [Space]',
  );
  brkHandle.position.set(isFighter ? 0 : 0.28, -0.58, -0.45);
  root.add(brkHandle);

  // 7b. Realistic 3D Glareshield MCP / FCU Strip + Clickable Baro STD/QNH Knob + Master Warning/Caution
  const mcpCanvas = document.createElement('canvas');
  mcpCanvas.width = 768;
  mcpCanvas.height = 96;
  const mcpCtx = mcpCanvas.getContext('2d')!;
  const mcpTex = new THREE.CanvasTexture(mcpCanvas);
  mcpTex.colorSpace = THREE.SRGBColorSpace;
  mcpTex.anisotropy = maxAnisotropy;
  disposableTextures.push(mcpTex);

  const mcpFace = new THREE.Mesh(
    new THREE.PlaneGeometry(isFighter ? 0.96 : 1.48, 0.088),
    new THREE.MeshBasicMaterial({ map: mcpTex }),
  );
  mcpFace.position.set(isFighter ? 0 : 0.04, -0.07, -0.896);
  root.add(mcpFace);

  const baroKnob = tagControl(
    new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.026, 14), chromeMat),
    'baroStd',
    'Barometric Reference Knob (Click STD / QNH)',
  );
  baroKnob.rotation.x = Math.PI / 2;
  baroKnob.position.set(isFighter ? -0.45 : -0.68, -0.07, -0.885);
  root.add(baroKnob);

  const masterWarnMat = new THREE.MeshBasicMaterial({ color: 0x3b1212 });
  const masterWarnLamp = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.026, 0.014), masterWarnMat);
  masterWarnLamp.position.set(isFighter ? -0.32 : -0.78, -0.068, -0.89);
  root.add(masterWarnLamp);

  const masterCautMat = new THREE.MeshBasicMaterial({ color: 0x3b2c0c });
  const masterCautLamp = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.026, 0.014), masterCautMat);
  masterCautLamp.position.set(isFighter ? -0.27 : -0.73, -0.068, -0.89);
  root.add(masterCautLamp);

  // 7c. Center EICAS / ECAM System Display (Live OAT/TAT, BARO, CABIN ALT, ΔP PSI, OUTFLOW %, HULL/DMG)
  const eicasCanvas = document.createElement('canvas');
  eicasCanvas.width = 384;
  eicasCanvas.height = 384;
  const eicasCtx = eicasCanvas.getContext('2d')!;
  const eicasTex = new THREE.CanvasTexture(eicasCanvas);
  eicasTex.colorSpace = THREE.SRGBColorSpace;
  eicasTex.anisotropy = maxAnisotropy;
  disposableTextures.push(eicasTex);

  if (!isGaProp) {
    const eicasSize = isFighter ? 0.24 : 0.34;
    const eicasX = isFighter ? 0 : 0.28;
    const eicasY = isFighter ? -0.58 : -0.36;
    const eicasZ = isFighter ? -1.04 : -1.088;
    const eicasGrp = new THREE.Group();
    eicasGrp.position.set(eicasX, eicasY, eicasZ);
    eicasGrp.rotation.x = -0.18;
    eicasGrp.add(new THREE.Mesh(new THREE.BoxGeometry(eicasSize + 0.03, eicasSize + 0.03, 0.028), bezelMat));
    const eicasPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(eicasSize, eicasSize),
      new THREE.MeshBasicMaterial({ map: eicasTex }),
    );
    eicasPlane.position.z = 0.016;
    eicasGrp.add(eicasPlane);
    root.add(eicasGrp);
  }

  // 7d. Realistic 3D Overhead Panel (OVHD) — Visible when looking UP with free look-around!
  let ovhdPressModeLedMat: THREE.MeshBasicMaterial | null = null;
  let ovhdPacksLedMat: THREE.MeshBasicMaterial | null = null;
  let ovhdReliefLedMat: THREE.MeshBasicMaterial | null = null;
  let ovhdGpuLedMat: THREE.MeshBasicMaterial | null = null;
  let ovhdBatLedMat: THREE.MeshBasicMaterial | null = null;
  let ovhdApuLedMat: THREE.MeshBasicMaterial | null = null;
  let ovhdEngLedMat: THREE.MeshBasicMaterial | null = null;

  if (!isFighter) {
    const ovhdGroup = new THREE.Group();
    ovhdGroup.name = 'overhead-panel';
    ovhdGroup.position.set(0.05, 0.82, -0.54);
    ovhdGroup.rotation.x = 0.56; // angled downward toward pilots

    const ovhdShell = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.72, 0.09), panelMat);
    ovhdGroup.add(ovhdShell);

    const ovhdC = document.createElement('canvas');
    ovhdC.width = 768;
    ovhdC.height = 384;
    const octx = ovhdC.getContext('2d')!;
    octx.fillStyle = '#18202c';
    octx.fillRect(0, 0, 768, 384);
    octx.strokeStyle = '#64748b';
    octx.lineWidth = 3;
    octx.strokeRect(14, 14, 740, 170);
    octx.strokeRect(14, 198, 740, 170);
    octx.fillStyle = '#e2e8f0';
    octx.font = 'bold 20px monospace';
    octx.textAlign = 'center';
    octx.fillText('CABIN PRESSURIZATION & AIR CONDITIONING', 384, 42);
    octx.fillText('ELECTRICAL POWER & ENGINE START BUS', 384, 226);
    octx.font = 'bold 16px monospace';
    octx.fillStyle = '#94a3b8';
    const topLabels = ['MODE AUTO/MAN', 'BLEED PACKS', 'OUTFLOW -', 'OUTFLOW +', 'RELIEF OVRD'];
    topLabels.forEach((lbl, idx) => octx.fillText(lbl, 94 + idx * 145, 162));
    const botLabels = ['EXT GPU', 'BATTERY', 'APU GEN', 'ENG START'];
    botLabels.forEach((lbl, idx) => octx.fillText(lbl, 130 + idx * 170, 346));

    const ovhdTex = new THREE.CanvasTexture(ovhdC);
    ovhdTex.colorSpace = THREE.SRGBColorSpace;
    ovhdTex.anisotropy = maxAnisotropy;
    disposableTextures.push(ovhdTex);
    const ovhdFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.68),
      new THREE.MeshBasicMaterial({ map: ovhdTex }),
    );
    ovhdFace.position.z = 0.047;
    ovhdGroup.add(ovhdFace);

    const addOvhdBtn = (
      id: CockpitControlId,
      label: string,
      x: number,
      y: number,
      assignLed?: (m: THREE.MeshBasicMaterial) => void,
    ) => {
      const btn = tagControl(
        new THREE.Mesh(
          new THREE.BoxGeometry(0.11, 0.075, 0.032),
          new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.5 }),
        ),
        id,
        label,
      );
      btn.position.set(x, y, 0.056);
      ovhdGroup.add(btn);

      if (assignLed) {
        const lm = new THREE.MeshBasicMaterial({ color: 0x22c55e });
        assignLed(lm);
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.022, 0.012), lm);
        led.position.set(x, y + 0.056, 0.052);
        ovhdGroup.add(led);
      }
    };

    // Row 1: Cabin Pressurization Interactive Switches
    addOvhdBtn('pressMode', 'Pressurization AUTO / MAN', -0.56, 0.12, (m) => { ovhdPressModeLedMat = m; });
    addOvhdBtn('packs', 'Bleed Air Packs ON / OFF', -0.28, 0.12, (m) => { ovhdPacksLedMat = m; });
    addOvhdBtn('outflowClose', 'Outflow Valve CLOSE (-15%)', 0.0, 0.12);
    addOvhdBtn('outflowOpen', 'Outflow Valve OPEN (+15%)', 0.28, 0.12);
    addOvhdBtn('reliefOverride', 'Safety Relief Valve OVERRIDE', 0.56, 0.12, (m) => { ovhdReliefLedMat = m; });

    // Row 2: Electrical & Engine Start Switches
    addOvhdBtn('gpu', 'External GPU Power', -0.49, -0.18, (m) => { ovhdGpuLedMat = m; });
    addOvhdBtn('battery', 'Battery Master', -0.16, -0.18, (m) => { ovhdBatLedMat = m; });
    addOvhdBtn('apu', 'APU Bleed / Gen', 0.17, -0.18, (m) => { ovhdApuLedMat = m; });
    addOvhdBtn('engStart', 'Start Engines', 0.5, -0.18, (m) => { ovhdEngLedMat = m; });

    root.add(ovhdGroup);
  }

  // 7e. Full 360° Flight Deck Realism: Side Window Frames, Co-Pilot Seat, Trim Wheels & Rear Bulkhead
  const trimWheels: THREE.Mesh[] = [];
  if (isAirliner || isGaProp) {
    // Side window pillars & sills (left & right) so looking sideways frames the wings/terrain realistically
    for (const side of [-1, 1]) {
      const sideSill = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 1.48), glareMat);
      sideSill.position.set(side * (halfWall - 0.04), -0.04, -0.32);
      root.add(sideSill);

      const aftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.02, 0.12), glareMat);
      aftPillar.position.set(side * (halfWall - 0.04), 0.42, 0.36);
      root.add(aftPillar);

      const upperFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.46), glareMat);
      upperFrame.position.set(side * (halfWall - 0.04), 0.88, -0.32);
      root.add(upperFrame);
    }

    // Ceiling liner & Rear Cockpit Bulkhead with Reinforced Cockpit Door (so looking behind looks authentic!)
    const ceilingLiner = new THREE.Mesh(new THREE.BoxGeometry(halfWall * 2 + 0.12, 0.08, 1.5), panelMat);
    ceilingLiner.position.set(0, 0.96, 0.25);
    root.add(ceilingLiner);

    const rearWall = new THREE.Mesh(new THREE.BoxGeometry(halfWall * 2 + 0.12, 2.05, 0.1), panelMat);
    rearWall.position.set(0, -0.02, 1.05);
    root.add(rearWall);

    const cockpitDoor = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.72, 0.05), bezelMat);
    cockpitDoor.position.set(0, -0.14, 0.99);
    root.add(cockpitDoor);

    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.04), chromeMat);
    doorHandle.position.set(0.24, -0.18, 0.95);
    root.add(doorHandle);

    // First Officer Seat (visible when looking right!)
    const seatFabricMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.9, metalness: 0.05 });
    const foSeatGroup = new THREE.Group();
    foSeatGroup.position.set(isAirliner ? 0.62 : 0.34, -0.62, 0.08);
    const foCushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.48), seatFabricMat);
    foSeatGroup.add(foCushion);
    const foBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.68, 0.1), seatFabricMat);
    foBack.position.set(0, 0.34, 0.22);
    foBack.rotation.x = -0.1;
    foSeatGroup.add(foBack);
    const foHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.09), glareMat);
    foHeadrest.position.set(0, 0.72, 0.26);
    foSeatGroup.add(foHeadrest);
    root.add(foSeatGroup);

    // Captain Seat Backrest (behind camera eye so looking over shoulder shows seat headrest!)
    const cptBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.64, 0.09), seatFabricMat);
    cptBack.position.set(cameraEyeOffset[0], -0.34, 0.34);
    cptBack.rotation.x = -0.1;
    root.add(cptBack);

    // Dual Pedestal Pitch Trim Wheels (signature Boeing/Airbus tactile detail!)
    const trimWheelMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.6, metalness: 0.25 });
    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.032, 18), trimWheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(0.28 + side * 0.31, -0.74, -0.74);
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.038, 0.3, 0.025),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc }),
      );
      wheel.add(stripe);
      root.add(wheel);
      trimWheels.push(wheel);
    }

    // Center Pedestal Radio / Transponder / FMC Keypad Placard
    const radC = document.createElement('canvas');
    radC.width = 256;
    radC.height = 256;
    const rctx = radC.getContext('2d')!;
    rctx.fillStyle = '#111827';
    rctx.fillRect(0, 0, 256, 256);
    rctx.strokeStyle = '#334155';
    rctx.lineWidth = 4;
    rctx.strokeRect(6, 6, 244, 114);
    rctx.strokeRect(6, 132, 244, 118);
    rctx.fillStyle = '#f59e0b';
    rctx.font = 'bold 20px monospace';
    rctx.fillText('VHF1  118.300', 18, 42);
    rctx.fillText('VHF2  121.900', 18, 72);
    rctx.fillStyle = '#38bdf8';
    rctx.fillText('XPDR  2000 TA/RA', 18, 106);
    rctx.fillStyle = '#22c55e';
    rctx.font = 'bold 16px monospace';
    rctx.fillText('FMC / MCDU ACTIVE', 18, 164);
    rctx.fillStyle = '#94a3b8';
    rctx.fillText('NAV  PERF  RAD  PROG', 18, 198);
    rctx.fillText('TCAS  WX  BARO  PRESS', 18, 228);
    const radTex = new THREE.CanvasTexture(radC);
    radTex.colorSpace = THREE.SRGBColorSpace;
    disposableTextures.push(radTex);
    const radPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.44),
      new THREE.MeshBasicMaterial({ map: radTex }),
    );
    radPanel.rotation.x = -Math.PI / 2 - 0.14;
    radPanel.position.set(0.28, -0.562, -0.34);
    root.add(radPanel);
  }

  const panelLight = new THREE.PointLight(0x93c5fd, 1.35, 3.6);
  panelLight.position.set(0, 0.52, -0.45);
  root.add(panelLight);

  // ==================== 3D FLIGHT ENGINEER STATION (Concorde, B747, C-130) ====================
  const feEngineNeedles: THREE.Group[] = [];
  let feElecNeedle: THREE.Group | null = null;
  let feGpuLedMat: THREE.MeshBasicMaterial | null = null;
  let feBatLedMat: THREE.MeshBasicMaterial | null = null;
  let feApuLedMat: THREE.MeshBasicMaterial | null = null;
  let feEngLedMat: THREE.MeshBasicMaterial | null = null;

  const engineerEyeOffset: [number, number, number] = [0.14, 0.14, 0.28];
  const engineerLookTarget: [number, number, number] = [0.92, -0.14, 0.28];

  if (hasFlightEngineer) {
    const feGroup = new THREE.Group();
    feGroup.name = 'flight-engineer-station';
    // Mounted along right-aft cockpit bulkhead behind First Officer
    feGroup.position.set(0.92, -0.26, 0.28);
    feGroup.rotation.y = -Math.PI / 2;

    const feWall = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.78, 0.08), panelMat);
    feWall.position.set(0, 0.12, -0.04);
    feGroup.add(feWall);

    const feDesk = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.36), bezelMat);
    feDesk.position.set(0, -0.26, 0.14);
    feGroup.add(feDesk);

    const feLight = new THREE.PointLight(0xfde68a, 1.3, 2.2);
    feLight.position.set(0, 0.42, 0.42);
    feGroup.add(feLight);

    // 8 Physical 3D Flight Engineer Dials (ENG 1-4, ELEC V, HYD, FUEL TRIM, CABIN ALT)
    const feDialTitles = ['ENG 1 N1', 'ENG 2 N1', 'ENG 3 N1', 'ENG 4 N1', 'ELEC AC', 'HYD PSI', 'FUEL TRIM', 'CABIN'];
    for (let i = 0; i < 8; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const dx = -0.34 + col * 0.225;
      const dy = 0.28 - row * 0.22;
      const dialTex = makeDialTexture(feDialTitles[i], n1Ticks);
      dialTex.anisotropy = maxAnisotropy;
      disposableTextures.push(dialTex);

      const dg = new THREE.Group();
      dg.position.set(dx, dy, 0.01);
      dg.add(new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.008, 8, 20), bezelMat));
      const df = new THREE.Mesh(
        new THREE.CircleGeometry(0.07, 20),
        new THREE.MeshBasicMaterial({ map: dialTex }),
      );
      dg.add(df);
      const np = new THREE.Group();
      np.position.z = 0.01;
      const nm = new THREE.Mesh(
        new THREE.BoxGeometry(0.006, 0.056, 0.004),
        new THREE.MeshBasicMaterial({ color: i < 4 ? 0xf59e0b : 0x38bdf8 }),
      );
      nm.position.y = 0.024;
      np.add(nm);
      dg.add(np);
      feGroup.add(dg);
      if (i < 4) feEngineNeedles.push(np);
      else if (i === 4) feElecNeedle = np;
    }

    // 4 Interactive 3D Flight Engineer Power & Engine Start Switches (GPU, BAT, APU, ENG START)
    const feSwitchDefs: {
      id: CockpitControlId;
      label: string;
      x: number;
      assignLed: (m: THREE.MeshBasicMaterial) => void;
    }[] = [
      { id: 'gpu', label: 'CALL GPU (EXT PWR)', x: -0.34, assignLed: (m) => { feGpuLedMat = m; } },
      { id: 'battery', label: 'BATTERY MASTER', x: -0.11, assignLed: (m) => { feBatLedMat = m; } },
      { id: 'apu', label: 'APU BLEED / GEN', x: 0.12, assignLed: (m) => { feApuLedMat = m; } },
      { id: 'engStart', label: 'START ENGINES', x: 0.35, assignLed: (m) => { feEngLedMat = m; } },
    ];

    for (const sw of feSwitchDefs) {
      const ledMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
      sw.assignLed(ledMat);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.024, 0.014), ledMat);
      led.position.set(sw.x, -0.09, 0.01);
      feGroup.add(led);

      const btn = tagControl(
        new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.062, 0.032),
          new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35, metalness: 0.55 }),
        ),
        sw.id,
        sw.label,
      );
      btn.position.set(sw.x, -0.155, 0.016);
      feGroup.add(btn);
    }

    // Printed 3D Flight Engineer Switch Placard Strip
    const plC = document.createElement('canvas');
    plC.width = 512;
    plC.height = 64;
    const plCtx = plC.getContext('2d')!;
    plCtx.fillStyle = '#0f172a';
    plCtx.fillRect(0, 0, 512, 64);
    plCtx.strokeStyle = '#334155';
    plCtx.lineWidth = 3;
    plCtx.strokeRect(2, 2, 508, 60);
    plCtx.fillStyle = '#f8fafc';
    plCtx.font = 'bold 20px monospace';
    plCtx.textAlign = 'center';
    plCtx.textBaseline = 'middle';
    const plLabels = ['EXT GPU', 'BATTERY', 'APU GEN', 'ENG START'];
    plLabels.forEach((lbl, idx) => {
      plCtx.fillText(lbl, 68 + idx * 125, 33);
    });
    const plTex = new THREE.CanvasTexture(plC);
    plTex.colorSpace = THREE.SRGBColorSpace;
    plTex.anisotropy = maxAnisotropy;
    disposableTextures.push(plTex);
    const placard = new THREE.Mesh(
      new THREE.PlaneGeometry(0.94, 0.095),
      new THREE.MeshBasicMaterial({ map: plTex }),
    );
    placard.position.set(0.005, -0.225, 0.006);
    feGroup.add(placard);

    // Flight Engineer Seat Cushion & Backrest
    const feSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.08), bezelMat);
    feSeat.position.set(0, -0.22, 0.88);
    feGroup.add(feSeat);

    root.add(feGroup);
  }

  let lastScreenRedrawMs = 0;

  const drawFighterHud = (
    state: FlightState,
    input: FlightControlsInput,
    tcas: TcasAssessment,
    ils: IlsGuidance | null,
    unitSystem: UnitSystem,
  ) => {
    if (!hudCtx || !hudCanvas || !hudTex) return;
    const w = hudCanvas.width;
    const h = hudCanvas.height;
    hudCtx.clearRect(0, 0, w, h);
    if (!state.electricalPowerOn) {
      hudTex.needsUpdate = true;
      return;
    }

    const uLabels = getUnitLabels(unitSystem);
    const dispSpd = convertSpeedValue(state.iasKt, unitSystem);
    const dispAlt = Math.max(0, convertAltitudeValue(state.indicatedAltFt, unitSystem));
    const dispRa = Math.max(0, convertAltitudeValue(state.aglFt, unitSystem));

    hudCtx.strokeStyle = '#4ade80';
    hudCtx.fillStyle = '#4ade80';
    hudCtx.shadowColor = '#052e16';
    hudCtx.shadowBlur = 4;
    hudCtx.lineWidth = 3.0;

    // Top Heading Tape
    hudCtx.font = 'bold 22px monospace';
    hudCtx.textAlign = 'center';
    hudCtx.fillText(`${String(Math.round(state.headingDeg)).padStart(3, '0')}°`, w / 2, 46);
    hudCtx.strokeRect(w / 2 - 42, 20, 84, 34);
    hudCtx.beginPath();
    hudCtx.moveTo(96, 66);
    hudCtx.lineTo(w - 96, 66);
    hudCtx.stroke();

    // Pitch Ladder & Artificial Horizon
    hudCtx.save();
    hudCtx.beginPath();
    hudCtx.rect(112, 84, w - 224, h - 168);
    hudCtx.clip();
    hudCtx.translate(w / 2, h / 2);
    hudCtx.rotate(THREE.MathUtils.degToRad(-state.rollDeg));
    const pitchPx = state.pitchDeg * 6.5;

    // Horizon line (wide split bar)
    hudCtx.lineWidth = 3;
    hudCtx.beginPath();
    hudCtx.moveTo(-140, pitchPx);
    hudCtx.lineTo(-32, pitchPx);
    hudCtx.moveTo(32, pitchPx);
    hudCtx.lineTo(140, pitchPx);
    hudCtx.stroke();

    // Pitch rungs every 10 deg across full ±80° aerobatic envelope
    hudCtx.lineWidth = 2;
    hudCtx.font = 'bold 16px monospace';
    for (let deg = -80; deg <= 80; deg += 10) {
      if (deg === 0) continue;
      const y = pitchPx - deg * 6.5;
      if (y < -220 || y > 220) continue;
      if (deg < 0) hudCtx.setLineDash([8, 6]);
      else hudCtx.setLineDash([]);
      hudCtx.beginPath();
      hudCtx.moveTo(-58, y);
      hudCtx.lineTo(-22, y);
      hudCtx.moveTo(22, y);
      hudCtx.lineTo(58, y);
      hudCtx.stroke();
      hudCtx.setLineDash([]);
      hudCtx.fillText(String(Math.abs(deg)), 76, y + 5);
    }
    hudCtx.restore();

    // Flight Path Vector (center circle + wings)
    hudCtx.lineWidth = 2.8;
    hudCtx.beginPath();
    hudCtx.arc(w / 2, h / 2, 13, 0, Math.PI * 2);
    hudCtx.moveTo(w / 2 - 34, h / 2);
    hudCtx.lineTo(w / 2 - 13, h / 2);
    hudCtx.moveTo(w / 2 + 13, h / 2);
    hudCtx.lineTo(w / 2 + 34, h / 2);
    hudCtx.moveTo(w / 2, h / 2 - 13);
    hudCtx.lineTo(w / 2, h / 2 - 26);
    hudCtx.stroke();

    // Left Sliding Digital Airspeed + Mach readout
    const hudDrumOpts: RollingDrumVisualOptions = {
      bg: 'rgba(2,24,12,0.72)',
      fineBg: 'rgba(6,44,22,0.82)',
      border: '#4ade80',
      textColor: '#4ade80',
      fineColor: '#86efac',
      fontSizePx: 18,
      shading: false,
    };
    drawRollingDrumWindow(hudCtx, 14, h / 2 - 20, 96, 36, computeRollingDrumState(dispSpd, 'ias_1'), hudDrumOpts);
    drawRollingDrumWindow(hudCtx, 14, h / 2 + 24, 90, 26, computeRollingDrumState(state.mach, 'mach_0001'), {
      ...hudDrumOpts,
      fontSizePx: 14,
    });
    hudCtx.fillStyle = '#4ade80';
    hudCtx.font = 'bold 14px monospace';
    hudCtx.textAlign = 'left';
    hudCtx.fillText(uLabels.speed, 16, h / 2 - 26);
    hudCtx.fillText(`G ${state.gForce.toFixed(1)}`, 16, h / 2 + 70);
    if (spec.hasAfterburner && state.effectiveThrottle > 0.82) {
      hudCtx.fillStyle = '#fbbf24';
      hudCtx.fillText('A/B MAX', 16, h / 2 - 48);
      hudCtx.fillStyle = '#4ade80';
    }

    // Right Sliding Digital Altitude + Radio Altimeter (RA)
    drawRollingDrumWindow(hudCtx, w - 122, h / 2 - 20, 108, 36, computeRollingDrumState(dispAlt, 'altimeter_20'), hudDrumOpts);
    hudCtx.font = 'bold 14px monospace';
    hudCtx.textAlign = 'right';
    hudCtx.fillText(`ALT ${uLabels.altitude}`, w - 16, h / 2 - 26);
    if (state.aglFt <= 2500) {
      drawRollingDrumWindow(hudCtx, w - 114, h / 2 + 24, 98, 26, computeRollingDrumState(dispRa, 'radio_alt_1'), {
        ...hudDrumOpts,
        border: state.aglFt < 400 ? '#facc15' : '#4ade80',
        textColor: state.aglFt < 400 ? '#fde047' : '#4ade80',
        fontSizePx: 14,
      });
      hudCtx.fillText(`RA ${uLabels.altitude}`, w - 16, h / 2 + 68);
    } else {
      hudCtx.fillText(`AOA ${state.aoaDeg.toFixed(1)}°`, w - 16, h / 2 + 46);
    }

    // Bottom Mode / ILS / TCAS status
    hudCtx.textAlign = 'center';
    hudCtx.font = 'bold 18px monospace';
    const statusStr =
      tcas.highestLevel !== 'CLEAR'
        ? `TCAS ${tcas.advisoryText}`
        : input.ilsEnabled && ils
          ? `ILS LOC ${ils.locDots.toFixed(1)}  GS ${ils.gsDots.toFixed(1)}`
          : `${spec.shortName.toUpperCase()} · ${input.autopilot ? 'AP' : 'MAN'} · ${input.gearDown ? 'GEAR DN' : 'CLEAN'}`;
    hudCtx.fillText(statusStr, w / 2, h - 26);

    hudTex.needsUpdate = true;
  };

  const drawPfd = (
    state: FlightState,
    input: FlightControlsInput,
    tcas: TcasAssessment,
    ils: IlsGuidance | null,
    unitSystem: UnitSystem,
  ) => {
    const w = pfdCanvas.width;
    const h = pfdCanvas.height;
    pfdCtx.clearRect(0, 0, w, h);

    if (!state.electricalPowerOn) {
      pfdCtx.fillStyle = '#05080f';
      pfdCtx.fillRect(0, 0, w, h);
      pfdCtx.fillStyle = '#334155';
      pfdCtx.font = 'bold 16px monospace';
      pfdCtx.textAlign = 'center';
      pfdCtx.fillText('COLD & DARK — NO BUS PWR', w / 2, h / 2 - 12);
      pfdCtx.font = '13px monospace';
      pfdCtx.fillStyle = '#475569';
      pfdCtx.fillText('CALL GPU OR SWITCH BAT ON', w / 2, h / 2 + 16);
      pfdTex.needsUpdate = true;
      return;
    }

    pfdCtx.save();
    pfdCtx.beginPath();
    pfdCtx.rect(72, 42, 240, 260);
    pfdCtx.clip();

    pfdCtx.translate(192, 172);
    pfdCtx.rotate(THREE.MathUtils.degToRad(-state.rollDeg));
    const pitchPx = state.pitchDeg * 4.5;

    pfdCtx.fillStyle = '#0284c7';
    pfdCtx.fillRect(-320, -760 + pitchPx, 640, 760);
    pfdCtx.fillStyle = '#713f12';
    pfdCtx.fillRect(-320, pitchPx, 640, 760);

    pfdCtx.strokeStyle = '#ffffff';
    pfdCtx.lineWidth = 3;
    pfdCtx.beginPath();
    pfdCtx.moveTo(-260, pitchPx);
    pfdCtx.lineTo(260, pitchPx);
    pfdCtx.stroke();

    pfdCtx.strokeStyle = 'rgba(255,255,255,0.85)';
    pfdCtx.lineWidth = 2;
    pfdCtx.font = 'bold 13px monospace';
    pfdCtx.fillStyle = '#ffffff';
    for (let deg = -80; deg <= 80; deg += 10) {
      if (deg === 0) continue;
      const y = pitchPx - deg * 4.5;
      if (y < -200 || y > 200) continue;
      pfdCtx.beginPath();
      pfdCtx.moveTo(-36, y);
      pfdCtx.lineTo(36, y);
      pfdCtx.stroke();
      pfdCtx.fillText(String(Math.abs(deg)), 44, y + 4);
    }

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

    if (input.ilsEnabled && ils) {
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

    const uLabels = getUnitLabels(unitSystem);
    const dispIas = convertSpeedValue(state.iasKt, unitSystem);
    const dispAlt = Math.max(0, convertAltitudeValue(state.indicatedAltFt, unitSystem));
    const dispVs = convertVerticalSpeedValue(state.vsFpm, unitSystem);
    const dispRa = Math.max(0, convertAltitudeValue(state.aglFt, unitSystem));
    const effBaroHpa = state.baroStd ? 1013.25 : state.baroSettingHpa;
    const dispBaro = convertBaroPressureValue(effBaroHpa, unitSystem);
    const baroDrumMode = unitSystem === 'metric' ? 'baro_mb_1' : 'baro_inhg_001';

    // Radio Altimeter (RA) digital rolling readout at bottom-center of PFD attitude ball
    if (state.aglFt <= 2500) {
      const raLow = state.aglFt < 400;
      pfdCtx.fillStyle = '#020617';
      pfdCtx.fillRect(142, 240, 100, 32);
      pfdCtx.fillStyle = raLow ? '#f59e0b' : '#22c55e';
      pfdCtx.font = 'bold 11px monospace';
      pfdCtx.textAlign = 'left';
      pfdCtx.fillText('RA', 146, 259);
      drawRollingDrumWindow(pfdCtx, 164, 244, 72, 24, computeRollingDrumState(dispRa, 'radio_alt_1'), {
        bg: '#020617',
        fineBg: '#0b1322',
        border: raLow ? '#f59e0b' : '#22c55e',
        textColor: raLow ? '#fde047' : '#4ade80',
        fineColor: raLow ? '#fef08a' : '#86efac',
        fontSizePx: 14,
        shading: false,
      });
    }

    // LEFT SPEED TAPE (Sliding Vertical Scale + Rolling Digital IAS & Mach Boxes)
    pfdCtx.save();
    pfdCtx.fillStyle = '#0f172a';
    pfdCtx.fillRect(0, 42, 72, 260);
    pfdCtx.beginPath();
    pfdCtx.rect(0, 42, 72, 260);
    pfdCtx.clip();
    const spdStep = unitSystem === 'metric' ? 40 : 20;
    const pxPerSpd = 24 / spdStep;
    const minSpdTick = Math.max(0, Math.floor((dispIas - 120) / spdStep) * spdStep);
    pfdCtx.strokeStyle = '#94a3b8';
    pfdCtx.fillStyle = '#cbd5e1';
    pfdCtx.lineWidth = 1.5;
    pfdCtx.font = 'bold 11px monospace';
    pfdCtx.textAlign = 'right';
    for (let s = minSpdTick; s <= dispIas + 140; s += spdStep) {
      const ty = 172 - (s - dispIas) * pxPerSpd;
      if (ty < 46 || ty > 296) continue;
      pfdCtx.beginPath();
      pfdCtx.moveTo(60, ty);
      pfdCtx.lineTo(71, ty);
      pfdCtx.stroke();
      pfdCtx.fillText(String(s), 57, ty + 4);
    }
    pfdCtx.restore();

    // Sliding Digital IAS Box (step 1)
    drawRollingDrumWindow(pfdCtx, 2, 155, 68, 32, computeRollingDrumState(dispIas, 'ias_1'), {
      bg: '#020617',
      fineBg: '#0c182c',
      border: '#38bdf8',
      textColor: '#38bdf8',
      fineColor: '#bae6fd',
      fontSizePx: 16,
      shading: false,
    });
    // Sliding Digital Mach Box (step 0.001)
    drawRollingDrumWindow(pfdCtx, 3, 270, 66, 24, computeRollingDrumState(state.mach, 'mach_0001'), {
      bg: '#020617',
      fineBg: '#0f172a',
      border: '#475569',
      textColor: '#f8fafc',
      fineColor: '#fde047',
      fontSizePx: 12,
      shading: false,
    });
    pfdCtx.fillStyle = '#94a3b8';
    pfdCtx.font = 'bold 10px monospace';
    pfdCtx.textAlign = 'center';
    pfdCtx.fillText(uLabels.speed, 36, 56);
    pfdCtx.fillText('MACH', 36, 265);

    // RIGHT ALTITUDE TAPE (Sliding Vertical Scale + Rolling Digital ALT 20 & Baro inHg/mb Boxes)
    pfdCtx.save();
    pfdCtx.fillStyle = '#0f172a';
    pfdCtx.fillRect(310, 42, 74, 260);
    pfdCtx.beginPath();
    pfdCtx.rect(310, 42, 74, 260);
    pfdCtx.clip();
    const altStep = unitSystem === 'metric' ? 100 : 200;
    const pxPerAlt = 28 / altStep;
    const minAltTick = Math.max(0, Math.floor((dispAlt - altStep * 6) / altStep) * altStep);
    pfdCtx.strokeStyle = '#94a3b8';
    pfdCtx.fillStyle = '#cbd5e1';
    pfdCtx.lineWidth = 1.5;
    pfdCtx.font = 'bold 10px monospace';
    pfdCtx.textAlign = 'left';
    for (let a = minAltTick; a <= dispAlt + altStep * 6; a += altStep) {
      const ty = 172 - (a - dispAlt) * pxPerAlt;
      if (ty < 46 || ty > 296) continue;
      pfdCtx.beginPath();
      pfdCtx.moveTo(310, ty);
      pfdCtx.lineTo(319, ty);
      pfdCtx.stroke();
      pfdCtx.fillText(String(a), 322, ty + 3.5);
    }
    pfdCtx.restore();

    // Sliding Digital Altitude Box (step 20: 00/20/40/60/80)
    drawRollingDrumWindow(pfdCtx, 311, 155, 71, 32, computeRollingDrumState(dispAlt, 'altimeter_20'), {
      bg: '#020617',
      fineBg: '#0a1f16',
      border: '#22c55e',
      textColor: '#22c55e',
      fineColor: '#bbf7d0',
      fontSizePx: 14,
      shading: false,
    });
    // Vertical Speed
    pfdCtx.fillStyle = '#e2e8f0';
    pfdCtx.font = 'bold 11px monospace';
    pfdCtx.textAlign = 'center';
    const vsSign = dispVs >= 0 ? '+' : '';
    pfdCtx.fillText(
      `${vsSign}${unitSystem === 'metric' ? dispVs.toFixed(1) : Math.round(dispVs)}`,
      347,
      202,
    );
    pfdCtx.fillStyle = '#94a3b8';
    pfdCtx.font = 'bold 10px monospace';
    pfdCtx.fillText(uLabels.altitude, 347, 56);

    // Sliding Digital Barometer Box (inHg in Standard, mb in Metric!)
    pfdCtx.fillStyle = state.baroStd ? '#f59e0b' : '#38bdf8';
    pfdCtx.font = 'bold 10px monospace';
    pfdCtx.fillText(state.baroStd ? `STD ${uLabels.pressure}` : uLabels.pressure.toUpperCase(), 347, 265);
    drawRollingDrumWindow(pfdCtx, 313, 270, 68, 24, computeRollingDrumState(dispBaro, baroDrumMode), {
      bg: '#020617',
      fineBg: '#08182a',
      border: state.baroStd ? '#f59e0b' : '#38bdf8',
      textColor: state.baroStd ? '#fbbf24' : '#38bdf8',
      fineColor: state.baroStd ? '#fde68a' : '#bae6fd',
      fontSizePx: 12,
      shading: false,
    });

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

    if (!state.electricalPowerOn) {
      ndCtx.fillStyle = '#05080f';
      ndCtx.fillRect(0, 0, w, h);
      ndCtx.fillStyle = '#334155';
      ndCtx.font = 'bold 15px monospace';
      ndCtx.textAlign = 'center';
      ndCtx.fillText('ND OFFLINE · EXT PWR REQ', w / 2, h / 2);
      ndTex.needsUpdate = true;
      return;
    }

    const cx = w / 2;
    const cy = 225;
    const rMax = 148;

    ndCtx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ndCtx.lineWidth = 1.5;
    for (const rRing of [rMax * 0.35, rMax * 0.7, rMax]) {
      ndCtx.beginPath();
      ndCtx.arc(cx, cy, rRing, Math.PI, 0);
      ndCtx.stroke();
    }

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
    ndCtx.fillText('20 NM RANGE  ·  LIVE ONLINE PILOTS RADAR', cx, h - 18);

    ndTex.needsUpdate = true;
  };

  const drawMcpAndEicas = (
    state: FlightState,
    input: FlightControlsInput,
    conflict: ConflictZoneAssessment | null,
    unitSystem: UnitSystem,
  ) => {
    const uLabels = getUnitLabels(unitSystem);
    const effBaroHpa = state.baroStd ? 1013.25 : state.baroSettingHpa;
    const baroDispVal = convertBaroPressureValue(effBaroHpa, unitSystem);
    const baroStr = state.baroStd
      ? 'STD'
      : unitSystem === 'metric'
        ? `${Math.round(baroDispVal)}mb`
        : `${baroDispVal.toFixed(2)}"`;
    const staticBaroVal = convertBaroPressureValue(state.ambientPressureHpa, unitSystem);
    const staticBaroStr =
      unitSystem === 'metric'
        ? `${Math.round(staticBaroVal)} mb`
        : `${staticBaroVal.toFixed(2)} inHg`;
    const cabinAltVal = Math.round(convertAltitudeValue(state.cabinAltFt, unitSystem));

    // 1. Glareshield MCP / FCU Strip
    mcpCtx.fillStyle = '#090d16';
    mcpCtx.fillRect(0, 0, 768, 96);
    mcpCtx.strokeStyle = '#334155';
    mcpCtx.lineWidth = 3;
    mcpCtx.strokeRect(2, 2, 764, 92);
    if (!state.electricalPowerOn) {
      mcpTex.needsUpdate = true;
    } else {
      const cells = [
        { lbl: `BARO (${uLabels.pressure.toUpperCase()})`, val: baroStr, color: state.baroStd ? '#f59e0b' : '#38bdf8', x: 74 },
        { lbl: `IAS (${uLabels.speed})`, val: `${Math.round(convertSpeedValue(input.apTargetSpeedKt, unitSystem))}`, color: '#f59e0b', x: 214 },
        { lbl: 'HDG SEL', val: `${String(Math.round(input.apTargetHeadingDeg)).padStart(3, '0')}°`, color: '#f59e0b', x: 356 },
        { lbl: `ALT (${uLabels.altitude})`, val: `${Math.round(convertAltitudeValue(input.apTargetAltFt, unitSystem))}`, color: '#22c55e', x: 508 },
        { lbl: 'A/P  A/T  ILS', val: `${input.autopilot ? 'ON' : '--'} ${input.autothrottle ? 'ON' : '--'} ${input.ilsEnabled ? 'ON' : '--'}`, color: '#38bdf8', x: 668 },
      ];
      mcpCtx.textAlign = 'center';
      for (const c of cells) {
        mcpCtx.fillStyle = '#94a3b8';
        mcpCtx.font = 'bold 13px monospace';
        mcpCtx.fillText(c.lbl, c.x, 28);
        mcpCtx.fillStyle = '#020617';
        mcpCtx.fillRect(c.x - 62, 38, 124, 44);
        mcpCtx.fillStyle = c.color;
        mcpCtx.font = 'bold 22px monospace';
        mcpCtx.fillText(c.val, c.x, 68);
      }
      mcpTex.needsUpdate = true;
    }

    // 2. Center EICAS / ECAM (OAT, TAT, BARO, CABIN ALT in unitSystem, ΔP PSI, OUTFLOW %, HULL/DMG, RWR)
    eicasCtx.fillStyle = '#020617';
    eicasCtx.fillRect(0, 0, 384, 384);
    if (!state.electricalPowerOn) {
      eicasCtx.fillStyle = '#334155';
      eicasCtx.font = 'bold 16px monospace';
      eicasCtx.textAlign = 'center';
      eicasCtx.fillText('ECAM / EICAS DARK', 192, 192);
      eicasTex.needsUpdate = true;
      return;
    }

    eicasCtx.fillStyle = '#0f172a';
    eicasCtx.fillRect(0, 0, 384, 36);
    eicasCtx.fillStyle = '#38bdf8';
    eicasCtx.font = 'bold 15px monospace';
    eicasCtx.textAlign = 'left';
    eicasCtx.fillText(`EICAS · ${spec.shortName.toUpperCase()}`, 14, 23);
    eicasCtx.textAlign = 'right';
    eicasCtx.fillStyle = '#22c55e';
    eicasCtx.fillText(`N1 ${Math.round(state.engineN1Pct)}%`, 370, 23);

    // Row 1: OAT / TAT / AMBIENT BARO
    eicasCtx.textAlign = 'left';
    eicasCtx.fillStyle = '#94a3b8';
    eicasCtx.font = 'bold 13px monospace';
    eicasCtx.fillText('OAT', 16, 62);
    eicasCtx.fillText('TAT', 132, 62);
    eicasCtx.fillText('STATIC BARO', 242, 62);

    eicasCtx.font = 'bold 19px monospace';
    eicasCtx.fillStyle = state.oatC <= 0 ? '#38bdf8' : '#f8fafc';
    eicasCtx.fillText(`${state.oatC >= 0 ? '+' : ''}${state.oatC.toFixed(1)}°C`, 16, 88);
    eicasCtx.fillStyle = state.tatC > 85 ? '#f59e0b' : '#f8fafc';
    eicasCtx.fillText(`${state.tatC >= 0 ? '+' : ''}${state.tatC.toFixed(1)}°C`, 132, 88);
    eicasCtx.fillStyle = '#e2e8f0';
    eicasCtx.fillText(staticBaroStr, 242, 88);

    // Divider
    eicasCtx.strokeStyle = '#1e293b';
    eicasCtx.lineWidth = 2;
    eicasCtx.beginPath();
    eicasCtx.moveTo(12, 106);
    eicasCtx.lineTo(372, 106);
    eicasCtx.stroke();

    // Row 2: CABIN PRESSURIZATION & DIFFERENTIAL PRESSURE (ΔP PSI)
    eicasCtx.fillStyle = '#94a3b8';
    eicasCtx.font = 'bold 13px monospace';
    eicasCtx.fillText(`PRESS CTL [${input.pressMode ?? 'AUTO'}]`, 16, 128);
    eicasCtx.textAlign = 'right';
    eicasCtx.fillStyle = (input.packsOn ?? true) ? '#22c55e' : '#f59e0b';
    eicasCtx.fillText(`PACKS ${(input.packsOn ?? true) ? 'ON' : 'OFF'} · OUT ${Math.round(state.outflowValveEffectivePct)}%`, 370, 128);

    eicasCtx.textAlign = 'left';
    const diffColor =
      state.pressStatus === 'CRITICAL_OVERPRESS'
        ? '#ef4444'
        : state.pressStatus === 'HIGH_DIFF' || state.pressStatus === 'DECOMPRESS'
          ? '#f59e0b'
          : '#22c55e';
    eicasCtx.fillStyle = '#cbd5e1';
    eicasCtx.font = 'bold 14px monospace';
    eicasCtx.fillText(`CAB ALT ${cabinAltVal} ${uLabels.altitude}`, 16, 156);
    eicasCtx.textAlign = 'right';
    eicasCtx.fillStyle = diffColor;
    eicasCtx.font = 'bold 20px monospace';
    eicasCtx.fillText(`ΔP ${state.pressDiffPsi.toFixed(2)} PSI`, 370, 158);

    // ΔP Structural Gauge Bar (green operating -> amber relief -> red critical burst!)
    const barX = 16;
    const barY = 172;
    const barW = 352;
    const barH = 22;
    const maxScalePsi = Math.max(12, state.pressCriticalBurstPsi * 1.08);
    eicasCtx.fillStyle = '#0f172a';
    eicasCtx.fillRect(barX, barY, barW, barH);
    const fillFrac = Math.max(0, Math.min(1, state.pressDiffPsi / maxScalePsi));
    eicasCtx.fillStyle = diffColor;
    eicasCtx.fillRect(barX, barY, barW * fillFrac, barH);
    // Max Operating & Critical Burst markers
    if (state.pressMaxDiffPsi > 0) {
      const opX = barX + (state.pressMaxDiffPsi / maxScalePsi) * barW;
      const burstX = barX + (state.pressCriticalBurstPsi / maxScalePsi) * barW;
      eicasCtx.fillStyle = '#f59e0b';
      eicasCtx.fillRect(opX - 1.5, barY - 3, 3, barH + 6);
      eicasCtx.fillStyle = '#ef4444';
      eicasCtx.fillRect(burstX - 2, barY - 4, 4, barH + 8);
    }
    eicasCtx.fillStyle = '#94a3b8';
    eicasCtx.font = '11px monospace';
    eicasCtx.textAlign = 'left';
    eicasCtx.fillText(`MAX OP ${state.pressMaxDiffPsi.toFixed(1)} PSI`, 16, 212);
    eicasCtx.textAlign = 'right';
    eicasCtx.fillStyle = '#fca5a5';
    eicasCtx.fillText(`BURST ${state.pressCriticalBurstPsi.toFixed(1)} PSI`, 368, 212);

    // Divider 2
    eicasCtx.strokeStyle = '#1e293b';
    eicasCtx.beginPath();
    eicasCtx.moveTo(12, 226);
    eicasCtx.lineTo(372, 226);
    eicasCtx.stroke();

    // Row 3: AIRFRAME HULL INTEGRITY, ICING & WARZONE RWR ALERTS
    eicasCtx.textAlign = 'left';
    eicasCtx.font = 'bold 15px monospace';
    eicasCtx.fillStyle = state.hullIntegrityPct < 55 ? '#ef4444' : state.hullIntegrityPct < 95 ? '#f59e0b' : '#22c55e';
    eicasCtx.fillText(`HULL ${Math.round(state.hullIntegrityPct)}%`, 16, 254);
    eicasCtx.textAlign = 'right';
    eicasCtx.fillStyle = state.icingSeverity > 0.15 ? '#38bdf8' : '#64748b';
    eicasCtx.fillText(state.icingSeverity > 0.15 ? `ICING ${Math.round(state.icingSeverity * 100)}%` : 'ANTI-ICE NORM', 368, 254);

    // Active ECAM Caution / Warning Messages
    const msgs: { text: string; color: string }[] = [];
    if (state.pressStatus === 'CRITICAL_OVERPRESS') {
      msgs.push({ text: 'CABIN OVERPRESSURE — OPEN OUTFLOW!', color: '#ef4444' });
    } else if (state.pressStatus === 'HIGH_DIFF') {
      msgs.push({ text: 'HIGH CABIN DIFF PRESSURE', color: '#f59e0b' });
    } else if (state.pressStatus === 'DECOMPRESS') {
      msgs.push({ text: 'CABIN ALTITUDE HIGH — CHECK PACKS', color: '#f59e0b' });
    }
    if (Math.abs(state.damageRollBiasDegSec) > 0.5) {
      msgs.push({
        text: `WING DAMAGE ROLL BIAS (${state.damageRollBiasDegSec > 0 ? 'R' : 'L'} ${Math.abs(state.damageRollBiasDegSec).toFixed(1)}°/S)`,
        color: '#f59e0b',
      });
    }
    if (conflict && conflict.rwrState !== 'CLEAR') {
      msgs.push({
        text: conflict.rwrState === 'MISSILE_LAUNCH' ? 'RWR: SAM MISSILE LAUNCH!' : `RWR: ${conflict.rwrState} WARZONE`,
        color: conflict.rwrState === 'APPROACHING' ? '#f59e0b' : '#ef4444',
      });
    }
    if (msgs.length === 0) {
      msgs.push({ text: 'ALL AIRCRAFT SYSTEMS NORMAL', color: '#22c55e' });
    }
    eicasCtx.textAlign = 'left';
    eicasCtx.font = 'bold 14px monospace';
    msgs.slice(0, 4).forEach((m, idx) => {
      eicasCtx.fillStyle = m.color;
      eicasCtx.fillText(m.text, 16, 286 + idx * 24);
    });

    eicasTex.needsUpdate = true;
  };

  return {
    root,
    interactables,
    avionicsStyle,
    hasFlightEngineer,
    cameraEyeOffset,
    cameraPitchOffsetRad,
    engineerEyeOffset,
    engineerLookTarget,
    update(state, input, tcas, ils, flightPlan, lightsOn, timeSec, conflict = null, unitSystem = 'standard') {
      panelLight.intensity = !state.electricalPowerOn ? 0.35 : lightsOn ? 2.4 : 1.15;

      // Spin visible nose propeller on single-engine GA cockpit
      if (nosePropSpinner && state.enginesRunning) {
        nosePropSpinner.rotation.z += 0.35 + (state.engineN1Pct / 100) * 1.1;
      }

      // 1. Animate 3D Control Stick / Yoke (non-inverted pitch & right-handed roll!) & Pedestal Pitch Trim Wheels
      flightControlRig.updatePose(input.pitchInput, input.rollInput);
      for (let i = 0; i < trimWheels.length; i++) {
        trimWheels[i].rotation.x += input.pitchInput * 0.04;
      }

      // 2. Animate 3D Throttle Levers
      throttlePivot.rotation.x = THREE.MathUtils.lerp(
        throttlePivot.rotation.x,
        0.55 - state.effectiveThrottle * 1.1,
        0.2,
      );

      // 3. Animate 3D Switches, Levers, Overhead LEDs & Master Warning/Caution
      gearPivot.rotation.x = THREE.MathUtils.lerp(gearPivot.rotation.x, input.gearDown ? 0.38 : -0.38, 0.2);
      gearLedMat.color.setHex(
        !state.electricalPowerOn
          ? 0x1e293b
          : state.gearDeploy > 0.92
            ? 0x22c55e
            : state.gearDeploy < 0.08
              ? 0x475569
              : 0xf59e0b,
      );
      flapsPivot.rotation.x = THREE.MathUtils.lerp(flapsPivot.rotation.x, -0.4 + (input.flaps / 3) * 0.9, 0.2);
      spoilerPivot.rotation.x = THREE.MathUtils.lerp(spoilerPivot.rotation.x, input.speedbrake ? 0.5 : -0.3, 0.2);
      apMat.color.setHex(state.electricalPowerOn && input.autopilot ? 0x22c55e : 0x334155);
      brkHandle.rotation.y = input.parkingBrake ? Math.PI / 2 : 0;

      const blink = Math.floor(timeSec * 4) % 2 === 0;
      const isMasterWarn =
        state.electricalPowerOn &&
        (state.stalling ||
          state.pressStatus === 'CRITICAL_OVERPRESS' ||
          tcas.highestLevel.startsWith('RA') ||
          conflict?.rwrState === 'MISSILE_LAUNCH');
      const isMasterCaut =
        state.electricalPowerOn &&
        (state.overspeed ||
          state.pressStatus === 'HIGH_DIFF' ||
          state.pressStatus === 'DECOMPRESS' ||
          state.hullIntegrityPct < 95 ||
          conflict?.rwrState === 'LOCKED');
      masterWarnMat.color.setHex(isMasterWarn && blink ? 0xef4444 : 0x3b1212);
      masterCautMat.color.setHex(isMasterCaut && blink ? 0xf59e0b : 0x3b2c0c);

      if (ovhdPressModeLedMat) {
        ovhdPressModeLedMat.color.setHex((input.pressMode ?? 'AUTO') === 'AUTO' ? 0x22c55e : 0xf59e0b);
      }
      if (ovhdPacksLedMat) {
        ovhdPacksLedMat.color.setHex((input.packsOn ?? true) ? 0x22c55e : 0xef4444);
      }
      if (ovhdReliefLedMat) {
        ovhdReliefLedMat.color.setHex(input.reliefValveOverride ? 0xef4444 : 0x334155);
      }
      if (ovhdGpuLedMat) ovhdGpuLedMat.color.setHex(state.gpuConnected ? 0x22c55e : 0xf59e0b);
      if (ovhdBatLedMat) ovhdBatLedMat.color.setHex(state.batteryOn ? 0x22c55e : 0x475569);
      if (ovhdApuLedMat) ovhdApuLedMat.color.setHex(state.apuRunning ? 0x22c55e : 0x475569);
      if (ovhdEngLedMat) ovhdEngLedMat.color.setHex(state.enginesRunning ? 0x22c55e : 0xef4444);

      // 4. Update all Physical 3D Analog Gauges (True non-inverted Pitch/Roll + Smooth Rolling-Digit Drums + Kollsman Baro + Radio Altimeter!)
      const activeUnit: UnitSystem = unitSystem ?? 'standard';
      const displaySpeed = convertSpeedValue(state.iasKt, activeUnit);
      const displayAlt = Math.max(0, convertAltitudeValue(state.indicatedAltFt, activeUnit));
      const displayRa = Math.max(0, convertAltitudeValue(state.aglFt, activeUnit));
      const effBaroHpa = state.baroStd ? 1013.25 : state.baroSettingHpa;
      const displayBaro = convertBaroPressureValue(effBaroHpa, activeUnit);
      const asiMaxForUnit = activeUnit === 'metric' ? maxAsi * 1.852 : maxAsi;
      const asiNorm = Math.min(1, displaySpeed / Math.max(100, asiMaxForUnit));
      asiGauge.needlePivot.rotation.z = -THREE.MathUtils.degToRad(asiNorm * 336);
      asiDynamic.updateDrum(displaySpeed, activeUnit === 'metric' ? 'IAS KMH' : 'IAS KT');

      // Fixed non-inverted Attitude Gyro (Pitch UP -> horizon down / sky up; Roll RIGHT -> horizon CCW)
      attGyro.redraw(state.pitchDeg, state.rollDeg);

      altGauge.needlePivot.rotation.z = -((displayAlt % 1000) / 1000) * Math.PI * 2;
      if (altGauge.secondaryPivot) {
        altGauge.secondaryPivot.rotation.z = -((displayAlt % 10000) / 10000) * Math.PI * 2;
      }
      altDynamic.updateDrum(displayAlt, activeUnit === 'metric' ? 'ALT M' : 'ALT FT', {
        value: displayBaro,
        mode: activeUnit === 'metric' ? 'baro_mb_1' : 'baro_inhg_001',
        label: activeUnit === 'metric' ? 'MB' : 'IN',
      });

      hsiCard.rotation.z = THREE.MathUtils.degToRad(state.headingDeg);

      const vsClamped = THREE.MathUtils.clamp(state.vsFpm / 4000, -1, 1);
      vsiGauge.needlePivot.rotation.z = THREE.MathUtils.degToRad(90 - vsClamped * 90);

      const n1Norm = THREE.MathUtils.clamp(state.engineN1Pct / 100, 0, 1.05);
      n1Gauge.needlePivot.rotation.z = -THREE.MathUtils.degToRad(210 + n1Norm * 240);

      if (analogMachGauge && machDynamic) {
        const machMax = spec.maxMach > 1.5 ? Math.ceil(spec.maxMach) : 1;
        const mRatio = Math.min(1, state.mach / machMax);
        analogMachGauge.needlePivot.rotation.z = -THREE.MathUtils.degToRad(210 + mRatio * 240);
        machDynamic.updateDrum(state.mach, 'MACH');
      }

      if (radioAltGauge && radioAltDynamic) {
        const raMax = activeUnit === 'metric' ? 760 : 2500;
        const raRatio = Math.min(1, displayRa / raMax);
        radioAltGauge.needlePivot.rotation.z = -THREE.MathUtils.degToRad(210 + raRatio * 240);
        radioAltDynamic.updateDrum(displayRa, activeUnit === 'metric' ? 'RA M' : 'RA FT');
      }

      // 4b. Update 3D Flight Engineer Station Dials & LEDs
      if (hasFlightEngineer) {
        for (let i = 0; i < feEngineNeedles.length; i++) {
          feEngineNeedles[i].rotation.z = -THREE.MathUtils.degToRad(210 + n1Norm * 240);
        }
        if (feElecNeedle) {
          feElecNeedle.rotation.z = -THREE.MathUtils.degToRad(210 + (state.electricalPowerOn ? 0.85 : 0) * 240);
        }
        if (feGpuLedMat) feGpuLedMat.color.setHex(state.gpuConnected ? 0x22c55e : 0xf59e0b);
        if (feBatLedMat) feBatLedMat.color.setHex(state.batteryOn ? 0x22c55e : 0x475569);
        if (feApuLedMat) feApuLedMat.color.setHex(state.apuRunning ? 0x22c55e : 0x475569);
        if (feEngLedMat) feEngLedMat.color.setHex(state.enginesRunning ? 0x22c55e : 0xef4444);
      }

      // 5. Redraw 3D Glass PFD, ND, MCP, EICAS & Fighter HUD at ~30Hz (prevents reverse-aliasing on rolling digital tapes!)
      const nowMs = timeSec * 1000;
      if (nowMs - lastScreenRedrawMs > 33) {
        lastScreenRedrawMs = nowMs;
        drawPfd(state, input, tcas, ils, activeUnit);
        drawNd(state, tcas, flightPlan);
        drawMcpAndEicas(state, input, conflict, activeUnit);
        if (isFighter) {
          drawFighterHud(state, input, tcas, ils, activeUnit);
        }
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
