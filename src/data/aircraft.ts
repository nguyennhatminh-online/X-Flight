export type AircraftId =
  | 'a320'
  | 'a321'
  | 'a350'
  | 'b737'
  | 'concorde'
  | 'b747'
  | 'b767'
  | 'b777'
  | 'b787'
  | 'a330'
  | 'a340'
  | 'a380'
  | 'g650'
  | 'c172'
  | 'atr72'
  | 'c130'
  | 'f16'
  | 'f22'
  | 'su57'
  | 'sr71';

export type PropulsionClass = 'prop' | 'jet' | 'military' | 'supersonic';
export type CockpitLayout = 'airliner-sidestick' | 'airliner-yoke' | 'prop-ga' | 'fighter-hud';
export type AvionicsStyle = 'analog' | 'hybrid' | 'glass';

export interface AircraftSpec {
  id: AircraftId;
  name: string;
  shortName: string;
  manufacturer:
    | 'Airbus'
    | 'Boeing'
    | 'Aérospatiale/BAC'
    | 'Cessna'
    | 'ATR'
    | 'Lockheed Martin'
    | 'Gulfstream'
    | 'Sukhoi';
  category:
    | 'Narrow-body'
    | 'Wide-body'
    | 'Superjumbo'
    | 'Business Jet'
    | 'Propeller'
    | 'Turboprop'
    | 'Military Transport'
    | 'Fighter Jet'
    | 'Supersonic';
  propulsion: PropulsionClass;
  cockpitLayout: CockpitLayout;
  controlType: 'sidestick' | 'yoke';
  engines: 1 | 2 | 4;
  wingspanM: number;
  lengthM: number;
  fuselageRadiusM: number;
  /** Exact vertical clearance from runway ground (y=0) to fuselage centerline when landing gear is extended */
  gearHeightM: number;
  wingSweepDeg: number;
  isDeltaWing?: boolean;
  isDoubleDeck?: boolean;
  hasUpperHump?: boolean;
  isHighWing?: boolean;
  isTTail?: boolean;
  isTwinTail?: boolean;
  isRearEngines?: boolean;
  hasPropellers?: boolean;
  hasAfterburner?: boolean;
  /** Structural hull durability (26 for light Cessna .. 130 for armored military/heavy) */
  structuralDurability: number;
  /** Relative structural impact mass factor (0.25 light prop .. 3.4 superjumbo) */
  massFactor: number;
  maxSpeedKt: number;
  maxMach: number;
  cruiseSpeedKt: number;
  rotateSpeedKt: number;
  stallSpeedKt: number;
  ceilingFt: number;
  maxThrustAccelMs2: number;
  pitchAuthority: number;
  rollAuthority: number;
  liveryPrimary: string;
  liveryAccent: string;
  liveryTail: string;
  cockpitOffset: [number, number, number];
  glbFileName: string;
  glbGearOffsetY: number;
  /** Whether the aircraft avionics suite supports CAT III ILS Autoland (auto-flare + rollout) */
  autolandCapable?: boolean;
  /** Cockpit instrumentation style: analog (steam dials), hybrid (EFIS + analog cluster), or full glass */
  avionicsStyle?: AvionicsStyle;
  /** True for 3-crew aircraft featuring a dedicated 3D Flight Engineer side station (Concorde, B747, C-130) */
  hasFlightEngineer?: boolean;
}

