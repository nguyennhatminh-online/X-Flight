import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AircraftSpec } from '../data/aircraft';
import {
  computeControlSurfaceDeflections,
  ControlSurfaceInputs,
  evaluateWingSpanStation,
  getAircraftAeroGeometry,
  sampleNoseProfileRadii,
} from './aircraftAeroGeometry';
import { getAircraftCapabilities } from './aircraftSystems';
import { AircraftLightsState, createDefaultAircraftLights } from './flightPhysics';

export interface AircraftRig {
  root: THREE.Group;
  visualGroup: THREE.Group;
  gearGroup: THREE.Group;
  contactShadow: THREE.Mesh;
  strobeLight: THREE.Mesh;
  customGlbLoaded: boolean;
  setGearDeploy: (deploy: number) => void;
  setStrobePhase: (t: number) => void;
  setLights: (lights: AircraftLightsState, t: number, electricalPowerOn: boolean) => void;
  setControlSurfaces: (inputs: ControlSurfaceInputs, dt?: number) => void;
  setEngineVisuals: (dt: number, n1Pct: number, throttle: number) => void;
  setReverseThrust: (deploy: number) => void;
  setThermalGlow: (thermalRatio: number) => void;
  setSonicBoom: (mach: number, dt: number) => void;
  dispose: () => void;
}

export interface GlbCalibration {
  file: string | null;
  scale?: number;
  rotationYDeg?: number;
  gearOffsetY?: number;
}

export interface GlbManifest {
  version: string;
  models: Record<string, GlbCalibration>;
}

let cachedManifest: GlbManifest | null = null;
const gltfLoader = new GLTFLoader();

export async function fetchGlbManifest(): Promise<GlbManifest | null> {
  if (cachedManifest) return cachedManifest;
  try {
    const res = await fetch('/models/aircraft/manifest.json');
    if (!res.ok) return null;
    cachedManifest = (await res.json()) as GlbManifest;
    return cachedManifest;
  } catch {
    return null;
  }
}

/**
 * Exact Landing Gear Ground Alignment for any imported .GLB aircraft model.
 * Measures the lowest gear/wheel vertex (or overall Box3 min.y), scales to real wingspan,
 * and translates vertically so tires sit flush at y = 0.00m on the runway.
 */
