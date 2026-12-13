import * as THREE from 'three';
import { AircraftSpec } from '../data/aircraft';
import {
  CockpitControlStyle,
  computeControlStickPose,
  getCockpitControlStyle,
} from './aircraftSystems';

export interface FlightControlRig3D {
  /** Outer mount group positioned in cockpit root coordinates */
  mountGroup: THREE.Group;
  /** Primary articulating group (pitch/roll for sticks, pitch for floor columns, Z push-pull for panel yokes) */
  stickPivot: THREE.Group;
  /** Independent rotating wheel/horn hub for yokes (undefined for sidesticks/centersticks) */
  yokeHub?: THREE.Group;
  /** Style identifier for this aircraft family */
  style: CockpitControlStyle;
  /** All meshes that highlight & respond to raycast drag */
  interactiveMeshes: THREE.Mesh[];
  /** Update pose every animation frame with zero allocations */
  updatePose: (pitchInput: number, rollInput: number) => void;
}

function makeChecklistCardTexture(title: string, subtitle: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 160, 192);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 160, 32);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 80, 21);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(subtitle, 80, 50);
  ctx.textAlign = 'left';
  ctx.font = '10px monospace';
  const rows = [
    'V1 / VR / V2  ___',
    'FLAPS         SET',
    'TRIM          CHK',
    'AUTO BRK      RTO',
    'LIGHTS        ON ',
    'XPDR       TA/RA ',
    'BARO          STD',
  ];
  rows.forEach((line, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#1e293b' : '#475569';
    ctx.fillText(line, 12, 74 + idx * 16);
  });
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 152, 184);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBellowsBoot(
  rings: number,
  baseR: number,
  topR: number,
  height: number,
  mat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const segH = height / rings;
  for (let i = 0; i < rings; i++) {
    const t0 = i / rings;
    const t1 = (i + 1) / rings;
    const r0 = THREE.MathUtils.lerp(baseR, topR, t0);
    const r1 = THREE.MathUtils.lerp(baseR, topR, t1);
    const bulge = Math.min(r0, r1) * 1.12;
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(bulge, r0, segH * 0.52, 16), mat);
    lower.position.y = i * segH + segH * 0.26;
    g.add(lower);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(r1, bulge, segH * 0.52, 16), mat);
    upper.position.y = i * segH + segH * 0.76;
    g.add(upper);
  }
  return g;
}

function makeTubeFromPoints(
  points: [number, number, number][],
  radius: number,
  tubularSegments: number,
  radialSegments: number,
  mat: THREE.Material,
  closed = false,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    closed,
  );
  const geom = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, closed);
  return new THREE.Mesh(geom, mat);
}

function makeTrimRockerSwitch(
  pos: [number, number, number],
  whiteMat: THREE.Material,
  darkMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(pos[0], pos[1], pos[2]);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.024, 0.018), darkMat);
  g.add(housing);
  for (const dx of [-0.007, 0.007]) {
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.02, 0.018), whiteMat);
    paddle.position.set(dx, 0, 0.007);
    g.add(paddle);
  }
  return g;
}

function makeCastleHatSwitch(
  pos: [number, number, number],
  mat: THREE.Material,
  accentMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(pos[0], pos[1], pos[2]);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0055, 0.012, 8), accentMat);
  stem.rotation.x = Math.PI / 2;
  g.add(stem);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.009, 0.007, 8), mat);
  cap.rotation.x = Math.PI / 2;
  cap.position.z = 0.007;
  g.add(cap);
  const barH = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.004, 0.004), accentMat);
  barH.position.z = 0.011;
  g.add(barH);
  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.018, 0.004), accentMat);
  barV.position.z = 0.011;
  g.add(barV);
  return g;
}

/**
 * Constructs an aircraft-family-specific, multi-part, interactive 3D cockpit stick or yoke.
 * Covers all 10 distinct silhouettes:
 * - airbus-sidestick (A320/A321/A330/A340/A350/A380)
 * - boeing-classic-yoke (B737/B747/B767)
 * - boeing-modern-yoke (B777/B787)
 * - concorde-ramshorn (Concorde W-shaped handlebar column)
 * - gulfstream-myoke (G650 luxury curved leather M-yoke)
 * - cessna-pushpull (C172 horizontal panel-mounted telescopic push-pull yoke)
 * - atr-yoke (ATR 72 recessed W-shaped twin-horn turboprop yoke)
 * - c130-wheel (C-130J heavy-duty armored military D-ring control wheel)
 * - fighter-sidestick (F-16 / F-22 right-console HOTAS combat grip)
 * - fighter-centerstick (Su-57 / SR-71 center-mounted combat stick)
 */