export const AIRCRAFT_FLEET: AircraftSpec[] = [
  // ==================== COMMERCIAL JETS ====================
  {
    id: 'a320',
    name: 'Airbus A320neo',
    shortName: 'A320',
    manufacturer: 'Airbus',
    category: 'Narrow-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-sidestick',
    controlType: 'sidestick',
    engines: 2,
    wingspanM: 35.8,
    lengthM: 37.6,
    fuselageRadiusM: 1.98,
    gearHeightM: 3.4,
    wingSweepDeg: 25,
    structuralDurability: 76,
    massFactor: 1.15,
    maxSpeedKt: 470,
    maxMach: 0.82,
    cruiseSpeedKt: 447,
    rotateSpeedKt: 138,
    stallSpeedKt: 112,
    ceilingFt: 39800,
    maxThrustAccelMs2: 3.45,
    pitchAuthority: 1.05,
    rollAuthority: 1.35,
    liveryPrimary: '#f1f5f9',
    liveryAccent: '#0284c7',
    liveryTail: '#0369a1',
    cockpitOffset: [0, 0.78, -14.8],
    glbFileName: 'a320.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'a321',
    name: 'Airbus A321neo',
    shortName: 'A321',
    manufacturer: 'Airbus',
    category: 'Narrow-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-sidestick',
    controlType: 'sidestick',
    engines: 2,
    wingspanM: 35.8,
    lengthM: 44.5,
    fuselageRadiusM: 1.98,
    gearHeightM: 3.45,
    wingSweepDeg: 25,
    structuralDurability: 78,
    massFactor: 1.3,
    maxSpeedKt: 475,
    maxMach: 0.82,
    cruiseSpeedKt: 450,
    rotateSpeedKt: 145,
    stallSpeedKt: 118,
    ceilingFt: 39800,
    maxThrustAccelMs2: 3.3,
    pitchAuthority: 0.98,
    rollAuthority: 1.25,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#0d9488',
    liveryTail: '#0f766e',
    cockpitOffset: [0, 0.78, -18.2],
    glbFileName: 'a321.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'b737',
    name: 'Boeing 737 MAX 8',
    shortName: 'B737',
    manufacturer: 'Boeing',
    category: 'Narrow-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 2,
    wingspanM: 35.9,
    lengthM: 39.5,
    fuselageRadiusM: 1.88,
    gearHeightM: 3.15,
    wingSweepDeg: 25,
    structuralDurability: 75,
    massFactor: 1.15,
    maxSpeedKt: 465,
    maxMach: 0.79,
    cruiseSpeedKt: 445,
    rotateSpeedKt: 140,
    stallSpeedKt: 114,
    ceilingFt: 41000,
    maxThrustAccelMs2: 3.4,
    pitchAuthority: 1.08,
    rollAuthority: 1.4,
    liveryPrimary: '#f1f5f9',
    liveryAccent: '#1d4ed8',
    liveryTail: '#1e3a8a',
    cockpitOffset: [0, 0.72, -15.9],
    glbFileName: 'b737.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'a350',
    name: 'Airbus A350-1000 XWB',
    shortName: 'A350',
    manufacturer: 'Airbus',
    category: 'Wide-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-sidestick',
    controlType: 'sidestick',
    engines: 2,
    wingspanM: 64.75,
    lengthM: 73.79,
    fuselageRadiusM: 2.98,
    gearHeightM: 4.85,
    wingSweepDeg: 31.9,
    structuralDurability: 92,
    massFactor: 2.4,
    maxSpeedKt: 516,
    maxMach: 0.89,
    cruiseSpeedKt: 490,
    rotateSpeedKt: 155,
    stallSpeedKt: 124,
    ceilingFt: 43100,
    maxThrustAccelMs2: 3.3,
    pitchAuthority: 0.88,
    rollAuthority: 1.02,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#0f172a',
    liveryTail: '#0284c7',
    cockpitOffset: [0, 1.25, -30.0],
    glbFileName: 'a350.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'b747',
    name: 'Boeing 747-8 Intercontinental',
    shortName: 'B747',
    manufacturer: 'Boeing',
    category: 'Superjumbo',
    propulsion: 'jet',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 4,
    wingspanM: 68.4,
    lengthM: 76.3,
    fuselageRadiusM: 3.25,
    gearHeightM: 5.1,
    wingSweepDeg: 37.5,
    hasUpperHump: true,
    structuralDurability: 104,
    massFactor: 3.1,
    maxSpeedKt: 533,
    maxMach: 0.86,
    cruiseSpeedKt: 493,
    rotateSpeedKt: 162,
    stallSpeedKt: 132,
    ceilingFt: 43100,
    maxThrustAccelMs2: 3.05,
    pitchAuthority: 0.78,
    rollAuthority: 0.88,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#0369a1',
    liveryTail: '#0c4a6e',
    cockpitOffset: [0, 3.25, -26.5],
    glbFileName: 'b747.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'b767',
    name: 'Boeing 767-300ER',
    shortName: 'B767',
    manufacturer: 'Boeing',
    category: 'Wide-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 2,
    wingspanM: 47.6,
    lengthM: 54.9,
    fuselageRadiusM: 2.52,
    gearHeightM: 4.1,
    wingSweepDeg: 31.5,
    structuralDurability: 84,
    massFactor: 1.75,
    maxSpeedKt: 490,
    maxMach: 0.86,
    cruiseSpeedKt: 460,
    rotateSpeedKt: 148,
    stallSpeedKt: 120,
    ceilingFt: 43100,
    maxThrustAccelMs2: 3.25,
    pitchAuthority: 0.92,
    rollAuthority: 1.12,
    liveryPrimary: '#f1f5f9',
    liveryAccent: '#2563eb',
    liveryTail: '#1e40af',
    cockpitOffset: [0, 1.05, -22.2],
    glbFileName: 'b767.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'b777',
    name: 'Boeing 777-300ER',
    shortName: 'B777',
    manufacturer: 'Boeing',
    category: 'Wide-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 2,
    wingspanM: 64.8,
    lengthM: 73.9,
    fuselageRadiusM: 3.1,
    gearHeightM: 4.95,
    wingSweepDeg: 31.6,
    structuralDurability: 96,
    massFactor: 2.6,
    maxSpeedKt: 512,
    maxMach: 0.89,
    cruiseSpeedKt: 482,
    rotateSpeedKt: 158,
    stallSpeedKt: 128,
    ceilingFt: 43100,
    maxThrustAccelMs2: 3.2,
    pitchAuthority: 0.84,
    rollAuthority: 0.96,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#0f766e',
    liveryTail: '#115e59',
    cockpitOffset: [0, 1.35, -30.5],
    glbFileName: 'b777.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'b787',
    name: 'Boeing 787-9 Dreamliner',
    shortName: 'B787',
    manufacturer: 'Boeing',
    category: 'Wide-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 2,
    wingspanM: 60.1,
    lengthM: 62.8,
    fuselageRadiusM: 2.88,
    gearHeightM: 4.55,
    wingSweepDeg: 32.2,
    structuralDurability: 90,
    massFactor: 2.1,
    maxSpeedKt: 515,
    maxMach: 0.9,
    cruiseSpeedKt: 488,
    rotateSpeedKt: 152,
    stallSpeedKt: 122,
    ceilingFt: 43000,
    maxThrustAccelMs2: 3.35,
    pitchAuthority: 0.9,
    rollAuthority: 1.05,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#0ea5e9',
    liveryTail: '#0284c7',
    cockpitOffset: [0, 1.2, -25.8],
    glbFileName: 'b787.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'a330',
    name: 'Airbus A330-900neo',
    shortName: 'A330',
    manufacturer: 'Airbus',
    category: 'Wide-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-sidestick',
    controlType: 'sidestick',
    engines: 2,
    wingspanM: 64.0,
    lengthM: 63.7,
    fuselageRadiusM: 2.82,
    gearHeightM: 4.65,
    wingSweepDeg: 30,
    structuralDurability: 88,
    massFactor: 2.1,
    maxSpeedKt: 496,
    maxMach: 0.86,
    cruiseSpeedKt: 470,
    rotateSpeedKt: 150,
    stallSpeedKt: 122,
    ceilingFt: 41450,
    maxThrustAccelMs2: 3.15,
    pitchAuthority: 0.88,
    rollAuthority: 1.02,
    liveryPrimary: '#f1f5f9',
    liveryAccent: '#d97706',
    liveryTail: '#b45309',
    cockpitOffset: [0, 1.15, -26.2],
    glbFileName: 'a330.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'a340',
    name: 'Airbus A340-600',
    shortName: 'A340',
    manufacturer: 'Airbus',
    category: 'Wide-body',
    propulsion: 'jet',
    cockpitLayout: 'airliner-sidestick',
    controlType: 'sidestick',
    engines: 4,
    wingspanM: 63.45,
    lengthM: 75.36,
    fuselageRadiusM: 2.82,
    gearHeightM: 4.75,
    wingSweepDeg: 31.1,
    structuralDurability: 94,
    massFactor: 2.65,
    maxSpeedKt: 500,
    maxMach: 0.86,
    cruiseSpeedKt: 475,
    rotateSpeedKt: 156,
    stallSpeedKt: 127,
    ceilingFt: 41100,
    maxThrustAccelMs2: 2.95,
    pitchAuthority: 0.82,
    rollAuthority: 0.94,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#9333ea',
    liveryTail: '#6b21a8',
    cockpitOffset: [0, 1.15, -31.8],
    glbFileName: 'a340.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'a380',
    name: 'Airbus A380-800',
    shortName: 'A380',
    manufacturer: 'Airbus',
    category: 'Superjumbo',
    propulsion: 'jet',
    cockpitLayout: 'airliner-sidestick',
    controlType: 'sidestick',
    engines: 4,
    wingspanM: 79.75,
    lengthM: 72.72,
    fuselageRadiusM: 3.6,
    gearHeightM: 5.55,
    wingSweepDeg: 33.5,
    isDoubleDeck: true,
    structuralDurability: 112,
    massFactor: 3.45,
    maxSpeedKt: 518,
    maxMach: 0.89,
    cruiseSpeedKt: 488,
    rotateSpeedKt: 160,
    stallSpeedKt: 130,
    ceilingFt: 43000,
    maxThrustAccelMs2: 2.9,
    pitchAuthority: 0.72,
    rollAuthority: 0.8,
    liveryPrimary: '#ffffff',
    liveryAccent: '#b91c1c',
    liveryTail: '#991b1b',
    cockpitOffset: [0, 1.65, -28.0],
    glbFileName: 'a380.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'g650',
    name: 'Gulfstream G650ER',
    shortName: 'G650',
    manufacturer: 'Gulfstream',
    category: 'Business Jet',
    propulsion: 'jet',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 2,
    wingspanM: 30.4,
    lengthM: 30.4,
    fuselageRadiusM: 1.35,
    gearHeightM: 2.45,
    wingSweepDeg: 33,
    isTTail: true,
    isRearEngines: true,
    structuralDurability: 62,
    massFactor: 0.78,
    maxSpeedKt: 530,
    maxMach: 0.925,
    cruiseSpeedKt: 516,
    rotateSpeedKt: 132,
    stallSpeedKt: 102,
    ceilingFt: 51000,
    maxThrustAccelMs2: 4.1,
    pitchAuthority: 1.22,
    rollAuthority: 1.55,
    liveryPrimary: '#ffffff',
    liveryAccent: '#b45309',
    liveryTail: '#1e293b',
    cockpitOffset: [0, 0.55, -11.5],
    glbFileName: 'g650.glb',
    glbGearOffsetY: 0,
  },

  // ==================== PROPELLER & TURBOPROP ====================
  {
    id: 'c172',
    name: 'Cessna 172 Skyhawk',
    shortName: 'C172',
    manufacturer: 'Cessna',
    category: 'Propeller',
    propulsion: 'prop',
    cockpitLayout: 'prop-ga',
    controlType: 'yoke',
    engines: 1,
    wingspanM: 11.0,
    lengthM: 8.28,
    fuselageRadiusM: 0.72,
    gearHeightM: 1.45,
    wingSweepDeg: 0,
    isHighWing: true,
    hasPropellers: true,
    structuralDurability: 26,
    massFactor: 0.25,
    maxSpeedKt: 142,
    maxMach: 0.24,
    cruiseSpeedKt: 124,
    rotateSpeedKt: 55,
    stallSpeedKt: 44,
    ceilingFt: 14500,
    maxThrustAccelMs2: 2.35,
    pitchAuthority: 1.28,
    rollAuthority: 1.55,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#dc2626',
    liveryTail: '#b91c1c',
    cockpitOffset: [0, 0.35, -1.6],
    glbFileName: 'c172.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'atr72',
    name: 'ATR 72-600 Turboprop',
    shortName: 'ATR72',
    manufacturer: 'ATR',
    category: 'Turboprop',
    propulsion: 'prop',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 2,
    wingspanM: 27.05,
    lengthM: 27.17,
    fuselageRadiusM: 1.43,
    gearHeightM: 2.55,
    wingSweepDeg: 4,
    isHighWing: true,
    isTTail: true,
    hasPropellers: true,
    structuralDurability: 54,
    massFactor: 0.65,
    maxSpeedKt: 295,
    maxMach: 0.48,
    cruiseSpeedKt: 275,
    rotateSpeedKt: 105,
    stallSpeedKt: 84,
    ceilingFt: 25000,
    maxThrustAccelMs2: 2.85,
    pitchAuthority: 1.12,
    rollAuthority: 1.32,
    liveryPrimary: '#f8fafc',
    liveryAccent: '#059669',
    liveryTail: '#047857',
    cockpitOffset: [0, 0.58, -10.8],
    glbFileName: 'atr72.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'c130',
    name: 'Lockheed C-130J Super Hercules',
    shortName: 'C130',
    manufacturer: 'Lockheed Martin',
    category: 'Military Transport',
    propulsion: 'prop',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 4,
    wingspanM: 40.4,
    lengthM: 34.4,
    fuselageRadiusM: 2.25,
    gearHeightM: 3.1,
    wingSweepDeg: 3,
    isHighWing: true,
    hasPropellers: true,
    structuralDurability: 126,
    massFactor: 1.95,
    maxSpeedKt: 362,
    maxMach: 0.59,
    cruiseSpeedKt: 345,
    rotateSpeedKt: 112,
    stallSpeedKt: 88,
    ceilingFt: 33000,
    maxThrustAccelMs2: 3.35,
    pitchAuthority: 0.96,
    rollAuthority: 1.08,
    liveryPrimary: '#64748b',
    liveryAccent: '#334155',
    liveryTail: '#475569',
    cockpitOffset: [0, 0.95, -13.6],
    glbFileName: 'c130.glb',
    glbGearOffsetY: 0,
  },

  // ==================== MILITARY FIGHTER JETS ====================
  {
    id: 'f16',
    name: 'F-16C Fighting Falcon',
    shortName: 'F-16',
    manufacturer: 'Lockheed Martin',
    category: 'Fighter Jet',
    propulsion: 'military',
    cockpitLayout: 'fighter-hud',
    controlType: 'sidestick',
    engines: 1,
    wingspanM: 9.96,
    lengthM: 15.06,
    fuselageRadiusM: 0.95,
    gearHeightM: 2.1,
    wingSweepDeg: 40,
    isDeltaWing: true,
    hasAfterburner: true,
    structuralDurability: 114,
    massFactor: 0.95,
    maxSpeedKt: 1160,
    maxMach: 2.02,
    cruiseSpeedKt: 620,
    rotateSpeedKt: 145,
    stallSpeedKt: 115,
    ceilingFt: 52000,
    maxThrustAccelMs2: 7.4,
    pitchAuthority: 1.95,
    rollAuthority: 2.65,
    liveryPrimary: '#64748b',
    liveryAccent: '#334155',
    liveryTail: '#475569',
    cockpitOffset: [0, 0.62, -4.4],
    glbFileName: 'f16.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'f22',
    name: 'F-22A Raptor Stealth Fighter',
    shortName: 'F-22',
    manufacturer: 'Lockheed Martin',
    category: 'Fighter Jet',
    propulsion: 'military',
    cockpitLayout: 'fighter-hud',
    controlType: 'sidestick',
    engines: 2,
    wingspanM: 13.56,
    lengthM: 18.92,
    fuselageRadiusM: 1.15,
    gearHeightM: 2.35,
    wingSweepDeg: 42,
    isDeltaWing: true,
    isTwinTail: true,
    hasAfterburner: true,
    structuralDurability: 130,
    massFactor: 1.25,
    maxSpeedKt: 1305,
    maxMach: 2.25,
    cruiseSpeedKt: 980,
    rotateSpeedKt: 148,
    stallSpeedKt: 112,
    ceilingFt: 65000,
    maxThrustAccelMs2: 8.2,
    pitchAuthority: 2.15,
    rollAuthority: 2.85,
    liveryPrimary: '#475569',
    liveryAccent: '#1e293b',
    liveryTail: '#334155',
    cockpitOffset: [0, 0.68, -5.6],
    glbFileName: 'f22.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'su57',
    name: 'Sukhoi Su-57 Felon',
    shortName: 'SU-57',
    manufacturer: 'Sukhoi',
    category: 'Fighter Jet',
    propulsion: 'military',
    cockpitLayout: 'fighter-hud',
    controlType: 'sidestick',
    engines: 2,
    wingspanM: 14.1,
    lengthM: 20.1,
    fuselageRadiusM: 1.18,
    gearHeightM: 2.4,
    wingSweepDeg: 44,
    isDeltaWing: true,
    isTwinTail: true,
    hasAfterburner: true,
    structuralDurability: 124,
    massFactor: 1.25,
    maxSpeedKt: 1260,
    maxMach: 2.05,
    cruiseSpeedKt: 920,
    rotateSpeedKt: 145,
    stallSpeedKt: 110,
    ceilingFt: 65000,
    maxThrustAccelMs2: 8.0,
    pitchAuthority: 2.2,
    rollAuthority: 2.8,
    liveryPrimary: '#60a5fa',
    liveryAccent: '#1e3a8a',
    liveryTail: '#334155',
    cockpitOffset: [0, 0.68, -6.0],
    glbFileName: 'su57.glb',
    glbGearOffsetY: 0,
  },

  // ==================== SUPERSONIC / HYPERSONIC ====================
  {
    id: 'concorde',
    name: 'Aérospatiale/BAC Concorde',
    shortName: 'CONC',
    manufacturer: 'Aérospatiale/BAC',
    category: 'Supersonic',
    propulsion: 'supersonic',
    cockpitLayout: 'airliner-yoke',
    controlType: 'yoke',
    engines: 4,
    wingspanM: 25.6,
    lengthM: 61.7,
    fuselageRadiusM: 1.44,
    gearHeightM: 4.1,
    wingSweepDeg: 58,
    isDeltaWing: true,
    hasAfterburner: true,
    structuralDurability: 86,
    massFactor: 1.85,
    maxSpeedKt: 1180,
    maxMach: 2.04,
    cruiseSpeedKt: 1150,
    rotateSpeedKt: 195,
    stallSpeedKt: 152,
    ceilingFt: 60000,
    maxThrustAccelMs2: 5.4,
    pitchAuthority: 1.25,
    rollAuthority: 1.65,
    liveryPrimary: '#ffffff',
    liveryAccent: '#dc2626',
    liveryTail: '#1d4ed8',
    cockpitOffset: [0, 0.62, -22.5],
    glbFileName: 'concorde.glb',
    glbGearOffsetY: 0,
  },
  {
    id: 'sr71',
    name: 'Lockheed SR-71 Blackbird',
    shortName: 'SR-71',
    manufacturer: 'Lockheed Martin',
    category: 'Supersonic',
    propulsion: 'supersonic',
    cockpitLayout: 'fighter-hud',
    controlType: 'yoke',
    engines: 2,
    wingspanM: 16.94,
    lengthM: 32.74,
    fuselageRadiusM: 1.05,
    gearHeightM: 2.85,
    wingSweepDeg: 60,
    isDeltaWing: true,
    isTwinTail: true,
    hasAfterburner: true,
    structuralDurability: 118,
    massFactor: 1.4,
    maxSpeedKt: 1910,
    maxMach: 3.2,
    cruiseSpeedKt: 1780,
    rotateSpeedKt: 205,
    stallSpeedKt: 165,
    ceilingFt: 85000,
    maxThrustAccelMs2: 7.8,
    pitchAuthority: 1.38,
    rollAuthority: 1.72,
    liveryPrimary: '#111827',
    liveryAccent: '#dc2626',
    liveryTail: '#0f172a',
    cockpitOffset: [0, 0.56, -11.5],
    glbFileName: 'sr71.glb',
    glbGearOffsetY: 0,
  },
];

