export type DrivetrainType = 'cvt' | 'manual';

export type BodyStyle =
  | 'sport_scooter'
  | 'compact_scooter'
  | 'maxi_scooter'
  | 'naked_scooter'
  | 'supermoto'
  | 'enduro';

export type EngineFamily =
  | 'minarelli_hz'
  | 'minarelli_vt'
  | 'piaggio_hp2'
  | 'peugeot_vt'
  | 'cpi_minarelli'
  | 'derbi_d50b0'
  | 'minarelli_am6';

export type ViewMode = 'garage' | 'tuning' | 'dyno' | 'drive';

export type XrayMode = 'solid' | 'ghost' | 'hidden';

export type HeadlightStyle = 'dual_sport' | 'single_round' | 'angry_eye' | 'enduro_mask' | 'naked_twin' | 'strip_led';

export interface VehicleChassisDNA {
  bodyStyle: BodyStyle;
  wheelbase: number; // meters
  frontWheelRadius: number; // meters (outer tire radius)
  rearWheelRadius: number; // meters (outer tire radius)
  frontTireWidth: number; // meters
  rearTireWidth: number; // meters
  seatHeight: number; // meters
  frontForkType: 'telescopic' | 'usd' | 'leading_link';
  rearShockType: 'mono_side' | 'mono_center' | 'twin';
  headlightStyle: HeadlightStyle;
  fairingSharpness: number; // 0.2 (rounded) .. 1.0 (angular)
  deckLength: number; // step-through floorboard length ratio
  tailRise: number; // tail kick angle factor
  exhaustExitSide: 'right';
  cooling: 'LC' | 'AC';
  frameColor: string;
  defaultPrimaryColor: string;
  defaultSecondaryColor: string;
  defaultAccentColor: string;
  wheelBaseColor: string;
  silhouetteNote: string;
}

export interface VehicleSpec {
  id: string;
  brand: string;
  model: string;
  year: number;
  generation: string;
  variant: string;
  drivetrain: DrivetrainType;
  engineFamily: EngineFamily;
  stockDisplacementCc: number;
  dryWeightKg: number;
  riderWeightKg: number;
  cdA: number; // aerodynamic drag area m²
  crr: number; // rolling resistance coefficient
  cgHeightM: number; // combined center of gravity height above ground
  cgFromRearM: number; // longitudinal distance from rear axle to CG
  stockGearRatioFinal: number; // CVT final reduction (or manual primary*secondary)
  gearRatios?: number[]; // manual 6-speed internal ratios
  primaryRatio?: number; // manual primary gear ratio
  defaultFrontSprocket?: number;
  defaultRearSprocket?: number;
  chassis: VehicleChassisDNA;
}

export type PartCategory =
  | 'cylinder'
  | 'cylinderHead'
  | 'exhaust'
  | 'carburetor'
  | 'airFilter'
  | 'intake'
  | 'reedValve'
  | 'crankshaft'
  | 'variator'
  | 'contraSpring'
  | 'clutch'
  | 'belt'
  | 'finalGear'
  | 'manualClutch'
  | 'gearbox'
  | 'rims'
  | 'tires'
  | 'shock'
  | 'handlebar'
  | 'grips'
  | 'seat'
  | 'fairingColor'
  | 'lighting';

export type ExhaustShape = 'stock_box' | 'sport_s' | 'racing_belly' | 'high_end_hydro' | 'high_mount_moped';

export interface TuningPart {
  id: string;
  category: PartCategory;
  name: string;
  brand: string;
  description: string;
  drivetrainCompat: 'both' | DrivetrainType;
  isApprox3D: boolean; // honest flag: procedural/approximated 3D geometry
  visual: {
    color: string;
    secondaryColor?: string;
    metalness?: number;
    roughness?: number;
    scale?: number;
    styleTag?: string;
    exhaustShape?: ExhaustShape;
    silencerColor?: string;
    finish?: 'matte' | 'gloss' | 'metallic' | 'carbon' | 'anodized';
  };
  // Physics modifiers
  physics: {
    displacementCc?: number;
    basePeakPs?: number;
    basePeakRpm?: number;
    bandWidthRpm?: number; // width of powerband
    revLimitRpm?: number;
    compressionBonus?: number; // multiplier on torque/power
    exhaustPeakRpm?: number;
    exhaustPowerMult?: number;
    exhaustLowEndMult?: number;
    exhaustSoundResonance?: number; // 0..1 brightness/raspy chamber
    carbMm?: number;
    carbFlowBonus?: number;
    filterFlow?: number;
    intakeFlow?: number;
    reedBonus?: number;
    crankStrokeBonus?: number;
    crankRevBonus?: number;
    // CVT
    cvtRatioLow?: number;
    cvtRatioHigh?: number;
    cvtEfficiency?: number;
    contraHoldBonus?: number; // keeps belt from slipping / shifts slightly higher
    clutchEngageRpm?: number;
    clutchSlipLoss?: number;
    beltEfficiency?: number;
    finalGearMult?: number; // >1 longer gear, <1 shorter
    // Manual
    manualGearRatios?: number[];
    manualEfficiency?: number;
    // Chassis / Grip / Aero
    weightDeltaKg?: number;
    crrDelta?: number;
    gripMult?: number;
    cgDeltaM?: number;
    // Audio tint
    soundTimbre?: number; // 0=deep muffled, 1=sharp racing
  };
}