export function buildDetailedFlightControl(
  spec: AircraftSpec,
  tagStickMesh: (mesh: THREE.Mesh, label: string) => THREE.Mesh,
  disposableTextures: THREE.Texture[],
): FlightControlRig3D {
  const style = getCockpitControlStyle(spec.id);
  const mountGroup = new THREE.Group();
  mountGroup.name = `flight-control-${style}`;

  const stickPivot = new THREE.Group();
  mountGroup.add(stickPivot);

  const interactiveMeshes: THREE.Mesh[] = [];
  const register = (mesh: THREE.Mesh, label: string) => {
    tagStickMesh(mesh, label);
    interactiveMeshes.push(mesh);
    return mesh;
  };

  // Dedicated PBR material palette for realistic tactile cockpit controls (calibrated for daylight & night readability)
  const rubberMat = new THREE.MeshStandardMaterial({ color: '#181e29', roughness: 0.88, metalness: 0.06 });
  const polymerGripMat = new THREE.MeshStandardMaterial({ color: '#263144', roughness: 0.64, metalness: 0.18 });
  const charcoalColumnMat = new THREE.MeshStandardMaterial({ color: '#374254', roughness: 0.5, metalness: 0.4 });
  const airbusGreyMat = new THREE.MeshStandardMaterial({
    color: spec.id === 'a350' || spec.id === 'a380' ? '#3a475c' : '#526580',
    roughness: 0.56,
    metalness: 0.25,
  });
  const brushedMetalMat = new THREE.MeshStandardMaterial({ color: '#dbe4ef', roughness: 0.22, metalness: 0.88 });
  const darkChromeMat = new THREE.MeshStandardMaterial({ color: '#7a8ca3', roughness: 0.28, metalness: 0.78 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: '#3d2d24', roughness: 0.7, metalness: 0.08 });
  const militaryOliveMat = new THREE.MeshStandardMaterial({ color: '#495847', roughness: 0.62, metalness: 0.3 });
  const redSwitchMat = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.35, metalness: 0.14 });
  const whiteSwitchMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.4, metalness: 0.12 });
  const amberAccentMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.38, metalness: 0.32 });

  let yokeHub: THREE.Group | undefined;
  let basePushPullZ = 0;

  if (style === 'airbus-sidestick') {
    // Captain's Left Console Ergonomic Airbus Sidestick (framed cleanly in lower-left foreground)
    const label = `${spec.shortName} Airbus Sidestick (Drag to Pitch/Roll)`;
    mountGroup.position.set(-0.72, -0.52, -0.58);

    // Static console housing bezel + padded wrist armrest behind the stick
    const consoleBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.1, 0.045, 20), airbusGreyMat);
    consoleBezel.position.set(0, -0.01, 0);
    mountGroup.add(consoleBezel);

    const priorityRing = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.004, 8, 24), whiteSwitchMat);
    priorityRing.rotation.x = Math.PI / 2;
    priorityRing.position.set(0, 0.015, 0);
    mountGroup.add(priorityRing);

    const armrest = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.24), polymerGripMat);
    armrest.position.set(-0.01, 0.03, 0.21);
    armrest.rotation.x = 0.08;
    mountGroup.add(armrest);

    const armrestPad = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.025, 0.2), leatherMat);
    armrestPad.position.set(-0.01, 0.062, 0.21);
    armrestPad.rotation.x = 0.08;
    mountGroup.add(armrestPad);

    // Articulating bellows boot + sculpted ergonomic Airbus pistol grip
    const boot = makeBellowsBoot(4, 0.062, 0.032, 0.11, rubberMat);
    stickPivot.add(boot);

    // Ergonomic Lathe profile for Airbus contoured sidestick grip
    const gripPts = [
      new THREE.Vector2(0.018, 0.09),
      new THREE.Vector2(0.028, 0.14),
      new THREE.Vector2(0.024, 0.2),
      new THREE.Vector2(0.029, 0.26),
      new THREE.Vector2(0.035, 0.31),
      new THREE.Vector2(0.032, 0.35),
      new THREE.Vector2(0.016, 0.375),
      new THREE.Vector2(0.0, 0.382),
    ];
    const gripBody = register(
      new THREE.Mesh(new THREE.LatheGeometry(gripPts, 18), polymerGripMat),
      label,
    );
    gripBody.rotation.x = -0.14; // Subtle natural forward ergonomic cant
    gripBody.rotation.z = -0.07; // Subtle inward cant for left hand
    stickPivot.add(gripBody);

    // Outer left-hand palm shelf ledge
    const palmShelf = register(
      new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.02, 0.064), polymerGripMat),
      label,
    );
    palmShelf.position.set(-0.02, 0.17, 0.015);
    palmShelf.rotation.z = 0.18;
    stickPivot.add(palmShelf);

    // Upper sculpted thumb-rest cowl
    const topHead = register(
      new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.062, 0.072), airbusGreyMat),
      label,
    );
    topHead.position.set(0.016, 0.34, -0.035);
    topHead.rotation.x = -0.18;
    stickPivot.add(topHead);

    // Signature Airbus RED Autopilot Disconnect / Priority Takeover Pushbutton
    const redCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.012, 14), darkChromeMat);
    redCollar.rotation.z = -Math.PI / 2;
    redCollar.position.set(0.046, 0.345, -0.024);
    stickPivot.add(redCollar);

    const redTakeoverBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.016, 14), redSwitchMat);
    redTakeoverBtn.rotation.z = -Math.PI / 2;
    redTakeoverBtn.position.set(0.051, 0.345, -0.024);
    stickPivot.add(redTakeoverBtn);

    // Front index-finger metallic PTT radio trigger
    const pttTrigger = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.044, 0.018), brushedMetalMat);
    pttTrigger.position.set(0.01, 0.285, -0.068);
    pttTrigger.rotation.x = 0.25;
    stickPivot.add(pttTrigger);
  } else if (style === 'boeing-classic-yoke' || style === 'boeing-modern-yoke') {
    const isModern = style === 'boeing-modern-yoke';
    const label = `${spec.shortName} Boeing Control Yoke (Drag to Pitch/Roll)`;
    mountGroup.position.set(-0.36, -0.71, -0.61);

    // Floor gaiter boot
    const floorBoot = makeBellowsBoot(4, 0.072, 0.042, 0.12, rubberMat);
    mountGroup.add(floorBoot);

    // Curved cast-aluminum (classic) or shrouded anthracite (777/787) control column
    const colCurvePts: [number, number, number][] = isModern
      ? [
          [0, 0.02, 0],
          [0, 0.22, -0.03],
          [0, 0.42, 0.01],
        ]
      : [
          [0, 0.02, 0],
          [0, 0.22, -0.02],
          [0, 0.41, 0.0],
        ];
    const columnMesh = register(
      makeTubeFromPoints(colCurvePts, isModern ? 0.032 : 0.028, 16, 14, isModern ? charcoalColumnMat : darkChromeMat),
      label,
    );
    stickPivot.add(columnMesh);

    // Column knee knuckle collar
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.046, 0.055, 16),
      isModern ? polymerGripMat : brushedMetalMat,
    );
    collar.position.set(0, 0.41, isModern ? 0.01 : 0);
    stickPivot.add(collar);

    // Rotating Yoke Hub (Roll axis)
    yokeHub = new THREE.Group();
    yokeHub.position.set(0, 0.43, isModern ? 0.02 : 0.01);
    stickPivot.add(yokeHub);

    // Central sculpted yoke boss + metallic trim bar
    const hubHousing = register(
      new THREE.Mesh(
        new THREE.BoxGeometry(isModern ? 0.13 : 0.11, isModern ? 0.095 : 0.088, 0.068),
        isModern ? polymerGripMat : charcoalColumnMat,
      ),
      label,
    );
    yokeHub.add(hubHousing);

    // Hinged Approach Chart / Checklist Clipboard mounted on center yoke face!
    const cardTex = makeChecklistCardTexture(
      spec.shortName.toUpperCase(),
      isModern ? 'EFB CHECKLIST' : 'TAKEOFF DATA',
      isModern ? '#0284c7' : '#1d4ed8',
    );
    disposableTextures.push(cardTex);
    const clipPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.092, 0.106, 0.008),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.4 }),
    );
    clipPlate.position.set(0, 0.005, 0.038);
    yokeHub.add(clipPlate);

    const cardFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.08, 0.094),
      new THREE.MeshStandardMaterial({ map: cardTex, roughness: 0.72, metalness: 0.02 }),
    );
    cardFace.position.set(0, 0.004, 0.043);
    yokeHub.add(cardFace);

    const springClip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.01), brushedMetalMat);
    springClip.position.set(0, 0.05, 0.044);
    yokeHub.add(springClip);

    // Sculpted U-shaped Dual Control Horns via TubeGeometry
    for (const side of [-1, 1] as const) {
      const hornPts: [number, number, number][] = isModern
        ? [
            [side * 0.055, -0.02, 0.0],
            [side * 0.145, -0.032, 0.014],
            [side * 0.195, 0.02, 0.02],
            [side * 0.188, 0.115, 0.018],
            [side * 0.168, 0.185, 0.01],
          ]
        : [
            [side * 0.05, -0.015, 0.0],
            [side * 0.15, -0.022, 0.005],
            [side * 0.182, 0.03, 0.008],
            [side * 0.178, 0.12, 0.006],
            [side * 0.162, 0.185, 0.004],
          ];
      const hornTube = register(
        makeTubeFromPoints(hornPts, isModern ? 0.021 : 0.018, 22, 12, polymerGripMat),
        label,
      );
      yokeHub.add(hornTube);

      // End cap bezel on top of each horn
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(isModern ? 0.022 : 0.019, isModern ? 0.023 : 0.02, 0.026, 12),
        charcoalColumnMat,
      );
      cap.position.set(side * (isModern ? 0.166 : 0.16), 0.19, isModern ? 0.01 : 0.004);
      cap.rotation.z = side * 0.14;
      yokeHub.add(cap);
    }

    // Left horn authentic dual-split Pitch Trim rocker switches + Red A/P Disconnect + PTT trigger
    yokeHub.add(makeTrimRockerSwitch([-0.166, 0.168, 0.026], whiteSwitchMat, rubberMat));
    const apDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.014, 12), redSwitchMat);
    apDisc.rotation.x = Math.PI / 2;
    apDisc.position.set(-0.188, 0.132, 0.022);
    yokeHub.add(apDisc);

    const ptt = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.028, 0.016), brushedMetalMat);
    ptt.position.set(-0.172, 0.15, -0.014);
    yokeHub.add(ptt);
  } else if (style === 'concorde-ramshorn') {
    // ICONIC CONCORDE "RAMS-HORN" W-SHAPED HANDLEBAR CONTROL COLUMN!
    const label = 'Concorde Rams-Horn Control Column (Drag to Pitch/Roll)';
    mountGroup.position.set(-0.36, -0.70, -0.59);

    const boot = makeBellowsBoot(4, 0.062, 0.036, 0.11, rubberMat);
    mountGroup.add(boot);

    // Slender matte-black Concorde central column with brushed stainless swivel collar
    const col = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.027, 0.42, 16), rubberMat),
      label,
    );
    col.position.set(0, 0.21, 0);
    stickPivot.add(col);

    const swivel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.044, 16), brushedMetalMat);
    swivel.position.set(0, 0.42, 0);
    stickPivot.add(swivel);

    yokeHub = new THREE.Group();
    yokeHub.position.set(0, 0.44, 0.01);
    stickPivot.add(yokeHub);

    // Slim sculpted center yoke bridge & vintage Concorde Mach-2 checklist plate
    const centerBlock = register(
      new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.066, 0.052), charcoalColumnMat),
      label,
    );
    yokeHub.add(centerBlock);

    const cardTex = makeChecklistCardTexture('CONCORDE', 'M2.02 CG TRIM', '#b91c1c');
    disposableTextures.push(cardTex);
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(0.072, 0.052),
      new THREE.MeshStandardMaterial({ map: cardTex, roughness: 0.7 }),
    );
    card.position.set(0, 0.0, 0.028);
    yokeHub.add(card);

    // Unmistakable Concorde Rams-Horn W-shaped swept-back handlebars!
    for (const side of [-1, 1] as const) {
      const ramsHornPts: [number, number, number][] = [
        [side * 0.042, 0.012, 0.0],
        [side * 0.095, 0.045, 0.015], // Sweeps UP from hub like a ram's horn arch
        [side * 0.145, 0.008, 0.038], // Dips slightly outward & back toward pilot
        [side * 0.175, 0.072, 0.058], // Sweeps steeply UP & aft into sculpted angled grips
        [side * 0.155, 0.172, 0.044], // Iconic inward-curving upper tips
      ];
      const horn = register(
        makeTubeFromPoints(ramsHornPts, 0.016, 26, 12, polymerGripMat),
        label,
      );
      yokeHub.add(horn);

      // Knurled grip sleeve rings along the swept handle
      for (let r = 0; r < 3; r++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0175, 0.0025, 8, 16), brushedMetalMat);
        ring.position.set(side * (0.168 - r * 0.005), 0.09 + r * 0.03, 0.054 - r * 0.004);
        ring.rotation.x = Math.PI / 2 - 0.18;
        yokeHub.add(ring);
      }
    }

    // Concorde red Instinctive Cut-Out button + electric trim rocker on left ram's horn
    const apCutout = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.015, 12), redSwitchMat);
    apCutout.rotation.x = Math.PI / 2;
    apCutout.position.set(-0.155, 0.165, 0.056);
    yokeHub.add(apCutout);
    yokeHub.add(makeTrimRockerSwitch([-0.168, 0.125, 0.068], whiteSwitchMat, rubberMat));
  } else if (style === 'gulfstream-myoke') {
    // LUXURY GULFSTREAM G650ER SCULPTED LEATHER M-YOKE!
    const label = 'Gulfstream G650 Luxury M-Yoke (Drag to Pitch/Roll)';
    mountGroup.position.set(-0.36, -0.69, -0.60);

    const boot = makeBellowsBoot(3, 0.065, 0.038, 0.1, leatherMat);
    mountGroup.add(boot);

    const col = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.41, 16), brushedMetalMat),
      label,
    );
    col.position.set(0, 0.21, 0);
    stickPivot.add(col);

    yokeHub = new THREE.Group();
    yokeHub.position.set(0, 0.43, 0.01);
    stickPivot.add(yokeHub);

    // Satin-chrome luxury circular hub inlay
    const hubDisc = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.038, 24), leatherMat),
      label,
    );
    hubDisc.rotation.x = Math.PI / 2;
    yokeHub.add(hubDisc);

    const chromeRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0045, 10, 24), brushedMetalMat);
    chromeRing.position.z = 0.02;
    yokeHub.add(chromeRing);

    // Distinctive Gulfstream M-shaped arched wheel (rises from hub into twin curved wings, wraps down into leather grips!)
    for (const side of [-1, 1] as const) {
      const mArchPts: [number, number, number][] = [
        [side * 0.03, 0.024, 0.0],
        [side * 0.105, 0.095, 0.012],
        [side * 0.175, 0.125, 0.02],
        [side * 0.195, 0.045, 0.022],
        [side * 0.175, -0.055, 0.014],
        [side * 0.115, -0.082, 0.004],
      ];
      const mHorn = register(
        makeTubeFromPoints(mArchPts, 0.0185, 28, 12, leatherMat),
        label,
      );
      yokeHub.add(mHorn);

      // Satin chrome trim band accent on upper shoulder
      const accentBand = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.003, 8, 16), brushedMetalMat);
      accentBand.position.set(side * 0.11, 0.096, 0.012);
      accentBand.rotation.y = side * 0.9;
      yokeHub.add(accentBand);
    }

    yokeHub.add(makeTrimRockerSwitch([-0.18, 0.112, 0.035], whiteSwitchMat, leatherMat));
    const apBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.014, 12), redSwitchMat);
    apBtn.rotation.x = Math.PI / 2;
    apBtn.position.set(-0.195, 0.06, 0.036);
    yokeHub.add(apBtn);
  } else if (style === 'cessna-pushpull') {
    // AUTHENTIC CESSNA 172 HORIZONTAL PANEL-MOUNTED PUSH-PULL CONTROL YOKE!
    const label = 'Cessna 172 Push-Pull Yoke (Drag to Pitch/Roll)';
    // Mounted cleanly on lower sub-panel below the bottom row of steam gauges; slides IN (-Z) and OUT (+Z) on pitch!
    mountGroup.position.set(-0.22, -0.49, -0.62);
    basePushPullZ = 0;

    // Static rubber bushing collar fixed on the lower sub-panel wall
    const panelBushing = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.03, 16), rubberMat);
    panelBushing.rotation.x = Math.PI / 2;
    panelBushing.position.set(0, 0, -0.5);
    mountGroup.add(panelBushing);

    // Telescopic polished chrome shaft extending straight back from lower sub-panel
    const shaft = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.56, 16), brushedMetalMat),
      label,
    );
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(0, 0, -0.26);
    stickPivot.add(shaft);

    // Rotating Cessna W-shaped ram's-horn plastic wheel at pilot end of shaft
    yokeHub = new THREE.Group();
    yokeHub.position.set(0, 0, 0.02);
    stickPivot.add(yokeHub);

    const centerCap = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.036, 18), polymerGripMat),
      label,
    );
    centerCap.rotation.x = Math.PI / 2;
    yokeHub.add(centerCap);

    const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.006, 18), brushedMetalMat);
    emblem.rotation.x = Math.PI / 2;
    emblem.position.z = 0.02;
    yokeHub.add(emblem);

    // Classic Cessna 172 W-shaped lower bridge + upturned contoured composite horns
    for (const side of [-1, 1] as const) {
      const cessnaPts: [number, number, number][] = [
        [side * 0.036, -0.01, 0.0],
        [side * 0.115, -0.048, 0.008],
        [side * 0.168, -0.018, 0.016],
        [side * 0.178, 0.055, 0.022],
        [side * 0.152, 0.135, 0.024],
      ];
      const horn = register(
        makeTubeFromPoints(cessnaPts, 0.0175, 22, 12, polymerGripMat),
        label,
      );
      yokeHub.add(horn);
    }

    // Left horn Cessna PTT radio button + electric trim switch
    const pttRed = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.014, 12), redSwitchMat);
    pttRed.rotation.x = Math.PI / 2;
    pttRed.position.set(-0.155, 0.125, 0.036);
    yokeHub.add(pttRed);
    yokeHub.add(makeTrimRockerSwitch([-0.172, 0.072, 0.035], whiteSwitchMat, rubberMat));
  } else if (style === 'atr-yoke') {
    // ATR-72 TURBOPROP DEEP W-SHAPED TWIN-HORN COLUMN!
    const label = 'ATR 72 Turboprop W-Yoke (Drag to Pitch/Roll)';
    mountGroup.position.set(-0.36, -0.70, -0.61);

    const boot = makeBellowsBoot(4, 0.068, 0.038, 0.11, rubberMat);
    mountGroup.add(boot);

    const col = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.031, 0.41, 16), airbusGreyMat),
      label,
    );
    col.position.set(0, 0.21, 0);
    stickPivot.add(col);

    yokeHub = new THREE.Group();
    yokeHub.position.set(0, 0.43, 0.01);
    stickPivot.add(yokeHub);

    const centerBox = register(
      new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.078, 0.058), airbusGreyMat),
      label,
    );
    yokeHub.add(centerBox);

    const cardTex = makeChecklistCardTexture('ATR 72-600', 'PROP / PWR', '#0f766e');
    disposableTextures.push(cardTex);
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(0.074, 0.06),
      new THREE.MeshStandardMaterial({ map: cardTex, roughness: 0.72 }),
    );
    card.position.set(0, 0, 0.031);
    yokeHub.add(card);

    // Distinct ATR W-shaped twin horns with prominent flat-topped shoulder blocks
    for (const side of [-1, 1] as const) {
      const atrPts: [number, number, number][] = [
        [side * 0.05, -0.02, 0.0],
        [side * 0.125, -0.065, 0.008],
        [side * 0.175, -0.02, 0.012],
        [side * 0.185, 0.085, 0.012],
        [side * 0.165, 0.165, 0.01],
      ];
      const horn = register(
        makeTubeFromPoints(atrPts, 0.019, 22, 12, polymerGripMat),
        label,
      );
      yokeHub.add(horn);

      const shoulderBlock = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.032, 0.042), airbusGreyMat);
      shoulderBlock.position.set(side * 0.165, 0.172, 0.01);
      yokeHub.add(shoulderBlock);
    }

    yokeHub.add(makeTrimRockerSwitch([-0.165, 0.174, 0.034], whiteSwitchMat, rubberMat));
    const apBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.014, 12), redSwitchMat);
    apBtn.rotation.x = Math.PI / 2;
    apBtn.position.set(-0.188, 0.115, 0.028);
    yokeHub.add(apBtn);
  } else if (style === 'c130-wheel') {
    // LOCKHEED C-130J SUPER HERCULES HEAVY MILITARY D-RING / CIRCULAR TRANSPORT WHEEL!
    const label = 'C-130J Hercules Military Control Wheel (Drag to Pitch/Roll)';
    mountGroup.position.set(-0.36, -0.70, -0.61);

    const boot = makeBellowsBoot(4, 0.08, 0.048, 0.12, rubberMat);
    mountGroup.add(boot);

    // Rugged oversized olive-gunmetal military floor column
    const col = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, 0.42, 16), militaryOliveMat),
      label,
    );
    col.position.set(0, 0.21, 0);
    stickPivot.add(col);

    yokeHub = new THREE.Group();
    yokeHub.position.set(0, 0.45, 0.015);
    stickPivot.add(yokeHub);

    // Heavy armored hex-bolted center hub
    const hub = register(
      new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.062, 0.052, 8), militaryOliveMat),
      label,
    );
    hub.rotation.x = Math.PI / 2;
    yokeHub.add(hub);

    const centerBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.058, 6), darkChromeMat);
    centerBolt.rotation.x = Math.PI / 2;
    yokeHub.add(centerBolt);

    // Thick closed D-ring / circular military transport wheel (flat-top cutout so PFD stays readable!)
    const wheelPts: [number, number, number][] = [
      [-0.14, 0.13, 0.01],
      [-0.195, 0.05, 0.015],
      [-0.185, -0.065, 0.01],
      [-0.09, -0.135, 0.004],
      [0.0, -0.148, 0.0],
      [0.09, -0.135, 0.004],
      [0.185, -0.065, 0.01],
      [0.195, 0.05, 0.015],
      [0.14, 0.13, 0.01],
    ];
    const rim = register(
      makeTubeFromPoints(wheelPts, 0.021, 36, 12, polymerGripMat, false),
      label,
    );
    yokeHub.add(rim);

    // Heavy structural military spokes connecting center hub to rim
    for (const angle of [-Math.PI / 6, Math.PI + Math.PI / 6, -Math.PI / 2]) {
      const spoke = register(
        new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.024), militaryOliveMat),
        label,
      );
      spoke.position.set(Math.cos(angle) * 0.09, Math.sin(angle) * 0.08, 0.004);
      spoke.rotation.z = angle;
      yokeHub.add(spoke);
    }

    // Thick tactical thumb grips + red AP disconnect + pitch trim toggle
    yokeHub.add(makeTrimRockerSwitch([-0.155, 0.115, 0.03], whiteSwitchMat, rubberMat));
    const apRed = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.015, 12), redSwitchMat);
    apRed.rotation.x = Math.PI / 2;
    apRed.position.set(-0.188, 0.055, 0.032);
    yokeHub.add(apRed);
  } else if (style === 'fighter-sidestick') {
    // F-16C / F-22A RIGHT-SIDE CONSOLE FORCE-SENSING HOTAS COMBAT STICK!
    const isStealth = spec.id === 'f22';
    const label = `${spec.shortName} Right HOTAS Combat Stick (Drag to Pitch/Roll)`;
    mountGroup.position.set(0.36, -0.50, -0.58);

    // Anodized right-console pedestal mount + angled forearm rest
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.09, 0.055, isStealth ? 6 : 18),
      isStealth ? charcoalColumnMat : militaryOliveMat,
    );
    mountGroup.add(pedestal);

    const wristRest = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.2), polymerGripMat);
    wristRest.position.set(0.02, 0.025, 0.19);
    mountGroup.add(wristRest);

    const boot = makeBellowsBoot(3, 0.056, 0.03, 0.085, rubberMat);
    stickPivot.add(boot);

    // Ergonomic canted F-16/F-22 combat grip (tilted 12° right for natural fighter right-hand ergonomics!)
    const combatGrip = new THREE.Group();
    combatGrip.rotation.z = 0.12;
    combatGrip.rotation.x = -0.1;
    stickPivot.add(combatGrip);

    const gripPts = [
      new THREE.Vector2(0.018, 0.07),
      new THREE.Vector2(0.036, 0.11), // Flared ergonomic palm rest
      new THREE.Vector2(0.025, 0.16),
      new THREE.Vector2(0.028, 0.23),
      new THREE.Vector2(0.034, 0.3),
      new THREE.Vector2(0.022, 0.355),
    ];
    const gripMesh = register(
      new THREE.Mesh(new THREE.LatheGeometry(gripPts, isStealth ? 8 : 18), polymerGripMat),
      label,
    );
    combatGrip.add(gripMesh);

    // Sculpted HOTAS top switch head housing
    const headPod = register(
      new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.088, 0.076), charcoalColumnMat),
      label,
    );
    headPod.position.set(-0.008, 0.33, -0.01);
    combatGrip.add(headPod);

    // 4-Way TMS Castle Hat + DMS Trim Coolie Hat + Red Weapon Release (Pickle) Button!
    combatGrip.add(makeCastleHatSwitch([-0.012, 0.36, 0.034], polymerGripMat, brushedMetalMat));
    combatGrip.add(makeCastleHatSwitch([0.022, 0.332, 0.034], charcoalColumnMat, amberAccentMat));

    const pickleBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.015, 12), redSwitchMat);
    pickleBtn.rotation.x = Math.PI / 2;
    pickleBtn.position.set(-0.032, 0.345, 0.032);
    combatGrip.add(pickleBtn);

    // 2-Stage Curved Metallic Gun Trigger + Lower Pinky Paddle Lever
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.048, 0.022), brushedMetalMat);
    trigger.position.set(0, 0.285, -0.052);
    trigger.rotation.x = 0.28;
    combatGrip.add(trigger);

    const pinkyPaddle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.068, 0.012), brushedMetalMat);
    pinkyPaddle.position.set(0, 0.145, -0.044);
    pinkyPaddle.rotation.x = -0.18;
    combatGrip.add(pinkyPaddle);
  } else {
    // SU-57 FELON / SR-71 BLACKBIRD CENTER-MOUNTED STICK BETWEEN PILOT'S KNEES!
    const isBlackbird = spec.id === 'sr71';
    const label = `${spec.shortName} Center Flight Stick (Drag to Pitch/Roll)`;
    mountGroup.position.set(0.0, -0.64, -0.58);

    // Heavy center gimbal boot on floor between legs
    const floorGimbal = makeBellowsBoot(4, 0.076, 0.04, 0.12, rubberMat);
    mountGroup.add(floorGimbal);

    // Curved gooseneck titanium (SR-71) or dark stealth carbon (Su-57) center shaft
    const shaftPts: [number, number, number][] = [
      [0, 0.04, 0],
      [0, 0.18, -0.04],
      [0, 0.33, 0.02],
      [0, 0.42, 0.035],
    ];
    const shaftMesh = register(
      makeTubeFromPoints(shaftPts, 0.019, 18, 12, isBlackbird ? brushedMetalMat : charcoalColumnMat),
      label,
    );
    stickPivot.add(shaftMesh);

    // Upper sculpted combat grip head
    const gripHead = new THREE.Group();
    gripHead.position.set(0, 0.42, 0.035);
    stickPivot.add(gripHead);

    const gripCylinder = register(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.028, 0.145, isBlackbird ? 16 : 10),
        isBlackbird ? rubberMat : polymerGripMat,
      ),
      label,
    );
    gripCylinder.position.y = 0.065;
    gripHead.add(gripCylinder);

    // Ribbed grip rings (classic Mach-3 SR-71 tactile grip vs Sukhoi stealth grip)
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(0.027, 0.0028, 8, 14),
        isBlackbird ? darkChromeMat : charcoalColumnMat,
      );
      rib.rotation.x = Math.PI / 2;
      rib.position.y = 0.02 + i * 0.025;
      gripHead.add(rib);
    }

    const crownPod = register(
      new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.056, 0.062), isBlackbird ? darkChromeMat : charcoalColumnMat),
      label,
    );
    crownPod.position.set(0, 0.148, 0.004);
    gripHead.add(crownPod);

    // Dual hats + Red Weapon Release cap + Front Trigger (with hinged Sukhoi flip guard!)
    gripHead.add(makeCastleHatSwitch([-0.014, 0.16, 0.036], polymerGripMat, brushedMetalMat));
    const redCap = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.015, 12), redSwitchMat);
    redCap.rotation.x = Math.PI / 2;
    redCap.position.set(0.018, 0.16, 0.036);
    gripHead.add(redCap);

    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.044, 0.02), isBlackbird ? brushedMetalMat : redSwitchMat);
    trigger.position.set(0, 0.115, -0.036);
    trigger.rotation.x = 0.25;
    gripHead.add(trigger);

    if (!isBlackbird) {
      // Distinctive Russian Sukhoi hinged folding trigger safety guard
      const safetyFlap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.048, 0.008), amberAccentMat);
      safetyFlap.position.set(0, 0.125, -0.049);
      safetyFlap.rotation.x = -0.35;
      gripHead.add(safetyFlap);
    }
  }

  return {
    mountGroup,
    stickPivot,
    yokeHub,
    style,
    interactiveMeshes,
    updatePose(pitchInput: number, rollInput: number) {
      const pose = computeControlStickPose(style, pitchInput, rollInput);
      if (style === 'cessna-pushpull') {
        // Horizontal push-pull shaft slides OUT (+Z) when pulling back (pitchInput > 0) and IN (-Z) when pushing forward!
        stickPivot.position.z = THREE.MathUtils.lerp(stickPivot.position.z, basePushPullZ + pose.pushPullZ, 0.24);
        if (yokeHub) {
          yokeHub.rotation.z = THREE.MathUtils.lerp(yokeHub.rotation.z, pose.rollRotZ, 0.24);
        }
      } else if (pose.isStick) {
        // Sidestick & centerstick pitch (+X tilts top BACK toward pilot) & roll (-Z tilts top RIGHT)
        stickPivot.rotation.x = THREE.MathUtils.lerp(stickPivot.rotation.x, pose.pitchRotX, 0.24);
        stickPivot.rotation.z = THREE.MathUtils.lerp(stickPivot.rotation.z, pose.rollRotZ, 0.24);
      } else {
        // Floor-mounted control column pitches (+X pulls column BACK toward pilot) & wheel rotates (-Z clockwise RIGHT)
        stickPivot.rotation.x = THREE.MathUtils.lerp(stickPivot.rotation.x, pose.pitchRotX, 0.24);
        if (yokeHub) {
          yokeHub.rotation.z = THREE.MathUtils.lerp(yokeHub.rotation.z, pose.rollRotZ, 0.24);
        }
      }
    },
  };
}