export function alignAircraftGearToGround(
  model: THREE.Object3D,
  spec: AircraftSpec,
  calibration?: { scale?: number; rotationYDeg?: number; gearOffsetY?: number },
): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(model);

  const rotDeg = calibration?.rotationYDeg ?? 0;
  model.rotation.y = THREE.MathUtils.degToRad(rotDeg);
  wrapper.updateMatrixWorld(true);

  const initialBox = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  initialBox.getSize(size);
  initialBox.getCenter(center);

  // Scale model to real-world wingspan (or override scale)
  const rawSpan = Math.max(size.x, 0.01);
  const autoScale = spec.wingspanM / rawSpan;
  const finalScale = autoScale * (calibration?.scale ?? 1.0);
  model.scale.multiplyScalar(finalScale);
  wrapper.updateMatrixWorld(true);

  // Recompute bounds after scaling
  const scaledBox = new THREE.Box3().setFromObject(model);
  scaledBox.getCenter(center);

  // Prefer explicit landing-gear / wheel meshes if named inside the GLB
  let gearMinY = Infinity;
  model.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) {
      const mesh = node as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (/gear|wheel|tire|tyre|bogie|strut/i.test(mesh.name)) {
        const gBox = new THREE.Box3().setFromObject(mesh);
        if (Number.isFinite(gBox.min.y)) {
          gearMinY = Math.min(gearMinY, gBox.min.y);
        }
      }
    }
  });

  const lowestY = Number.isFinite(gearMinY) ? gearMinY : scaledBox.min.y;
  const gearOffsetY = calibration?.gearOffsetY ?? spec.glbGearOffsetY ?? 0;

  // Center X/Z at pivot, shift Y so lowest wheel/gear sits at EXACT y = 0.00m
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y += -lowestY + gearOffsetY;

  wrapper.updateMatrixWorld(true);
  return wrapper;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFuselageLiveryTexture(spec: AircraftSpec): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = spec.liveryPrimary;
  ctx.fillRect(0, 0, 512, 512);

  if (spec.propulsion === 'military' || spec.id === 'sr71') {
    // Tactical stealth panel lines instead of passenger windows
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 3;
    for (let y = 40; y < 480; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    ctx.fillStyle = spec.liveryAccent;
    ctx.fillRect(220, 140, 72, 18);
  } else {
    // Lower metallic belly band
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 128, 512);
    ctx.fillRect(384, 0, 128, 512);

    // Airline accent cheatline along both sides
    ctx.fillStyle = spec.liveryAccent;
    ctx.fillRect(116, 0, 18, 512);
    ctx.fillRect(378, 0, 18, 512);

    // Crisp cabin passenger windows along left & right fuselage sides
    if (spec.id !== 'c172' && spec.id !== 'c130') {
      ctx.fillStyle = '#0f172a';
      const rows = spec.isDoubleDeck ? [146, 168, 344, 366] : [152, 360];
      for (const wx of rows) {
        for (let y = 38; y < 474; y += 16) {
          ctx.fillRect(wx - 4, y, 8, 9);
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds composite 10–14 part procedural 3D aircraft across Propeller, Turboprop,
 * Commercial Jet, Business Jet, Military Stealth Fighter, and Supersonic Mach 3 classes,
 * with landing gear tires mathematically anchored at exact y = 0.00m.
 */
export function buildProceduralAircraft(spec: AircraftSpec): AircraftRig {
  const root = new THREE.Group();
  root.name = `aircraft-${spec.id}`;

  const visualGroup = new THREE.Group();
  root.add(visualGroup);

  const aero = getAircraftAeroGeometry(spec);
  const caps = getAircraftCapabilities(spec);
  const fuselageY = spec.gearHeightM;
  const r = spec.fuselageRadiusM;
  const len = spec.lengthM;
  const span = spec.wingspanM;
  const halfSpan = span * 0.5;
  const isFighter = spec.propulsion === 'military' || spec.id === 'sr71';

  const liveryTex = createFuselageLiveryTexture(spec);

  // Distinct PBR material library (>= 0.25 roughness variation across adjacent parts)
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: liveryTex,
    roughness: isFighter ? 0.52 : 0.28,
    metalness: isFighter ? 0.34 : 0.16,
  });
  const solidHullMat = new THREE.MeshStandardMaterial({
    color: spec.liveryPrimary,
    roughness: isFighter ? 0.52 : 0.28,
    metalness: isFighter ? 0.34 : 0.16,
  });
  const radomeMat = new THREE.MeshStandardMaterial({
    color: isFighter ? spec.liveryAccent : spec.liveryPrimary,
    roughness: isFighter ? 0.52 : 0.3,
    metalness: isFighter ? 0.3 : 0.15,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: isFighter ? spec.liveryAccent : '#cbd5e1',
    roughness: 0.46,
    metalness: 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.liveryAccent,
    roughness: 0.32,
    metalness: 0.24,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: spec.liveryTail,
    roughness: 0.34,
    metalness: 0.22,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: isFighter ? spec.liveryPrimary : spec.id === 'c130' ? '#64748b' : '#e2e8f0',
    roughness: 0.54,
    metalness: isFighter ? 0.32 : 0.14,
  });
  // Clearly legible contrasting satin composite/metallic material for articulated control surfaces
  const controlSurfaceMat = new THREE.MeshStandardMaterial({
    color: isFighter ? '#334155' : spec.id === 'c130' ? '#475569' : '#94a3b8',
    roughness: 0.42,
    metalness: 0.34,
  });
  // High-contrast spoiler panel material (visible immediately on upper wing when deployed!)
  const spoilerMat = new THREE.MeshStandardMaterial({
    color: isFighter ? '#1e293b' : '#64748b',
    roughness: 0.5,
    metalness: 0.3,
  });
  // Dark charcoal hinge-line / actuator seam trim for razor-sharp visual separation
  const hingeSeamMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.72,
    metalness: 0.25,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.2,
    metalness: 0.85,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.45,
    metalness: 0.72,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: isFighter ? '#f59e0b' : '#0f172a',
    roughness: 0.08,
    metalness: isFighter ? 0.65 : 0.45,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    roughness: 0.9,
    metalness: 0.04,
  });
  const propDiscMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const afterburnerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
  });

  const propSpinners: THREE.Group[] = [];
  const afterburnerCones: THREE.Mesh[] = [];
  const reverserSleeves: { mesh: THREE.Mesh; baseZ: number; slideDistM: number }[] = [];
  const reverserBuckets: { top: THREE.Mesh; bot: THREE.Mesh }[] = [];
  let concordeVisorGroup: THREE.Group | null = null;
  let visorBaseY = 0;

  // Control surface pivot registries (animated smoothly every frame in setControlSurfaces)
  const leftAileronPivots: THREE.Group[] = [];
  const rightAileronPivots: THREE.Group[] = [];
  const flapPivots: { pivot: THREE.Group; baseZ: number; maxSlideM: number }[] = [];
  const leftSpoilerPivots: THREE.Group[] = [];
  const rightSpoilerPivots: THREE.Group[] = [];
  const elevatorPivots: THREE.Group[] = [];
  const rudderPivots: THREE.Group[] = [];

  // Helper to mount an articulated control surface aligned along any 3D swept/dihedral hinge line
  const buildSweptSurface = (
    pLeft: THREE.Vector3,
    pRight: THREE.Vector3,
    chordM: number,
    thicknessM: number,
    material: THREE.Material,
    isSpoiler = false,
  ): { frame: THREE.Group; pivot: THREE.Group } => {
    const ux = new THREE.Vector3().subVectors(pRight, pLeft);
    const hingeLen = Math.max(0.25, ux.length());
    ux.normalize();
    const upHint = new THREE.Vector3(0, 1, 0);
    const uz = new THREE.Vector3().crossVectors(ux, upHint).normalize();
    const uy = new THREE.Vector3().crossVectors(uz, ux).normalize();

    const frame = new THREE.Group();
    frame.position.copy(pLeft).add(pRight).multiplyScalar(0.5);
    const basis = new THREE.Matrix4().makeBasis(ux, uy, uz);
    frame.quaternion.setFromRotationMatrix(basis);

    // Dark hinge-line seam bar so control surface boundaries read crisply at every distance
    const seamMesh = new THREE.Mesh(
      new THREE.BoxGeometry(hingeLen * 0.99, Math.max(0.05, thicknessM * 1.15), Math.max(0.08, chordM * 0.14)),
      hingeSeamMat,
    );
    seamMesh.position.set(0, isSpoiler ? thicknessM * 0.45 : 0, 0);
    frame.add(seamMesh);

    const pivot = new THREE.Group();
    frame.add(pivot);

    // Tapered airfoil-slab control surface mesh extending aft (+Z) from hinge line
    const surfMesh = new THREE.Mesh(
      new THREE.BoxGeometry(hingeLen * 0.96, thicknessM, chordM),
      material,
    );
    surfMesh.position.set(0, isSpoiler ? thicknessM * 0.5 : 0, chordM * 0.5);
    surfMesh.castShadow = true;
    surfMesh.receiveShadow = true;
    pivot.add(surfMesh);

    // Subtle dark trailing edge trim strip for crisp aerodynamic readability
    const trimEdge = new THREE.Mesh(
      new THREE.BoxGeometry(hingeLen * 0.96, thicknessM * 0.65, Math.max(0.05, chordM * 0.12)),
      hingeSeamMat,
    );
    trimEdge.position.set(0, isSpoiler ? thicknessM * 0.5 : 0, chordM * 0.94);
    pivot.add(trimEdge);

    return { frame, pivot };
  };

  // 1. Primary Fuselage Cylinder (oriented along Z, nose at -Z)
  const bodyScaleX = spec.isDoubleDeck ? 0.96 : isFighter ? 1.24 : 1.0;
  const bodyScaleY = spec.isDoubleDeck ? 1.18 : isFighter ? 0.78 : 1.0;
  const noseLen = len * aero.noseLengthRatio;
  const tailConeLen = len * (isFighter ? 0.14 : spec.id === 'concorde' ? 0.16 : 0.2);
  const bodyLen = Math.max(len * 0.44, len - noseLen - tailConeLen);

  const bodyGeo = new THREE.CylinderGeometry(r, r * (isFighter ? 0.9 : 1.0), bodyLen, 24);
  bodyGeo.rotateX(Math.PI / 2);
  const bodyMesh = new THREE.Mesh(bodyGeo, hullMat);
  bodyMesh.position.set(0, fuselageY, 0);
  bodyMesh.scale.set(bodyScaleX, bodyScaleY, 1);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  visualGroup.add(bodyMesh);

  // Belly cheatline stripe (airliners)
  if (!isFighter) {
    const stripeGeo = new THREE.CylinderGeometry(r * 1.008, r * 1.008, bodyLen * 0.96, 22, 1, true);
    stripeGeo.rotateX(Math.PI / 2);
    const stripeMesh = new THREE.Mesh(stripeGeo, accentMat);
    stripeMesh.position.set(0, fuselageY - r * 0.14, 0);
    stripeMesh.scale.set(bodyScaleX, 0.22 * bodyScaleY, 1);
    visualGroup.add(stripeMesh);
  }

  // 2. Contoured Aircraft-Specific Nose Cone (Round Dome for Airliners/Cargo, Blunt Cowl for Props, Sharp Ogive for Fighters, Needle/Droop for Supersonic!)
  const nosePivot = new THREE.Group();
  nosePivot.name = 'nose_cone_pivot';
  nosePivot.position.set(0, fuselageY, -bodyLen * 0.5);
  visualGroup.add(nosePivot);

  const noseSamples = sampleNoseProfileRadii(r, noseLen, aero.noseStyle, aero.noseBluntness, 16);
  const lathePts = noseSamples.map((pt) => new THREE.Vector2(pt.r, pt.y));
  const noseGeo = new THREE.LatheGeometry(lathePts, 24);
  // Rotate so Lathe +Y axis (0 at bulkhead -> noseLen at tip) points along -Z (forward!)
  noseGeo.rotateX(-Math.PI / 2);
  // Apply subtle aerodynamic vertical nose droop curve smoothly toward tip
  const nosePosAttr = noseGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < nosePosAttr.count; i++) {
    const zVal = nosePosAttr.getZ(i); // 0 at join .. -noseLen at tip
    const tTip = Math.max(0, Math.min(1, -zVal / Math.max(0.01, noseLen)));
    const droopOffset = aero.noseDroopYRatio * r * tTip * tTip;
    nosePosAttr.setX(i, nosePosAttr.getX(i) * bodyScaleX);
    nosePosAttr.setY(i, nosePosAttr.getY(i) * bodyScaleY + droopOffset);
  }
  noseGeo.computeVertexNormals();
  const noseMesh = new THREE.Mesh(noseGeo, radomeMat);
  noseMesh.castShadow = true;
  noseMesh.receiveShadow = true;
  nosePivot.add(noseMesh);

  // Dielectric radome seam ring on commercial jets & turboprops (subtle visual authenticity)
  if (aero.noseStyle === 'airliner_round' || aero.noseStyle === 'boeing_round' || aero.noseStyle === 'turboprop_round') {
    const radomeRingT = 0.26;
    const ringSample = noseSamples[Math.floor(radomeRingT * (noseSamples.length - 1))];
    const ringGeo = new THREE.TorusGeometry(ringSample.r * 1.005, Math.max(0.025, r * 0.014), 8, 24);
    const ringMesh = new THREE.Mesh(ringGeo, hingeSeamMat);
    ringMesh.scale.set(bodyScaleX, bodyScaleY, 1);
    ringMesh.position.set(0, aero.noseDroopYRatio * r * (1 - radomeRingT) * (1 - radomeRingT), -ringSample.y);
    nosePivot.add(ringMesh);
  }

  // Pitot boom probe on sharp-nosed fighters & supersonic jets (F-16, Concorde, SR-71)
  if (aero.noseStyle === 'fighter_sharp' || aero.noseStyle === 'supersonic_needle') {
    const probeLen = Math.max(0.8, len * 0.055);
    const probe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.055, probeLen, 8),
      metalMat,
    );
    probe.rotation.x = -Math.PI / 2;
    probe.position.set(0, aero.noseDroopYRatio * r, -(noseLen + probeLen * 0.45));
    nosePivot.add(probe);
  }

  // Concorde retractable supersonic thermal heat-shield visor (UP = raised over windshield; VISOR / 5° / 12.5° = retracted into nose!)
  if (aero.hasDroopNose) {
    concordeVisorGroup = new THREE.Group();
    concordeVisorGroup.name = 'concorde_visor';
    visorBaseY = r * 0.44;
    concordeVisorGroup.position.set(0, visorBaseY, -noseLen * 0.14);
    const visorShell = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.72, r * 0.94, noseLen * 0.24, 16, 1, false, Math.PI * 0.65, Math.PI * 0.7),
      solidHullMat,
    );
    visorShell.rotation.x = Math.PI * 0.38;
    concordeVisorGroup.add(visorShell);
    const visorSlit = new THREE.Mesh(
      new THREE.BoxGeometry(r * 1.12, r * 0.14, noseLen * 0.14),
      glassMat,
    );
    visorSlit.position.set(0, r * 0.18, -noseLen * 0.04);
    visorSlit.rotation.x = 0.35;
    concordeVisorGroup.add(visorSlit);
    nosePivot.add(concordeVisorGroup);
  }

  // Stealth side fuselage chines along forward fuselage (F-22, Su-57, SR-71)
  if (spec.id === 'f22' || spec.id === 'su57' || spec.id === 'sr71') {
    const chineLen = bodyLen * 0.55 + noseLen * 0.72;
    for (const side of [-1, 1]) {
      const chineShape = new THREE.Shape();
      chineShape.moveTo(0, 0);
      chineShape.lineTo(side * r * (spec.id === 'sr71' ? 0.85 : 0.55), chineLen * 0.65);
      chineShape.lineTo(side * r * (spec.id === 'sr71' ? 0.95 : 0.65), chineLen);
      chineShape.lineTo(0, chineLen);
      chineShape.closePath();
      const chineGeo = new THREE.ExtrudeGeometry(chineShape, { depth: Math.max(0.1, r * 0.14), bevelEnabled: false });
      chineGeo.rotateX(Math.PI / 2);
      const chine = new THREE.Mesh(chineGeo, solidHullMat);
      chine.position.set(side * r * 0.65, fuselageY - r * 0.06, -(bodyLen * 0.5 + noseLen * 0.72));
      visualGroup.add(chine);
    }
  }

  // 3. Smooth Tapered Tail Cone (LatheGeometry so tail blends cleanly without hard cylinder step)
  const tailLathePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const rad = Math.max(0.08 * r, r * (isFighter ? 0.9 : 1.0) * Math.pow(1 - t * 0.88, 0.78));
    tailLathePts.push(new THREE.Vector2(rad, t * tailConeLen));
  }
  const tailConeGeo = new THREE.LatheGeometry(tailLathePts, 20);
  tailConeGeo.rotateX(Math.PI / 2);
  const tailPosAttr = tailConeGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tailPosAttr.count; i++) {
    const zVal = tailPosAttr.getZ(i);
    const tTail = Math.max(0, Math.min(1, zVal / Math.max(0.01, tailConeLen)));
    tailPosAttr.setX(i, tailPosAttr.getX(i) * bodyScaleX);
    tailPosAttr.setY(i, tailPosAttr.getY(i) * bodyScaleY + (isFighter ? 0 : r * 0.24 * tTail));
  }
  tailConeGeo.computeVertexNormals();
  const tailConeMesh = new THREE.Mesh(tailConeGeo, bellyMat);
  tailConeMesh.position.set(0, fuselageY, bodyLen * 0.5);
  tailConeMesh.castShadow = true;
  visualGroup.add(tailConeMesh);

  // 4. B747 Iconic Swept Upper Deck Hump
  if (spec.hasUpperHump) {
    const humpGeo = new THREE.CapsuleGeometry(r * 0.68, len * 0.23, 10, 18);
    humpGeo.rotateX(Math.PI / 2);
    const humpMesh = new THREE.Mesh(humpGeo, solidHullMat);
    humpMesh.position.set(0, fuselageY + r * 0.68, -bodyLen * 0.24);
    humpMesh.castShadow = true;
    visualGroup.add(humpMesh);
  }

  // 5. Flush Cockpit Canopy / Wraparound Airliner Windshield
  if (isFighter) {
    const canopyGeo = new THREE.CapsuleGeometry(r * 0.44, len * 0.16, 10, 16);
    canopyGeo.rotateX(Math.PI / 2);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    canopy.scale.set(0.95, 0.82, 1);
    canopy.position.set(0, fuselageY + r * 0.58, -bodyLen * 0.34);
    visualGroup.add(canopy);
  } else {
    // Wraparound curved cockpit windshield visor sculpted seamlessly onto the forward brow
    const wsRadius = r * (spec.hasUpperHump ? 0.64 : 0.94);
    const wsArcGeo = new THREE.CylinderGeometry(
      wsRadius * 0.88,
      wsRadius * 0.99,
      r * 0.36,
      18,
      1,
      false,
      Math.PI * 0.62,
      Math.PI * 0.76,
    );
    const wsMat = aero.hasCockpitMask
      ? new THREE.MeshStandardMaterial({ color: '#020617', roughness: 0.08, metalness: 0.55 })
      : glassMat;
    const windshield = new THREE.Mesh(wsArcGeo, wsMat);
    const wsY = spec.hasUpperHump
      ? fuselageY + r * 0.98
      : spec.isDoubleDeck
        ? fuselageY + r * 0.48
        : fuselageY + r * 0.36;
    const wsZ = spec.hasUpperHump
      ? -(bodyLen * 0.44)
      : -(bodyLen * 0.5 + noseLen * (aero.noseStyle === 'supersonic_needle' ? 0.14 : 0.22));
    windshield.scale.set(bodyScaleX * 0.98, 1, 1.12);
    windshield.position.set(0, wsY, wsZ);
    windshield.rotation.x = 0.22;
    visualGroup.add(windshield);
  }

  // 6. Authentic Multi-Station Swept/Tapered Wings + Visible Articulated Control Surfaces (Ailerons, Flaps, Spoilers!)
  const wingMountY = spec.isHighWing ? fuselageY + r * 0.64 * bodyScaleY : fuselageY - r * 0.22 * bodyScaleY;
  const wingThick = Math.max(0.16, Math.min(1.15, aero.wingRootChordM * 0.085));
  const wingTipStation = evaluateWingSpanStation(spec, aero, 1.0);
  const isTaillessDelta = spec.id === 'concorde' || spec.id === 'sr71';

  const buildWingSide = (side: -1 | 1) => {
    // Sample 8 spanwise stations so ogival delta curves, stealth diamond angles, and airliner sweep are 100% authentic!
    const stations = [];
    const numStations = 8;
    for (let i = 0; i <= numStations; i++) {
      stations.push(evaluateWingSpanStation(spec, aero, i / numStations));
    }

    // Build lofted wing planform shape (in X-Z plane, then extrude thickness & apply exact dihedral tilt!)
    const shape = new THREE.Shape();
    shape.moveTo(0, stations[0].leadZ);
    for (let i = 1; i <= numStations; i++) {
      shape.lineTo(side * stations[i].x, stations[i].leadZ);
    }
    for (let i = numStations; i >= 0; i--) {
      shape.lineTo(side * stations[i].x, stations[i].trailZ);
    }
    shape.closePath();

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: wingThick,
      bevelEnabled: true,
      bevelThickness: Math.min(0.08, wingThick * 0.22),
      bevelSize: Math.min(0.08, wingThick * 0.22),
      bevelSegments: 2,
    });
    extrude.rotateX(Math.PI / 2);

    // Apply exact spanwise wing dihedral & root-to-tip thickness taper directly to wing vertices!
    const posAttr = extrude.attributes.position as THREE.BufferAttribute;
    const dihedralTan = Math.tan(THREE.MathUtils.degToRad(aero.wingDihedralDeg));
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const frac = Math.min(1, Math.abs(vx) / Math.max(0.5, halfSpan));
      const thicknessScale = 1 - frac * 0.62;
      const dY = Math.abs(vx) * dihedralTan;
      posAttr.setY(i, vy * thicknessScale + dY);
    }
    extrude.computeVertexNormals();

    const wingMesh = new THREE.Mesh(extrude, wingMat);
    wingMesh.position.set(0, wingMountY, 0);
    wingMesh.castShadow = true;
    wingMesh.receiveShadow = true;
    visualGroup.add(wingMesh);

    // Helper: convert span station fraction to exact 3D point on the wing trailing edge or upper skin
    const wingPointAt = (frac: number, chordPos01: number, yOffset = 0): THREE.Vector3 => {
      const st = evaluateWingSpanStation(spec, aero, frac);
      const localThick = wingThick * (1 - frac * 0.62);
      const z = st.leadZ + (st.trailZ - st.leadZ) * chordPos01;
      return new THREE.Vector3(side * st.x, wingMountY + st.dihedralY - localThick * 0.45 + yOffset, z);
    };

    // --- A. Clearly Visible Articulated INBOARD FLAPS (or Inboard Elevons on Concorde/SR-71) ---
    const flapInFrac = Math.max(0.14, (r * bodyScaleX * 1.05) / Math.max(1, halfSpan));
    const flapOutFrac = isTaillessDelta ? 0.56 : 0.57;
    if (flapOutFrac > flapInFrac + 0.08) {
      const stMid = evaluateWingSpanStation(spec, aero, (flapInFrac + flapOutFrac) * 0.5);
      const flapChord = Math.max(0.32, stMid.chordM * (isTaillessDelta ? 0.16 : 0.26));
      const p0 = wingPointAt(flapInFrac, 0.98);
      const p1 = wingPointAt(flapOutFrac, 0.98);
      const pLeft = side === 1 ? p0 : p1;
      const pRight = side === 1 ? p1 : p0;
      const { frame, pivot } = buildSweptSurface(
        pLeft,
        pRight,
        flapChord,
        Math.max(0.08, wingThick * 0.34),
        controlSurfaceMat,
      );
      visualGroup.add(frame);
      flapPivots.push({
        pivot,
        baseZ: 0,
        maxSlideM: isTaillessDelta ? 0 : flapChord * 0.48,
      });
    }

    // --- B. Clearly Visible Articulated OUTBOARD AILERONS (or Outboard Elevons on Deltas) ---
    const ailInFrac = flapOutFrac + 0.03;
    const ailOutFrac = 0.92;
    {
      const stMid = evaluateWingSpanStation(spec, aero, (ailInFrac + ailOutFrac) * 0.5);
      const ailChord = Math.max(0.26, stMid.chordM * 0.25);
      const p0 = wingPointAt(ailInFrac, 0.98);
      const p1 = wingPointAt(ailOutFrac, 0.98);
      const pLeft = side === 1 ? p0 : p1;
      const pRight = side === 1 ? p1 : p0;
      const { frame, pivot } = buildSweptSurface(
        pLeft,
        pRight,
        ailChord,
        Math.max(0.07, wingThick * 0.28),
        controlSurfaceMat,
      );
      visualGroup.add(frame);
      if (side === -1) leftAileronPivots.push(pivot);
      else rightAileronPivots.push(pivot);
    }

    // --- C. Clearly Visible UPPER-WING SPOILERS / SPEEDBRAKE PANELS (ONLY on aircraft that actually have spoilers!) ---
    if (caps.hasSpoilers) {
      const panelCount = aero.wingPlanform === 'swept_airliner' ? 3 : 2;
      const spStart = Math.max(flapInFrac + 0.04, 0.22);
      const spEnd = Math.min(0.64, flapOutFrac + 0.05);
      const step = (spEnd - spStart) / panelCount;
      for (let sp = 0; sp < panelCount; sp++) {
        const f0 = spStart + sp * step + 0.008;
        const f1 = spStart + (sp + 1) * step - 0.008;
        if (f1 <= f0 + 0.02) continue;
        const stMid = evaluateWingSpanStation(spec, aero, (f0 + f1) * 0.5);
        const spChord = Math.max(0.28, stMid.chordM * 0.19);
        const localThick = wingThick * (1 - ((f0 + f1) * 0.5) * 0.62);
        const p0 = wingPointAt(f0, 0.66, localThick * 0.52);
        const p1 = wingPointAt(f1, 0.66, localThick * 0.52);
        const pLeft = side === 1 ? p0 : p1;
        const pRight = side === 1 ? p1 : p0;
        const { frame, pivot } = buildSweptSurface(
          pLeft,
          pRight,
          spChord,
          Math.max(0.05, wingThick * 0.14),
          spoilerMat,
          true,
        );
        visualGroup.add(frame);
        if (side === -1) leftSpoilerPivots.push(pivot);
        else rightSpoilerPivots.push(pivot);
      }
    }

    // --- D. Underwing Flap-Track Canoe Fairings (iconic airliner underwing detail!) ---
    if (aero.flapTrackFairings > 0) {
      for (let fi = 0; fi < aero.flapTrackFairings; fi++) {
        const ff = flapInFrac + 0.06 + (fi / Math.max(1, aero.flapTrackFairings - 1)) * (flapOutFrac - flapInFrac - 0.1);
        const st = evaluateWingSpanStation(spec, aero, ff);
        const canoeLen = Math.max(1.2, st.chordM * 0.42);
        const canoeR = Math.max(0.12, wingThick * 0.28);
        const canoeGeo = new THREE.CapsuleGeometry(canoeR, canoeLen * 0.6, 4, 8);
        canoeGeo.rotateX(Math.PI / 2);
        const canoe = new THREE.Mesh(canoeGeo, solidHullMat);
        canoe.position.set(
          side * st.x,
          wingMountY + st.dihedralY - wingThick * (1 - ff * 0.62) - canoeR * 0.6,
          st.trailZ - canoeLen * 0.18,
        );
        visualGroup.add(canoe);
      }
    }

    // High-wing strut for Cessna 172
    if (spec.id === 'c172') {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, halfSpan * 0.54, 6), darkMetalMat);
      strut.position.set(side * halfSpan * 0.28, fuselageY + 0.14, len * aero.wingAnchorZRatio);
      strut.rotation.z = side * 1.14;
      visualGroup.add(strut);
    }

    // Authentic Wingtip Architecture: Sharklets, Raked Wingtips (B777/B787/B747-8), or Fighter Missile Rails (F-16)
    const tipMidZ = (wingTipStation.leadZ + wingTipStation.trailZ) * 0.5;
    const tipY = wingMountY + wingTipStation.dihedralY;
    if (aero.wingletStyle === 'sharklet') {
      const wlH = Math.max(1.3, r * 0.88);
      const wlShape = new THREE.Shape();
      wlShape.moveTo(0, 0);
      wlShape.lineTo(wingTipStation.chordM * 0.9, 0);
      wlShape.lineTo(wingTipStation.chordM * 1.25, wlH);
      wlShape.lineTo(wingTipStation.chordM * 0.72, wlH);
      wlShape.closePath();
      const wlGeo = new THREE.ExtrudeGeometry(wlShape, { depth: 0.14, bevelEnabled: false });
      wlGeo.rotateY(-Math.PI / 2);
      const winglet = new THREE.Mesh(wlGeo, accentMat);
      winglet.position.set(side * (halfSpan - 0.08), tipY - wingThick * 0.15, wingTipStation.leadZ);
      winglet.rotation.z = -side * 0.22;
      visualGroup.add(winglet);
    } else if (aero.wingletStyle === 'raked') {
      const rakeLen = Math.max(1.8, halfSpan * 0.08);
      const rakeShape = new THREE.Shape();
      rakeShape.moveTo(0, wingTipStation.leadZ);
      rakeShape.lineTo(side * rakeLen, wingTipStation.leadZ + rakeLen * 1.45);
      rakeShape.lineTo(side * rakeLen, wingTipStation.leadZ + rakeLen * 1.45 + wingTipStation.chordM * 0.35);
      rakeShape.lineTo(0, wingTipStation.trailZ);
      rakeShape.closePath();
      const rakeGeo = new THREE.ExtrudeGeometry(rakeShape, { depth: Math.max(0.1, wingThick * 0.3), bevelEnabled: false });
      rakeGeo.rotateX(Math.PI / 2);
      const rake = new THREE.Mesh(rakeGeo, accentMat);
      rake.position.set(side * halfSpan, tipY, 0);
      rake.rotation.z = side * 0.14;
      visualGroup.add(rake);
    } else if (aero.wingletStyle === 'tip_rail') {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, wingTipStation.chordM * 1.65, 8), darkMetalMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(side * (halfSpan + 0.08), tipY, tipMidZ);
      visualGroup.add(rail);
    }
  };
  buildWingSide(-1);
  buildWingSide(1);

  // 7. Vertical Stabilizer(s) + Clearly Visible Articulated RUDDER(S)!
  const finH = Math.max(2.1, Math.min(12.2, r * (spec.isDoubleDeck ? 3.25 : 2.95)));
  const finRootChord = len * (isFighter ? 0.19 : 0.155);
  const finTipChord = finRootChord * (isFighter ? 0.42 : 0.48);
  const finSweepZ = finH * Math.tan(THREE.MathUtils.degToRad(isFighter ? 38 : spec.hasPropellers ? 20 : 34));
  const finThick = Math.max(0.15, r * 0.14);

  // Fixed forward vertical fin (front 70% chord) + articulated rudder (rear 30% chord)
  const finFixedShape = new THREE.Shape();
  finFixedShape.moveTo(0, 0);
  finFixedShape.lineTo(finRootChord * 0.7, 0);
  finFixedShape.lineTo(finSweepZ + finTipChord * 0.7, finH);
  finFixedShape.lineTo(finSweepZ, finH);
  finFixedShape.closePath();
  const finFixedGeo = new THREE.ExtrudeGeometry(finFixedShape, {
    depth: finThick,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  finFixedGeo.rotateY(-Math.PI / 2);
  finFixedGeo.translate(finThick * 0.5, 0, 0);

  const buildVerticalTailAssembly = (xPos: number, yPos: number, zPos: number, cantZRad: number) => {
    const finGroup = new THREE.Group();
    finGroup.position.set(xPos, yPos, zPos);
    finGroup.rotation.z = cantZRad;

    const fixedFin = new THREE.Mesh(finFixedGeo, tailMat);
    fixedFin.castShadow = true;
    finGroup.add(fixedFin);

    // Swept Rudder Hinge Assembly along trailing edge of fixed vertical fin
    const rBotZ = finRootChord * 0.7;
    const rTopZ = finSweepZ + finTipChord * 0.7;
    const rudderSlope = Math.atan2(rTopZ - rBotZ, finH);
    const rudderLen = Math.hypot(rTopZ - rBotZ, finH);
    const rudderChord = Math.max(0.35, ((finRootChord + finTipChord) * 0.5) * 0.32);

    const rudderHingeFrame = new THREE.Group();
    rudderHingeFrame.position.set(0, finH * 0.5, (rBotZ + rTopZ) * 0.5);
    rudderHingeFrame.rotation.x = rudderSlope;

    const seamBar = new THREE.Mesh(
      new THREE.BoxGeometry(finThick * 1.18, rudderLen * 0.94, Math.max(0.08, rudderChord * 0.16)),
      hingeSeamMat,
    );
    rudderHingeFrame.add(seamBar);

    const rudderPivot = new THREE.Group();
    rudderHingeFrame.add(rudderPivot);

    const rudderMesh = new THREE.Mesh(
      new THREE.BoxGeometry(finThick * 0.85, rudderLen * 0.88, rudderChord),
      controlSurfaceMat,
    );
    rudderMesh.position.set(0, 0, rudderChord * 0.5);
    rudderMesh.castShadow = true;
    rudderPivot.add(rudderMesh);

    finGroup.add(rudderHingeFrame);
    rudderPivots.push(rudderPivot);
    visualGroup.add(finGroup);
  };

  const finBaseZ = bodyLen * 0.42;
  if (spec.isTwinTail) {
    for (const side of [-1, 1]) {
      const twinX = spec.id === 'sr71' ? side * halfSpan * aero.engineSpanFractions[0] : side * (r * 1.18);
      const twinY = spec.id === 'sr71' ? wingMountY + aero.engineRadiusM * 0.75 : fuselageY + r * 0.25;
      const twinZ = spec.id === 'sr71' ? len * 0.16 : bodyLen * 0.34;
      const cantRad = -side * (spec.id === 'sr71' ? -0.26 : 0.32);
      buildVerticalTailAssembly(twinX, twinY, twinZ, cantRad);
    }
  } else {
    buildVerticalTailAssembly(0, fuselageY + r * 0.48 * bodyScaleY, finBaseZ, 0);
  }

  // 8. Swept Horizontal Stabilizers + Clearly Visible Articulated ELEVATORS!
  if (!isTaillessDelta) {
    const hStabHalfSpan = halfSpan * (isFighter ? 0.54 : 0.35);
    const hRootChord = len * (isFighter ? 0.13 : 0.095);
    const hTipChord = hRootChord * 0.46;
    const hSweepZ = hStabHalfSpan * Math.tan(THREE.MathUtils.degToRad(aero.hStabSweepDeg));
    const hStabY = spec.isTTail ? fuselageY + r * 0.48 * bodyScaleY + finH * 0.94 : fuselageY + r * 0.26 * bodyScaleY;
    const hStabZ = spec.isTTail ? finBaseZ + finSweepZ + finTipChord * 0.15 : bodyLen * 0.5 + tailConeLen * 0.24;
    const hThick = Math.max(0.11, r * 0.1);

    for (const side of [-1, 1] as const) {
      const hShape = new THREE.Shape();
      hShape.moveTo(0, 0);
      hShape.lineTo(side * hStabHalfSpan, hSweepZ);
      hShape.lineTo(side * hStabHalfSpan, hSweepZ + hTipChord * 0.68);
      hShape.lineTo(0, hRootChord * 0.68);
      hShape.closePath();

      const hGeo = new THREE.ExtrudeGeometry(hShape, {
        depth: hThick,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.025,
        bevelSegments: 2,
      });
      hGeo.rotateX(Math.PI / 2);
      const hMesh = new THREE.Mesh(hGeo, wingMat);
      hMesh.position.set(0, hStabY, hStabZ);
      hMesh.castShadow = true;
      visualGroup.add(hMesh);

      // Articulated Swept Elevator trailing edge
      const p0 = new THREE.Vector3(side * (spec.isTTail ? 0.15 : r * 0.35), hStabY - hThick * 0.45, hStabZ + hRootChord * 0.68);
      const p1 = new THREE.Vector3(side * hStabHalfSpan * 0.96, hStabY - hThick * 0.45, hStabZ + hSweepZ + hTipChord * 0.68);
      const pLeft = side === 1 ? p0 : p1;
      const pRight = side === 1 ? p1 : p0;
      const elevChord = Math.max(0.24, ((hRootChord + hTipChord) * 0.5) * 0.36);
      const { frame, pivot } = buildSweptSurface(pLeft, pRight, elevChord, hThick * 0.85, controlSurfaceMat);
      visualGroup.add(frame);
      elevatorPivots.push(pivot);
    }
  }

  // 9. Authentically Sized & Placed Engines (GE90/Trent, 4-Engine Superjumbos, Concorde Twin-Packs, SR-71 J58 Shock-Cones, Turboprops, Fighters)
  const buildPropellerHub = (propRadius: number, blades: number): THREE.Group => {
    const pGroup = new THREE.Group();
    const hub = new THREE.Mesh(new THREE.ConeGeometry(propRadius * 0.14, propRadius * 0.42, 12), metalMat);
    hub.rotation.x = -Math.PI / 2;
    pGroup.add(hub);

    const bladeGeo = new THREE.BoxGeometry(propRadius * 0.095, propRadius * 1.92, 0.045);
    for (let b = 0; b < blades; b++) {
      const blade = new THREE.Mesh(bladeGeo, darkMetalMat);
      blade.rotation.z = (b / blades) * Math.PI;
      pGroup.add(blade);
    }
    const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(propRadius, 20), propDiscMat);
    pGroup.add(blurDisc);
    propSpinners.push(pGroup);
    return pGroup;
  };

  if (spec.id === 'c172') {
    // Single nose-mounted propeller on blunt cowling
    const prop = buildPropellerHub(aero.propRadiusM, aero.propBlades);
    prop.position.set(0, fuselageY + aero.noseDroopYRatio * r, -(bodyLen * 0.5 + noseLen + 0.12));
    visualGroup.add(prop);
  } else if (aero.hasShockConeNacelles) {
    // SR-71 Blackbird iconic mid-wing huge cylindrical J58 engine nacelles with titanium shock cones!
    for (const side of [-1, 1]) {
      const frac = aero.engineSpanFractions[0];
      const st = evaluateWingSpanStation(spec, aero, frac);
      const engR = aero.engineRadiusM;
      const engL = aero.engineLengthM;
      const engGroup = new THREE.Group();
      engGroup.position.set(side * st.x, wingMountY + st.dihedralY - wingThick * 0.2, (st.leadZ + st.trailZ) * 0.52);

      const tube = new THREE.Mesh(new THREE.CylinderGeometry(engR, engR * 0.92, engL, 18), solidHullMat);
      tube.rotation.x = Math.PI / 2;
      tube.castShadow = true;
      engGroup.add(tube);

      const intakeRing = new THREE.Mesh(new THREE.TorusGeometry(engR * 0.96, engR * 0.08, 10, 18), metalMat);
      intakeRing.position.z = -engL * 0.5;
      engGroup.add(intakeRing);

      // Iconic forward-protruding titanium inlet shock spike cone
      const spike = new THREE.Mesh(new THREE.ConeGeometry(engR * 0.58, engL * 0.24, 16), darkMetalMat);
      spike.rotation.x = -Math.PI / 2;
      spike.position.z = -engL * 0.5 - engL * 0.08;
      engGroup.add(spike);

      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(engR * 0.88, engR * 0.72, engL * 0.16, 16), darkMetalMat);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.z = engL * 0.54;
      engGroup.add(nozzle);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(engR * 0.68, engL * 0.75, 12), afterburnerMat);
      flame.rotation.x = Math.PI / 2;
      flame.position.z = engL * 0.94;
      flame.visible = false;
      engGroup.add(flame);
      afterburnerCones.push(flame);

      visualGroup.add(engGroup);
    }
  } else if (aero.hasBoxyNacelles) {
    // Concorde twin-pack boxy underwing Olympus 593 rectangular nacelles (2 twin boxes = 4 engines!)
    for (const side of [-1, 1]) {
      const fIn = aero.engineSpanFractions[0];
      const fOut = aero.engineSpanFractions[1];
      const st = evaluateWingSpanStation(spec, aero, (fIn + fOut) * 0.5);
      const boxW = halfSpan * (fOut - fIn) + aero.engineRadiusM * 1.45;
      const boxH = aero.engineRadiusM * 1.48;
      const boxL = aero.engineLengthM;

      const boxGroup = new THREE.Group();
      boxGroup.position.set(side * st.x, wingMountY + st.dihedralY - boxH * 0.58, st.trailZ - boxL * 0.44);

      const housing = new THREE.Mesh(new THREE.BoxGeometry(boxW, boxH, boxL), solidHullMat);
      housing.castShadow = true;
      boxGroup.add(housing);

      const intakeFace = new THREE.Mesh(new THREE.BoxGeometry(boxW * 0.92, boxH * 0.76, 0.25), darkMetalMat);
      intakeFace.position.z = -boxL * 0.5 - 0.04;
      boxGroup.add(intakeFace);

      // Pair of circular exhaust nozzles, afterburners & thrust reverser clamshell buckets per nacelle box
      for (const nx of [-boxW * 0.24, boxW * 0.24]) {
        const noz = new THREE.Mesh(
          new THREE.CylinderGeometry(aero.engineRadiusM * 0.65, aero.engineRadiusM * 0.55, 1.4, 12),
          darkMetalMat,
        );
        noz.rotation.x = Math.PI / 2;
        noz.position.set(nx, 0, boxL * 0.54);
        boxGroup.add(noz);

        // Concorde clamshell thrust reverser buckets (top & bottom deflectors)
        const bucketGeo = new THREE.BoxGeometry(aero.engineRadiusM * 1.18, aero.engineRadiusM * 0.22, 1.25);
        const topBucket = new THREE.Mesh(bucketGeo, metalMat);
        topBucket.position.set(nx, aero.engineRadiusM * 0.58, boxL * 0.58);
        const botBucket = new THREE.Mesh(bucketGeo, metalMat);
        botBucket.position.set(nx, -aero.engineRadiusM * 0.58, boxL * 0.58);
        boxGroup.add(topBucket, botBucket);
        reverserBuckets.push({ top: topBucket, bot: botBucket });

        const flame = new THREE.Mesh(new THREE.ConeGeometry(aero.engineRadiusM * 0.52, 6.2, 10), afterburnerMat);
        flame.rotation.x = Math.PI / 2;
        flame.position.set(nx, 0, boxL * 0.54 + 3.4);
        flame.visible = false;
        boxGroup.add(flame);
        afterburnerCones.push(flame);
      }

      visualGroup.add(boxGroup);
    }
  } else if (isFighter) {
    // Fighter air intakes (ventral chin scoop on F-16; twin side stealth intakes on F-22 / Su-57)
    if (spec.id === 'f16') {
      const chinIntake = new THREE.Mesh(new THREE.BoxGeometry(r * 0.9, r * 0.52, len * 0.22), darkMetalMat);
      chinIntake.position.set(0, fuselageY - r * 0.62, -bodyLen * 0.22);
      visualGroup.add(chinIntake);
    } else {
      for (const side of [-1, 1]) {
        const intake = new THREE.Mesh(new THREE.BoxGeometry(r * 0.56, r * 0.48, len * 0.18), darkMetalMat);
        intake.position.set(side * r * 1.02, fuselageY - r * 0.14, -bodyLen * 0.22);
        visualGroup.add(intake);
      }
    }

    // Aft internal jet nozzle(s) with glowing afterburner flame cones
    const nozzleXs = spec.engines === 1 ? [0] : [-r * 0.62, r * 0.62];
    const nozR = aero.engineRadiusM;
    for (const nx of nozzleXs) {
      const nozzle = new THREE.Mesh(
        new THREE.CylinderGeometry(nozR, nozR * 0.82, aero.engineLengthM * 0.55, 16),
        darkMetalMat,
      );
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(nx, fuselageY, bodyLen * 0.5 + tailConeLen * 0.62);
      visualGroup.add(nozzle);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(nozR * 0.78, len * 0.26, 12), afterburnerMat);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(nx, fuselageY, bodyLen * 0.5 + tailConeLen * 0.62 + len * 0.16);
      flame.visible = false;
      visualGroup.add(flame);
      afterburnerCones.push(flame);
    }
  } else {
    // Commercial Underwing Turbofans, Rear Bizjet Engines (G650), or Wing-Mounted Turboprops (ATR72, C130)
    const engRadius = aero.engineRadiusM;
    const engLen = aero.engineLengthM;
    const engGeo = new THREE.CylinderGeometry(engRadius, engRadius * 0.86, engLen, 20);
    engGeo.rotateX(Math.PI / 2);
    const intakeGeo = new THREE.TorusGeometry(engRadius * 0.96, engRadius * 0.085, 10, 20);
    const fanGeo = new THREE.CircleGeometry(engRadius * 0.86, 18);
    const spinnerGeo = new THREE.ConeGeometry(engRadius * 0.22, engRadius * 0.42, 10);
    spinnerGeo.rotateX(-Math.PI / 2);
    const coreExhaustGeo = new THREE.CylinderGeometry(engRadius * 0.58, engRadius * 0.44, engLen * 0.28, 14);
    coreExhaustGeo.rotateX(Math.PI / 2);

    for (const side of [-1, 1]) {
      for (const frac of aero.engineSpanFractions) {
        const st = evaluateWingSpanStation(spec, aero, frac);
        const ex = spec.isRearEngines ? side * (r * 1.48) : side * st.x;
        const ez = spec.isRearEngines
          ? bodyLen * 0.34
          : spec.hasPropellers
            ? st.leadZ - engLen * 0.14
            : st.leadZ - engLen * 0.22;
        const ey = spec.isRearEngines
          ? fuselageY + r * 0.26
          : spec.isHighWing
            ? wingMountY + st.dihedralY - engRadius * 0.45
            : Math.max(engRadius + 0.48, wingMountY + st.dihedralY - wingThick * 0.6 - engRadius * 0.82);

        const engGroup = new THREE.Group();
        engGroup.position.set(ex, ey, ez);

        const nacelle = new THREE.Mesh(engGeo, solidHullMat);
        nacelle.castShadow = true;
        engGroup.add(nacelle);

        if (spec.hasPropellers) {
          const prop = buildPropellerHub(aero.propRadiusM, aero.propBlades);
          prop.position.z = -engLen * 0.5 - 0.18;
          engGroup.add(prop);
        } else {
          const intake = new THREE.Mesh(intakeGeo, metalMat);
          intake.position.z = -engLen * 0.5;
          engGroup.add(intake);

          const fan = new THREE.Mesh(fanGeo, darkMetalMat);
          fan.position.z = -engLen * 0.5 + 0.16;
          fan.rotation.y = Math.PI;
          engGroup.add(fan);

          const spinner = new THREE.Mesh(spinnerGeo, metalMat);
          spinner.position.z = -engLen * 0.5 + 0.08;
          engGroup.add(spinner);

          const coreExhaust = new THREE.Mesh(coreExhaustGeo, darkMetalMat);
          coreExhaust.position.z = engLen * 0.56;
          engGroup.add(coreExhaust);

          // 3D Translating Thrust Reverser Cowling Sleeve + Cascade Vane Band (slides aft when REV active!)
          if (caps.hasReverseThrust) {
            const cascadeBand = new THREE.Mesh(
              new THREE.CylinderGeometry(engRadius * 0.91, engRadius * 0.87, engLen * 0.28, 18),
              hingeSeamMat,
            );
            cascadeBand.rotation.x = Math.PI / 2;
            cascadeBand.position.z = engLen * 0.16;
            engGroup.add(cascadeBand);

            const sleeve = new THREE.Mesh(
              new THREE.CylinderGeometry(engRadius * 1.015, engRadius * 0.91, engLen * 0.36, 18),
              solidHullMat,
            );
            sleeve.rotation.x = Math.PI / 2;
            sleeve.position.z = engLen * 0.2;
            engGroup.add(sleeve);
            reverserSleeves.push({ mesh: sleeve, baseZ: engLen * 0.2, slideDistM: engLen * 0.24 });
          }
        }

        // Aerodynamic Pylon connecting engine cleanly to wing or rear fuselage
        if (spec.isRearEngines) {
          const pylon = new THREE.Mesh(new THREE.BoxGeometry(r * 0.72, engRadius * 0.35, engLen * 0.6), metalMat);
          pylon.position.set(-side * (r * 0.55), 0, 0);
          engGroup.add(pylon);
        } else {
          const pylonH = Math.max(engRadius * 0.55, Math.abs((wingMountY + st.dihedralY) - ey));
          const pylon = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.24, engRadius * 0.24), pylonH, engLen * 0.76), metalMat);
          pylon.position.set(0, pylonH * 0.5, engLen * 0.24);
          engGroup.add(pylon);
        }

        visualGroup.add(engGroup);
      }
    }
  }

  // 10. Retractable Tricycle Landing Gear — tires anchored mathematically at EXACT y = 0.00m
  const gearGroup = new THREE.Group();
  gearGroup.name = 'landing_gear';
  visualGroup.add(gearGroup);

  const tireRadius = Math.max(0.24, Math.min(0.72, spec.gearHeightM * 0.14));
  const strutHeight = Math.max(0.75, fuselageY - r * 0.6 - tireRadius);

  const buildGearStrut = (gx: number, gz: number, wheelsPerSide: number, singleWheel = false) => {
    const strutGroup = new THREE.Group();
    strutGroup.position.set(gx, 0, gz);

    const strutMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.06, tireRadius * 0.22), Math.max(0.05, tireRadius * 0.18), strutHeight, 10),
      metalMat,
    );
    strutMesh.position.y = tireRadius + strutHeight / 2;
    strutMesh.castShadow = true;
    strutGroup.add(strutMesh);

    const wheelGeo = new THREE.CylinderGeometry(tireRadius, tireRadius, Math.max(0.16, tireRadius * 0.55), 14);
    wheelGeo.rotateZ(Math.PI / 2);

    if (singleWheel) {
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.name = 'wheel_tire';
      wheel.position.set(0, tireRadius, 0);
      strutGroup.add(wheel);
    } else {
      const axle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.07, Math.max(0.55, tireRadius * 1.45), 8),
        darkMetalMat,
      );
      axle.rotation.z = Math.PI / 2;
      axle.position.y = tireRadius;
      strutGroup.add(axle);

      for (let row = 0; row < wheelsPerSide; row++) {
        const zOff = wheelsPerSide === 1 ? 0 : (row - 0.5) * tireRadius * 2.15;
        for (const sx of [-tireRadius * 0.58, tireRadius * 0.58]) {
          const wheel = new THREE.Mesh(wheelGeo, tireMat);
          wheel.name = 'wheel_tire';
          wheel.position.set(sx, tireRadius, zOff);
          wheel.castShadow = true;
          strutGroup.add(wheel);
        }
      }
    }
    return strutGroup;
  };

  const singleWheel = spec.id === 'c172' || isFighter;
  const bogieRows = spec.category === 'Superjumbo' || spec.category === 'Wide-body' ? 2 : 1;
  gearGroup.add(buildGearStrut(0, -(bodyLen * 0.44), 1, singleWheel));
  gearGroup.add(buildGearStrut(-Math.max(1.2, span * 0.115), len * 0.05, bogieRows, singleWheel));
  gearGroup.add(buildGearStrut(Math.max(1.2, span * 0.115), len * 0.05, bogieRows, singleWheel));

  // 11. Complete 3D Aircraft Exterior Lighting System (Anchored to EXACT swept & dihedral wingtips!)
  const bulbR = Math.max(0.16, r * 0.13);
  const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const strobeLight = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 1.1, 8, 8), strobeMat);
  strobeLight.position.set(0, fuselageY + r * 0.55 * bodyScaleY + finH, finBaseZ + finSweepZ + finTipChord * 0.7);
  visualGroup.add(strobeLight);

  const wingTipX = halfSpan;
  const wingTipZ = (wingTipStation.leadZ + wingTipStation.trailZ) * 0.5;
  const wingTipY = wingMountY + wingTipStation.dihedralY;

  // Wingtip White Strobe Lights (double-flash synchronized with tail strobe)
  const strobeGroup = new THREE.Group();
  strobeGroup.name = 'lights_strobe';
  const strobeHaloMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  for (const side of [-1, 1]) {
    const tipBulb = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 1.12, 8, 8), strobeMat);
    tipBulb.position.set(side * wingTipX, wingTipY + 0.08, wingTipStation.trailZ - 0.12);
    strobeGroup.add(tipBulb);
    const tipHalo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 2.9, 10, 10), strobeHaloMat);
    tipHalo.position.copy(tipBulb.position);
    strobeGroup.add(tipHalo);
  }
  const tailStrobeHalo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 2.6, 10, 10), strobeHaloMat);
  tailStrobeHalo.position.copy(strobeLight.position);
  strobeGroup.add(tailStrobeHalo);
  visualGroup.add(strobeGroup);

  // Navigation / Position Lights: Port (Red), Starboard (Green), Tail (White)
  const navGroup = new THREE.Group();
  navGroup.name = 'lights_nav';
  const navRedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const navRedHaloMat = new THREE.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.42, depthWrite: false });
  const navGreenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const navGreenHaloMat = new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.42, depthWrite: false });
  const navWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  const portNav = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 1.0, 8, 8), navRedMat);
  portNav.position.set(-wingTipX, wingTipY, wingTipStation.leadZ + 0.15);
  navGroup.add(portNav);
  const portHalo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 2.3, 8, 8), navRedHaloMat);
  portHalo.position.copy(portNav.position);
  navGroup.add(portHalo);

  const stbdNav = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 1.0, 8, 8), navGreenMat);
  stbdNav.position.set(wingTipX, wingTipY, wingTipStation.leadZ + 0.15);
  navGroup.add(stbdNav);
  const stbdHalo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 2.3, 8, 8), navGreenHaloMat);
  stbdHalo.position.copy(stbdNav.position);
  navGroup.add(stbdHalo);

  const aftNav = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 0.9, 8, 8), navWhiteMat);
  aftNav.position.set(0, fuselageY + r * 0.18, bodyLen * 0.5 + tailConeLen * 0.92);
  navGroup.add(aftNav);
  visualGroup.add(navGroup);

  // Anti-Collision Red Rotating Beacons (Top Spine + Lower Belly)
  const beaconGroup = new THREE.Group();
  beaconGroup.name = 'lights_beacon';
  const beaconCoreMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
  const beaconGlowMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55, depthWrite: false });
  for (const by of [fuselageY + r * 1.06, fuselageY - r * 1.04]) {
    const bCore = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 1.1, 8, 8), beaconCoreMat);
    bCore.position.set(0, by, -bodyLen * 0.08);
    beaconGroup.add(bCore);
    const bGlow = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 3.0, 10, 10), beaconGlowMat);
    bGlow.position.copy(bCore.position);
    beaconGroup.add(bGlow);
  }
  visualGroup.add(beaconGroup);

  // Forward Landing Lights (emissive wing-root lamp lenses ONLY — zero visible 3D cone in mid-air; ground pool is projected separately onto terrain!)
  const landingGroup = new THREE.Group();
  landingGroup.name = 'lights_landing';
  const ldgBulbMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
  const ldgHaloMat = new THREE.MeshBasicMaterial({
    color: 0xfef3c7,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (const side of [-1, 1]) {
    const lx = side * Math.max(r * 1.45, span * 0.14);
    const ly = fuselageY - r * 0.22;
    const lz = -bodyLen * 0.12;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 1.15, 8, 8), ldgBulbMat);
    bulb.position.set(lx, ly, lz);
    landingGroup.add(bulb);
    const lensHalo = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 2.1, 8, 8), ldgHaloMat);
    lensHalo.position.set(lx, ly, lz);
    landingGroup.add(lensHalo);
  }
  visualGroup.add(landingGroup);

  // Nose-Gear Taxi Light (emissive nose-strut lamp lens ONLY — retracts with gear; ground pool projected onto terrain!)
  const taxiGroup = new THREE.Group();
  taxiGroup.name = 'lights_taxi';
  const taxiBulbMat = new THREE.MeshBasicMaterial({ color: 0xf0f9ff });
  const taxiBulb = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 0.95, 8, 8), taxiBulbMat);
  taxiBulb.position.set(0, tireRadius + strutHeight * 0.58, -(bodyLen * 0.44) - 0.25);
  taxiGroup.add(taxiBulb);
  gearGroup.add(taxiGroup);

  // Wing Inspection & Tail Logo Illumination (soft radial wash + stabilizer bulbs, zero hard box edges)
  const wingLogoGroup = new THREE.Group();
  wingLogoGroup.name = 'lights_wing_logo';
  let logoWashTex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255, 250, 220, 0.95)');
      grad.addColorStop(0.45, 'rgba(254, 243, 199, 0.35)');
      grad.addColorStop(1, 'rgba(254, 243, 199, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      logoWashTex = new THREE.CanvasTexture(c);
    }
  }
  const logoWashMat = new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    map: logoWashTex,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (const side of [-1, 1]) {
    // Soft circular light wash hugging each side of the vertical tail fin
    const wash = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.14, finH * 0.68), logoWashMat);
    wash.position.set(side * (finThick * 0.6 + 0.12), fuselageY + r * 0.55 * bodyScaleY + finH * 0.48, finBaseZ + finSweepZ * 0.5 + finRootChord * 0.36);
    wash.rotation.y = side * (Math.PI / 2);
    wingLogoGroup.add(wash);

    // Subtle stabilizer-mounted tail logo lamp bulb + forward wing inspection bulb
    const tailLamp = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 0.72, 6, 6), ldgBulbMat);
    tailLamp.position.set(side * (r * 0.95), fuselageY + r * 0.1, finBaseZ + finRootChord * 0.25);
    wingLogoGroup.add(tailLamp);

    const wingInspLamp = new THREE.Mesh(new THREE.SphereGeometry(bulbR * 0.68, 6, 6), ldgBulbMat);
    wingInspLamp.position.set(side * (r * 0.96), fuselageY + r * 0.05, -bodyLen * 0.16);
    wingLogoGroup.add(wingInspLamp);
  }
  visualGroup.add(wingLogoGroup);

  let currentLights: AircraftLightsState = createDefaultAircraftLights(false);
  let lastPowerOn = true;

  // 12. Soft Radial Ground Contact Shadow Disc (y = 0.03 to prevent Z-fighting)
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.9, len * 0.95), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  // 13. Prominent 3D Sonic Boom Prandtl-Glauert Vapor Cone + Double Oblique Mach Shockwave Rings
  const sonicBoomGroup = new THREE.Group();
  sonicBoomGroup.name = 'sonic_boom_cone';
  sonicBoomGroup.visible = false;
  sonicBoomGroup.position.set(0, fuselageY, -len * 0.04);

  const vaporRadius = Math.max(span * 0.62, r * 5.2);
  const vaporLen = Math.max(len * 0.56, 14);
  const outerConeGeo = new THREE.ConeGeometry(vaporRadius, vaporLen, 32, 1, true);
  outerConeGeo.rotateX(-Math.PI / 2);
  const outerConeMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outerCone = new THREE.Mesh(outerConeGeo, outerConeMat);
  outerCone.position.z = vaporLen * 0.35;
  sonicBoomGroup.add(outerCone);

  const innerConeGeo = new THREE.ConeGeometry(vaporRadius * 0.68, vaporLen * 0.72, 28, 1, true);
  innerConeGeo.rotateX(-Math.PI / 2);
  const innerConeMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const innerCone = new THREE.Mesh(innerConeGeo, innerConeMat);
  innerCone.position.z = vaporLen * 0.2;
  sonicBoomGroup.add(innerCone);

  const shockRing1Mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const shockRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(vaporRadius * 0.88, Math.max(0.24, r * 0.14), 10, 36),
    shockRing1Mat,
  );
  shockRing1.position.z = vaporLen * 0.68;
  sonicBoomGroup.add(shockRing1);

  const shockRing2Mat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const shockRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(vaporRadius * 1.12, Math.max(0.18, r * 0.1), 10, 36),
    shockRing2Mat,
  );
  shockRing2.position.z = vaporLen * 0.92;
  sonicBoomGroup.add(shockRing2);
  root.add(sonicBoomGroup);

  let sonicPulsePhase = 0;

  const rig: AircraftRig = {
    root,
    visualGroup,
    gearGroup,
    contactShadow,
    strobeLight,
    customGlbLoaded: false,
    setGearDeploy(deploy: number) {
      const clamped = Math.max(0, Math.min(1, deploy));
      gearGroup.visible = clamped > 0.05;
      gearGroup.scale.y = Math.max(0.05, clamped);
      gearGroup.position.y = (1 - clamped) * (fuselageY - r * 0.5);
    },
    setStrobePhase(t: number) {
      this.setLights(currentLights, t, lastPowerOn);
    },
    setLights(lights: AircraftLightsState, t: number, electricalPowerOn: boolean) {
      currentLights = lights;
      lastPowerOn = electricalPowerOn;
      if (!electricalPowerOn) {
        strobeLight.visible = false;
        strobeGroup.visible = false;
        navGroup.visible = false;
        beaconGroup.visible = false;
        landingGroup.visible = false;
        taxiGroup.visible = false;
        wingLogoGroup.visible = false;
        return;
      }

      // Authentic aviation double-flash strobe (1.25s cycle: 2 crisp bursts)
      const strobeCycle = t % 1.25;
      const strobeFlash =
        lights.strobe &&
        ((strobeCycle >= 0 && strobeCycle < 0.08) || (strobeCycle >= 0.17 && strobeCycle < 0.25));
      strobeLight.visible = strobeFlash;
      strobeGroup.visible = strobeFlash;

      // Rotating anti-collision red beacon (1.1s smooth pulse)
      const bcnPhase = (t % 1.1) / 1.1;
      const bcnPulse = lights.beacon && bcnPhase < 0.28;
      beaconGroup.visible = bcnPulse;
      if (bcnPulse) {
        beaconGlowMat.opacity = 0.25 + Math.sin((bcnPhase / 0.28) * Math.PI) * 0.55;
      }

      navGroup.visible = lights.nav;
      landingGroup.visible = lights.landing;
      taxiGroup.visible = lights.taxi && gearGroup.visible;
      wingLogoGroup.visible = lights.wingLogo;
    },
    setControlSurfaces(inputs: ControlSurfaceInputs, dt = 0.016) {
      const target = computeControlSurfaceDeflections(aero, inputs);
      const fastLerp = Math.min(1, dt * 14);
      const slowLerp = Math.min(1, dt * 4.5);

      for (const p of leftAileronPivots) {
        p.rotation.x += (target.leftAileronRad - p.rotation.x) * fastLerp;
      }
      for (const p of rightAileronPivots) {
        p.rotation.x += (target.rightAileronRad - p.rotation.x) * fastLerp;
      }
      for (const f of flapPivots) {
        f.pivot.rotation.x += (target.flapPitchRad - f.pivot.rotation.x) * slowLerp;
        const targetZ = f.baseZ + target.flapExtendFactor * f.maxSlideM;
        f.pivot.position.z += (targetZ - f.pivot.position.z) * slowLerp;
      }
      for (const p of leftSpoilerPivots) {
        p.rotation.x += (target.leftSpoilerRad - p.rotation.x) * fastLerp;
      }
      for (const p of rightSpoilerPivots) {
        p.rotation.x += (target.rightSpoilerRad - p.rotation.x) * fastLerp;
      }
      for (const p of elevatorPivots) {
        p.rotation.x += (target.elevatorRad - p.rotation.x) * fastLerp;
      }
      for (const p of rudderPivots) {
        p.rotation.y += (target.rudderRad - p.rotation.y) * fastLerp;
      }
      if (aero.hasDroopNose) {
        nosePivot.rotation.x += (target.droopNoseRad - nosePivot.rotation.x) * slowLerp;
        if (concordeVisorGroup) {
          const targetVisorY = visorBaseY - (1 - target.visorDeploy01) * (r * 0.52);
          concordeVisorGroup.position.y += (targetVisorY - concordeVisorGroup.position.y) * slowLerp;
          concordeVisorGroup.scale.y = Math.max(0.18, 0.25 + target.visorDeploy01 * 0.75);
        }
      }
    },
    setEngineVisuals(dt: number, n1Pct: number, throttle: number) {
      if (propSpinners.length > 0) {
        const spinRadSec = n1Pct < 5 ? 0 : 10 + (n1Pct / 100) * 58;
        for (const p of propSpinners) {
          p.rotation.z += spinRadSec * dt;
        }
      }
      if (afterburnerCones.length > 0) {
        const burnerOn = throttle > 0.78 && n1Pct > 80;
        for (const cone of afterburnerCones) {
          cone.visible = burnerOn;
          if (burnerOn) {
            const flicker = 0.85 + Math.random() * 0.32;
            cone.scale.set(1, 0.7 + throttle * 0.6 * flicker, 1);
          }
        }
      }
    },
    setReverseThrust(deploy: number) {
      const d = Math.max(0, Math.min(1, deploy));
      for (const s of reverserSleeves) {
        s.mesh.position.z = s.baseZ + d * s.slideDistM;
      }
      for (const b of reverserBuckets) {
        b.top.rotation.x = d * 0.78;
        b.bot.rotation.x = -d * 0.78;
      }
    },
    setThermalGlow(thermalRatio: number) {
      const glow = Math.max(0, Math.min(1, (thermalRatio - 0.72) / 0.28));
      if (glow > 0.01) {
        radomeMat.emissive.setRGB(glow * 1.0, glow * 0.34, glow * 0.05);
        radomeMat.emissiveIntensity = glow * 2.2;
        wingMat.emissive.setRGB(glow * 0.9, glow * 0.24, glow * 0.03);
        wingMat.emissiveIntensity = glow * 1.5;
        solidHullMat.emissive.setRGB(glow * 0.75, glow * 0.18, glow * 0.02);
        solidHullMat.emissiveIntensity = glow * 1.1;
      } else if (radomeMat.emissiveIntensity > 0) {
        radomeMat.emissive.setHex(0x000000);
        radomeMat.emissiveIntensity = 0;
        wingMat.emissive.setHex(0x000000);
        wingMat.emissiveIntensity = 0;
        solidHullMat.emissive.setHex(0x000000);
        solidHullMat.emissiveIntensity = 0;
      }
    },
    setSonicBoom(mach: number, dt: number) {
      const active = mach >= 0.96;
      sonicBoomGroup.visible = active;
      if (!active) return;

      sonicPulsePhase += dt * 16;
      // Peak condensation cloud density around transonic Mach 0.98–1.18, sharper oblique Mach cone above Mach 1.2
      const transonicPeak = Math.exp(-Math.pow((mach - 1.03) / 0.24, 2));
      const sustainedCone = mach >= 1.0 ? 0.42 : 0;
      const intensity = Math.min(1, transonicPeak * 0.95 + sustainedCone);

      // Mach angle mu = asin(1 / M): narrower cone as Mach climbs!
      const sinMu = 1 / Math.max(1.02, mach);
      const radialScale = THREE.MathUtils.clamp(sinMu * 1.18, 0.46, 1.15);
      const pulse = 1 + Math.sin(sonicPulsePhase) * 0.045;

      outerCone.scale.set(radialScale * pulse, radialScale * pulse, 1 + (mach - 0.96) * 0.28);
      innerCone.scale.set(radialScale * 0.94, radialScale * 0.94, 1.02);
      outerConeMat.opacity = intensity * 0.46;
      innerConeMat.opacity = intensity * 0.62;

      const ringCycle = (sonicPulsePhase * 0.14) % 1;
      shockRing1.scale.setScalar(radialScale * (0.86 + ringCycle * 0.35));
      shockRing1.position.z = vaporLen * (0.45 + ringCycle * 0.55);
      shockRing1Mat.opacity = (1 - ringCycle) * intensity * 0.75;

      const ringCycle2 = (ringCycle + 0.5) % 1;
      shockRing2.scale.setScalar(radialScale * (0.86 + ringCycle2 * 0.42));
      shockRing2.position.z = vaporLen * (0.55 + ringCycle2 * 0.65);
      shockRing2Mat.opacity = (1 - ringCycle2) * intensity * 0.52;
    },
    dispose() {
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
      shadowTex.dispose();
      liveryTex.dispose();
      logoWashTex?.dispose();
    },
  };

  return rig;
}

/**
 * Loads a custom .glb (from GitHub public/models/aircraft/ or user local File upload),
 * aligns its landing gear tires to exact y = 0.00m, and swaps it into the active AircraftRig.
 */
export async function loadCustomGlbIntoRig(
  rig: AircraftRig,
  spec: AircraftSpec,
  sourceUrl: string,
  calibration?: { scale?: number; rotationYDeg?: number; gearOffsetY?: number },
): Promise<boolean> {
  try {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      gltfLoader.load(sourceUrl, resolve, undefined, reject);
    });
    const aligned = alignAircraftGearToGround(gltf.scene, spec, calibration);
    while (rig.visualGroup.children.length > 0) {
      rig.visualGroup.remove(rig.visualGroup.children[0]);
    }
    rig.visualGroup.add(aligned);
    rig.customGlbLoaded = true;
    return true;
  } catch (err) {
    console.warn('Failed to load custom GLB aircraft:', err);
    return false;
  }
}