export interface TuningSetup {
  vehicleId: string;
  parts: Record<PartCategory, string>;
  // Fine tunable mechanical parameters
  rollerWeightG: number; // 3.5..9.0 g (CVT)
  frontSprocket: number; // 11..15 (Manual)
  rearSprocket: number; // 45..60 (Manual)
  riderTuck: boolean; // lowers CdA slightly
}

export interface SavedBuild {
  id: string;
  name: string;
  createdAt: string;
  setup: TuningSetup;
  peakPs: number;
  topSpeedKmh: number;
}

export interface EngineCurvePoint {
  rpm: number;
  ps: number;
  kw: number;
  nm: number;
  wheelPs: number;
}

export interface SetupMetrics {
  peakPs: number;
  peakKw: number;
  peakPsRpm: number;
  peakNm: number;
  peakNmRpm: number;
  wheelPeakPs: number;
  idleRpm: number;
  revLimitRpm: number;
  engageRpm: number;
  totalMassKg: number;
  drivetrainEfficiency: number;
  cdA: number;
  crr: number;
  powerToWeightPsPerTon: number;
  theoreticalTopSpeedKmh: number;
  theoreticalTopSpeedRpm: number;
  topSpeedLimiterReason: 'aero_power' | 'rev_gear' | 'cvt_overrev';
  topSpeedLimiterText: string;
  synergyPercent: number; // 40..100 setup match score for physics warnings
  synergyNotes: string[];
  curve: EngineCurvePoint[];
  tierLabel: string;
  wheelieCapability: 'sehr gering' | 'mittel' | 'stark' | 'extrem';
}

export type DriveMode = 'drag' | 'chase';

export type PlateStyle = 'off' | 'normal' | 'schleifer';

export interface PlateConfig {
  style: PlateStyle;
  textTop: string;
  textBottom: string;
  yearColor: 'blue' | 'green' | 'black';
}

export const DEFAULT_PLATE_CONFIG: PlateConfig = {
  style: 'normal',
  textTop: '684',
  textBottom: 'SLX',
  yearColor: 'blue',
};

export interface SimInputs {
  throttle: number; // 0..1
  brake: number; // 0..1
  rearBrake: number; // 0..1
  clutch: number; // 0..1 (1 = pulled/disengaged for manual)
  leanBack: boolean; // wheelie weight shift
  steer: number; // -1..1
}

export interface SimState {
  running: boolean;
  timeS: number;
  distanceM: number;
  lateralM: number;
  worldX: number;
  worldZ: number;
  worldHeadingRad: number;
  leanAngleRad: number;
  headingRad: number;
  speedMs: number;
  rpm: number;
  gear: number; // 0=Neutral, 1..6 Manual, or 1 CVT
  cvtRatio: number;
  clutchEngaged: number; // 0..1
  shiftTimerS: number; // ignition cut during manual upshift
  shiftCooldownS: number;
  accelMs2: number;
  currentPs: number;
  currentKw: number;
  currentNm: number;
  wheelTorqueNm: number;
  driveForceN: number;
  dragForceN: number;
  rollForceN: number;
  load: number; // 0..1 engine load for audio
  throttleSmooth: number;
  wheelieAngleRad: number;
  wheelieVelRadS: number;
  wheelRotationRad: number;
  dynoRollerAngleRad: number;
  // Benchmark timers
  zeroTo50S: number | null;
  zeroTo100S: number | null;
  quarterMileS: number | null;
  peakRecordedKmh: number;
  peakRecordedAccel: number;
  peakWheelieDeg: number;
  cvtStatusText: string;
  // Risk/reward wheelie cash, crash & multiplier state
  crashed: boolean;
  crashRollRad: number;
  wheelieActive: boolean;
  wheelieTimeS: number;
  bestRunWheelieS: number;
  pendingCash: number;
  comboMultiplier: number;
  comboLabel: string;
  bankedCashDelta: number; // emitted once when combo/speed cash banks
  lastBankedCash: number;
  lastBankedTimerS: number;
  lastCrashLostCash: number;
  speedBonusAccum: number;
  // Dynamic suspension, thermal and tire slip physics
  forkCompressionM: number;
  shockSquatM: number;
  brakeRotorHeat: number;
  slipAngleRad: number;
}

export interface DynoRunState {
  active: boolean;
  finished: boolean;
  progress: number; // 0..1
  currentRpm: number;
  currentKmh: number;
  currentPs: number;
  currentKw: number;
  currentNm: number;
  peakPs: number;
  peakNm: number;
  samples: EngineCurvePoint[];
}

export type AudioEngineStatus = 'uninitialized' | 'running' | 'suspended' | 'muted' | 'error';

export interface AudioStatusInfo {
  status: AudioEngineStatus;
  contextState: string;
  enabled: boolean;
  volume: number;
  errorMessage: string | null;
  profileLabel: string;
  activeExhaustId: string;
  customSampleName: string | null;
  customSampleNames: Record<string, string>;
}

export type CameraPreset = 'hero' | 'engine' | 'exhaust' | 'cockpit' | 'rear' | 'chase';

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  friendCode: string;
  vehicleId: string;
  vehicleName: string;
  tierLabel: string;
  setupSummary: string;
  peakPs: number;
  topSpeedKmh: number;
  bestWheelieSec: number;
  bestWheelieDeg: number;
  setupScore: number;
  updatedAt?: unknown;
}

export interface FriendLink {
  friendUid: string;
  friendCode: string;
  displayName: string;
  addedAt?: unknown;
}