export const PROPULSION_LABELS: Record<PropulsionClass, string> = {
  prop: 'Propeller & Turboprop',
  jet: 'Commercial & Business Jets',
  military: 'Military Fighters',
  supersonic: 'Supersonic & Mach 3',
};

export function getAircraftById(id: string): AircraftSpec {
  return AIRCRAFT_FLEET.find((a) => a.id === id) ?? AIRCRAFT_FLEET[0];
}

/**
 * Returns true if the aircraft is certified for CAT III ILS Autoland
 * (all commercial airliners, G650ER, and Concorde — excludes GA props, ATR72, military fighters, C-130J, SR-71).
 */
export function supportsAircraftAutoland(aircraft: AircraftSpec): boolean {
  if (typeof aircraft.autolandCapable === 'boolean') return aircraft.autolandCapable;
  return aircraft.propulsion === 'jet' || aircraft.id === 'concorde';
}

/**
 * Computes realistic final approach reference speed (Vapp, in knots) for any fleet aircraft
 * (e.g. C172 ~64 kt, ATR72 ~114 kt, A320 ~148 kt, B747 ~172 kt, Concorde ~202 kt).
 */
export function getApproachSpeedKt(aircraft: AircraftSpec): number {
  return Math.round(
    Math.min(
      aircraft.cruiseSpeedKt * 0.78,
      Math.max(aircraft.stallSpeedKt * 1.32, aircraft.rotateSpeedKt * 1.04),
    ),
  );
}

const ANALOG_AIRCRAFT_IDS: ReadonlySet<AircraftId> = new Set(['c172', 'concorde', 'sr71']);
const HYBRID_AIRCRAFT_IDS: ReadonlySet<AircraftId> = new Set(['b747', 'b767', 'atr72', 'c130']);
const FLIGHT_ENGINEER_AIRCRAFT_IDS: ReadonlySet<AircraftId> = new Set(['concorde', 'b747', 'c130']);

/**
 * Resolves authentic cockpit avionics suite style per aircraft:
 * - 'analog': Classic steam gauges (Cessna 172, Concorde, SR-71 Blackbird)
 * - 'hybrid': Glass EFIS + prominent analog standby & engine gauges (B747, B767, ATR-72, C-130)
 * - 'glass': Full wide glass cockpit PFD/ND/ECAM/MFD (A320..A380, B737 MAX, B777, B787, G650, F-16, F-22, Su-57)
 */
export function getAircraftAvionicsStyle(aircraft: AircraftSpec): AvionicsStyle {
  if (aircraft.avionicsStyle) return aircraft.avionicsStyle;
  if (ANALOG_AIRCRAFT_IDS.has(aircraft.id)) return 'analog';
  if (HYBRID_AIRCRAFT_IDS.has(aircraft.id)) return 'hybrid';
  return 'glass';
}

export const AVIONICS_STYLE_LABELS: Record<AvionicsStyle, string> = {
  analog: 'Analog Steam Gauges',
  hybrid: 'Hybrid EFIS + Analog',
  glass: 'Full Glass Cockpit',
};

/**
 * Returns true if the aircraft has a classic 3-crew Flight Engineer side console & seat.
 */
export function hasAircraftFlightEngineer(aircraft: AircraftSpec): boolean {
  if (typeof aircraft.hasFlightEngineer === 'boolean') return aircraft.hasFlightEngineer;
  return FLIGHT_ENGINEER_AIRCRAFT_IDS.has(aircraft.id);
}


