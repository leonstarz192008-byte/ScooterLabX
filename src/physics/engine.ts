import { getPartById } from '../data/parts';
import { getVehicleById } from '../data/vehicles';
import { ModSettings } from '../types/mods';
import {
  EngineCurvePoint,
  SetupMetrics,
  SimInputs,
  SimState,
  TuningSetup,
  VehicleSpec,
} from '../types/scooter';

/** Exact physical conversion constants */
export const PS_TO_WATTS = 735.49875;
export const KW_TO_PS = 1000 / PS_TO_WATTS; // 1.359621617...
export const PS_TO_KW = PS_TO_WATTS / 1000; // 0.73549875
export const MS_TO_KMH = 3.6;
export const KMH_TO_MS = 1 / 3.6;
export const GRAVITY = 9.80665;
export const AIR_DENSITY = 1.225; // kg/m³ at sea level 15°C

export function psToKw(ps: number): number {
  return ps * PS_TO_KW;
}

export function kwToPs(kw: number): number {
  return kw * KW_TO_PS;
}

export function msToKmh(ms: number): number {
  return ms * MS_TO_KMH;
}

export function kmhToMs(kmh: number): number {
  return kmh * KMH_TO_MS;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export interface ResolvedSetupParams {
  vehicle: VehicleSpec;
  displacementCc: number;
  basePeakPs: number;
  peakRpm: number;
  bandWidthRpm: number;
  idleRpm: number;
  revLimitRpm: number;
  effectivePeakPs: number;
  peakTorqueNm: number;
  lowEndMult: number;
  drivetrainEfficiency: number;
  totalMassKg: number;
  cdA: number;
  crr: number;
  gripMult: number;
  wheelRadiusRearM: number;
  tireCircumferenceM: number;
  // CVT
  cvtRatioLow: number;
  cvtRatioHigh: number;
  cvtFinalRatio: number; // scaled from stockGearRatioFinal / finalGearMult
  cvtEngageRpm: number;
  cvtTargetShiftRpm: number; // driven by roller weight + contra spring
  contraHoldBonus: number;
  // Manual
  manualPrimaryRatio: number;
  manualGearRatios: number[];
  manualSecondaryRatio: number;
  manualEngageRpm: number;
  // Synergy / warnings
  synergyPercent: number;
  synergyNotes: string[];
  // Sound timbre characteristics
  exhaustResonance: number; // 0..1
  soundTimbre: number; // 0..1
  tierLabel: string;
}

/**
 * Single source of truth that converts a VehicleSpec + TuningSetup
 * into exact physical parameters used identically by the configurator specs,
 * the live dyno, and the 3D driving simulation.
 */
export function resolveSetupParams(setup: TuningSetup): ResolvedSetupParams {
  const vehicle = getVehicleById(setup.vehicleId);
  const cyl = getPartById(setup.parts.cylinder);
  const head = getPartById(setup.parts.cylinderHead);
  const crank = getPartById(setup.parts.crankshaft);
  const exh = getPartById(setup.parts.exhaust);
  const carb = getPartById(setup.parts.carburetor);
  const filter = getPartById(setup.parts.airFilter);
  const intake = getPartById(setup.parts.intake);
  const reed = getPartById(setup.parts.reedValve);
  const variator = getPartById(setup.parts.variator);
  const contra = getPartById(setup.parts.contraSpring);
  const clutch = getPartById(setup.parts.clutch);
  const belt = getPartById(setup.parts.belt);
  const finalGear = getPartById(setup.parts.finalGear);
  const manualClutch = getPartById(setup.parts.manualClutch);
  const gearbox = getPartById(setup.parts.gearbox);
  const rims = getPartById(setup.parts.rims);
  const tires = getPartById(setup.parts.tires);
  const shock = getPartById(setup.parts.shock);
  const handlebar = getPartById(setup.parts.handlebar);
  const lighting = getPartById(setup.parts.lighting);

  const displacementCc = cyl?.physics.displacementCc ?? vehicle.stockDisplacementCc;
  const basePeakPs = cyl?.physics.basePeakPs ?? 4.5;
  const cylPeakRpm = cyl?.physics.basePeakRpm ?? 7200;
  const bandWidthRpm = cyl?.physics.bandWidthRpm ?? 2400;
  const crankRevBonus = crank?.physics.crankRevBonus ?? 0;
  const revLimitRpm = (cyl?.physics.revLimitRpm ?? 9200) + crankRevBonus * 0.5;

  const exhPeakRpm = exh?.physics.exhaustPeakRpm ?? 7200;
  const exhPowerMult = exh?.physics.exhaustPowerMult ?? 0.9;
  const exhLowEndMult = exh?.physics.exhaustLowEndMult ?? 1.0;

  // Resonance matching between cylinder port timing RPM and exhaust pipe peak RPM
  const rpmMismatch = Math.abs(cylPeakRpm - exhPeakRpm);
  const exhaustMatchFactor = clamp(1.0 - Math.max(0, rpmMismatch - 900) / 8500, 0.72, 1.0);

  // Carburetor flow matching based on displacement & cylinder tune
  const carbMm = carb?.physics.carbMm ?? 12;
  const idealCarbMm =
    displacementCc <= 50 && cylPeakRpm < 8000
      ? 12
      : displacementCc <= 52
        ? 17.5
        : displacementCc <= 72
          ? 22
          : displacementCc <= 82
            ? 26
            : 30;
  const carbUnderFactor = carbMm < idealCarbMm ? clamp(0.78 + 0.22 * (carbMm / idealCarbMm), 0.76, 1.0) : 1.0;
  const carbOverPenalty = carbMm > idealCarbMm + 8 ? 0.96 : 1.0;

  const compressionBonus = head?.physics.compressionBonus ?? 1.0;
  const crankStrokeBonus = crank?.physics.crankStrokeBonus ?? 1.0;
  const carbFlowBonus = carb?.physics.carbFlowBonus ?? 1.0;
  const filterFlow = filter?.physics.filterFlow ?? 1.0;
  const intakeFlow = intake?.physics.intakeFlow ?? 1.0;
  const reedBonus = reed?.physics.reedBonus ?? 1.0;

  // Effective blended peak RPM follows cylinder strongly, pulled toward exhaust pipe resonance
  const peakRpm = clamp(cylPeakRpm * 0.7 + exhPeakRpm * 0.3 + crankRevBonus * 0.25, 6200, revLimitRpm - 900);

  // Normalize multipliers relative to a stock 50cc setup so basePeakPs stays truthful:
  // stock_50 (~4.5 PS), sport_50 (~7.8 PS), sport_70 (~12.2 PS),
  // racing_70 (~19.8 PS), racing_80 (~25.5 PS), twofast_100 (~33.5 PS).
  const exhRel = exhPowerMult / 0.88; // stock = 1.0, nextR = 1.18, c21 = 1.35, 2fast = 1.41
  const carbRel = 1 + (carbFlowBonus - 0.95) * 0.35;
  const filterRel = 1 + (filterFlow - 0.94) * 0.3;
  const intakeRel = 1 + (intakeFlow - 0.95) * 0.25;
  const reedRel = 1 + (reedBonus - 0.97) * 0.3;
  const tuningBonus = clamp(
    Math.pow(exhRel, 0.36) *
      exhaustMatchFactor *
      (1 + (compressionBonus - 1) * 0.55) *
      (1 + (crankStrokeBonus - 1) * 0.55) *
      carbRel *
      carbUnderFactor *
      carbOverPenalty *
      filterRel *
      intakeRel *
      reedRel,
    0.68,
    1.18
  );

  // Account for slight baseline cylinder rating calibration (OEM 4.5 PS stays 4.5 PS)
  const effectivePeakPs = clamp(basePeakPs * tuningBonus, 2.5, 42);
  const peakPowerW = effectivePeakPs * PS_TO_WATTS;
  // Nominal peak torque near ~88% of peak-power RPM (2-stroke peak torque precedes peak power)
  const omegaAtPeak = (peakRpm * 2 * Math.PI) / 60;
  const torqueAtPeakNm = peakPowerW / omegaAtPeak;
  const peakTorqueNm = torqueAtPeakNm * 1.12;

  // Weight
  const partsWeightDelta =
    (exh?.physics.weightDeltaKg ?? 0) +
    (rims?.physics.weightDeltaKg ?? 0) +
    (shock?.physics.weightDeltaKg ?? 0) +
    (handlebar?.physics.weightDeltaKg ?? 0) +
    (lighting?.physics.weightDeltaKg ?? 0);

  const totalMassKg = Math.max(125, vehicle.dryWeightKg + vehicle.riderWeightKg + partsWeightDelta);

  // Aero & rolling resistance
  const cdA = vehicle.cdA * (setup.riderTuck ? 0.87 : 1.0);
  const crr = Math.max(0.011, vehicle.crr + (tires?.physics.crrDelta ?? 0));
  const gripMult = tires?.physics.gripMult ?? 1.0;

  // Drivetrain efficiency (CVT has belt + torque converter losses; Manual chain is more efficient)
  const isCvt = vehicle.drivetrain === 'cvt';
  const cvtEffBase = variator?.physics.cvtEfficiency ?? 0.80;
  const beltEff = belt?.physics.beltEfficiency ?? 0.96;
  const clutchSlipLoss = clutch?.physics.clutchSlipLoss ?? 0.02;
  const manualEff = manualClutch?.physics.manualEfficiency ?? 0.89;
  const drivetrainEfficiency = isCvt
    ? clamp(cvtEffBase * beltEff - clutchSlipLoss, 0.72, 0.88)
    : clamp(manualEff, 0.82, 0.94);

  // Ratios — calibrated so stock 50cc tops ~55–66 km/h and tuned 100cc TwoFast reaches 135–155 km/h
  // Note: Minarelli/Piaggio scooters have typical final reduction ~14.5:1 (primary x secondary).
  const finalGearMult = finalGear?.physics.finalGearMult ?? 1.0;
  const cvtFinalRatio = isCvt
    ? (vehicle.stockGearRatioFinal * 1.24) / finalGearMult
    : vehicle.stockGearRatioFinal;
  const cvtRatioLow = variator?.physics.cvtRatioLow ?? 2.5;
  const cvtRatioHigh = variator?.physics.cvtRatioHigh ?? 0.92;
  const contraHoldBonus = contra?.physics.contraHoldBonus ?? 0;

  // Roller weights directly control CVT shift RPM:
  // Lighter rollers hold higher RPM; heavier rollers shift earlier/lower RPM.
  // Baseline calibrated around 5.0g (racing) to 6.5g (stock) holding close to peak power RPM.
  const targetBaselineG = clamp(7.0 - (peakRpm - 7000) / 3600, 4.6, 6.8);
  const rollerDelta = targetBaselineG - setup.rollerWeightG; // positive when lighter than ideal
  const cvtTargetShiftRpm = clamp(
    peakRpm * 0.96 + rollerDelta * 620 + contraHoldBonus * 900,
    Math.min(5800, peakRpm * 0.78),
    Math.min(peakRpm + 450, revLimitRpm - 650)
  );

  const isRaceClutch = (clutch?.physics.clutchEngageRpm ?? 3600) >= 6500;
  const cvtEngageRpm = clamp(
    isRaceClutch
      ? Math.max(clutch?.physics.clutchEngageRpm ?? 7600, peakRpm * 0.76)
      : (clutch?.physics.clutchEngageRpm ?? 3600) + (displacementCc >= 75 ? 600 : 0),
    3200,
    Math.min(11200, peakRpm * 0.82)
  );

  // Manual gearbox ratios
  const manualPrimaryRatio = vehicle.primaryRatio ?? 3.55;
  const manualGearRatios = gearbox?.physics.manualGearRatios ?? vehicle.gearRatios ?? [2.58, 1.88, 1.48, 1.24, 1.08, 0.96];
  const manualSecondaryRatio = setup.rearSprocket / Math.max(9, setup.frontSprocket);
  const manualEngageRpm = clamp(3200 + (displacementCc >= 75 ? 1600 : displacementCc >= 68 ? 900 : 0), 3000, 6200);

  // Synergy & honest diagnostic notes
  const synergyNotes: string[] = [];
  let synergy = 100;
  if (rpmMismatch > 1800) {
    synergy -= Math.round(clamp((rpmMismatch - 1800) / 140, 0, 32));
    synergyNotes.push(
      exhPeakRpm < cylPeakRpm
        ? 'Auspuff drosselt das obere Leistungsband des Zylinders.'
        : 'Auspuff dreht höher als die Steuerzeiten des Zylinders.'
    );
  }
  if (carbMm < idealCarbMm - 3) {
    synergy -= Math.round(clamp((idealCarbMm - carbMm) * 2.2, 0, 22));
    synergyNotes.push(`Vergaser (${carbMm}mm) ist für ${displacementCc}ccm zu klein.`);
  }
  if (displacementCc >= 78 && crankStrokeBonus <= 1.0) {
    synergy -= 12;
    synergyNotes.push('Serien-Kurbelwelle ist für 80–100ccm Racing nicht empfohlen.');
  }
  if (isCvt && effectivePeakPs >= 16 && finalGearMult < 1.1) {
    synergy -= 10;
    synergyNotes.push('Serien-Sekundärgetriebe begrenzt die Endgeschwindigkeit.');
  }
  if (isCvt && Math.abs(cvtTargetShiftRpm - peakRpm) > 1500 && effectivePeakPs >= 12) {
    synergy -= 8;
    synergyNotes.push(
      cvtTargetShiftRpm < peakRpm
        ? 'Variatorgewichte sind zu schwer – Motor dreht unter Leistungsband.'
        : 'Variatorgewichte sind zu leicht – Motor überdreht.'
    );
  }
  if (synergyNotes.length === 0) {
    synergyNotes.push('Sehr stimmiges Setup – Komponenten greifen sauber ineinander.');
  }

  // Tier label
  let tierLabel = 'Original 50ccm';
  if (displacementCc >= 95) tierLabel = '100ccm High-End TwoFast';
  else if (displacementCc >= 76) tierLabel = '80ccm Racing';
  else if (displacementCc >= 66 && cylPeakRpm >= 11200) tierLabel = '70ccm Racing';
  else if (displacementCc >= 66) tierLabel = '70ccm Sport';
  else if (cylPeakRpm >= 8400 || effectivePeakPs >= 6.5) tierLabel = '50ccm Sport';

  const exhaustResonance = clamp(exh?.physics.exhaustSoundResonance ?? 0.25, 0.1, 1.0);
  const soundTimbre = clamp(
    (cyl?.physics.soundTimbre ?? 0.3) * 0.65 + (filter?.physics.soundTimbre ?? 0) * 0.8 + exhaustResonance * 0.35,
    0.1,
    1.0
  );

  return {
    vehicle,
    displacementCc,
    basePeakPs,
    peakRpm,
    bandWidthRpm,
    idleRpm: displacementCc >= 75 ? 1950 : 1650,
    revLimitRpm,
    effectivePeakPs,
    peakTorqueNm,
    lowEndMult: exhLowEndMult,
    drivetrainEfficiency,
    totalMassKg,
    cdA,
    crr,
    gripMult,
    wheelRadiusRearM: vehicle.chassis.rearWheelRadius,
    tireCircumferenceM: 2 * Math.PI * vehicle.chassis.rearWheelRadius,
    cvtRatioLow,
    cvtRatioHigh,
    cvtFinalRatio,
    cvtEngageRpm,
    cvtTargetShiftRpm,
    contraHoldBonus,
    manualPrimaryRatio,
    manualGearRatios,
    manualSecondaryRatio,
    manualEngageRpm,
    synergyPercent: clamp(synergy, 38, 100),
    synergyNotes,
    exhaustResonance,
    soundTimbre,
    tierLabel,
  };
}

/**
 * Evaluates 2-stroke engine output (PS, kW, Nm) at any given RPM.
 * Uses an authentic asymmetric 2-stroke resonance powerband bell curve so
 * off-pipe power is realistically softer and "on the pipe" hits sharply.
 */
export function evaluateEngineAtRpm(params: ResolvedSetupParams, rpm: number): {
  ps: number;
  kw: number;
  nm: number;
  wheelPs: number;
} {
  if (rpm <= params.idleRpm * 0.4) {
    return { ps: 0, kw: 0, nm: 0, wheelPs: 0 };
  }

  const peakRpm = params.peakRpm;
  const band = params.bandWidthRpm;
  const r = clamp(rpm, params.idleRpm * 0.5, params.revLimitRpm + 200);

  // Normalized distance from peak power RPM
  const x = (r - peakRpm) / band;
  // Asymmetric Gaussian-like powerband: sharper rise on-pipe for racing pipes, crisp overrev drop
  let shape: number;
  if (x < 0) {
    const sharpness = 0.62 + params.exhaustResonance * 0.48;
    shape = Math.exp(-sharpness * x * x);
    // Low-end floor so scooters launch authentically off the line
    const lowFloor = clamp(0.24 * params.lowEndMult, 0.18, 0.34);
    const ramp = clamp((r - params.idleRpm * 0.7) / (peakRpm - params.idleRpm * 0.7), 0, 1);
    shape = Math.max(shape, lowFloor + ramp * 0.24);
  } else {
    // Over-rev dropoff past peak power
    const dropSharpness = 1.45 + params.exhaustResonance * 0.9;
    shape = Math.exp(-dropSharpness * x * x);
  }

  // Rev limiter soft ignition cut near redline
  if (r > params.revLimitRpm - 250) {
    const cut = clamp((params.revLimitRpm - r) / 250, 0, 1);
    shape *= cut;
  }

  const ps = Math.max(0.05, params.effectivePeakPs * shape);
  const kw = psToKw(ps);
  const omega = (r * 2 * Math.PI) / 60;
  const nm = omega > 1 ? (ps * PS_TO_WATTS) / omega : 0;
  const wheelPs = ps * params.drivetrainEfficiency;

  return { ps, kw, nm, wheelPs };
}

/**
 * Generates the complete dyno torque/power curve used by BOTH the dyno graph
 * and specification readouts.
 */
export function generateEngineCurve(params: ResolvedSetupParams, steps = 64): EngineCurvePoint[] {
  const startRpm = Math.max(2500, Math.round(params.idleRpm * 1.4 / 100) * 100);
  const endRpm = params.revLimitRpm;
  const points: EngineCurvePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const rpm = startRpm + ((endRpm - startRpm) * i) / steps;
    const res = evaluateEngineAtRpm(params, rpm);
    points.push({
      rpm: Math.round(rpm),
      ps: res.ps,
      kw: res.kw,
      nm: res.nm,
      wheelPs: res.wheelPs,
    });
  }
  return points;
}

/**
 * Computes the steady-state CVT ratio and engine RPM at a given road speed (m/s).
 * Used identically by both the top-speed solver and the live driving simulation.
 */
export function solveCvtOperatingPoint(
  params: ResolvedSetupParams,
  speedMs: number,
  throttle: number
): { cvtRatio: number; rpm: number; clutchEngaged: number; status: string } {
  const wheelOmega = speedMs / params.wheelRadiusRearM;
  const wheelRpm = (wheelOmega * 60) / (2 * Math.PI);

  // Target engine RPM depends on throttle + roller weight shift target
  const targetRpm =
    throttle > 0.08
      ? clamp(
          params.cvtEngageRpm + (params.cvtTargetShiftRpm - params.cvtEngageRpm) * (0.28 + 0.72 * throttle),
          params.idleRpm,
          params.revLimitRpm
        )
      : params.idleRpm;

  // Desired variator ratio to keep engine spinning near targetRpm
  const requiredTotalRatio = wheelRpm > 8 ? targetRpm / wheelRpm : params.cvtRatioLow * params.cvtFinalRatio;
  const minTotal = params.cvtRatioHigh * params.cvtFinalRatio;
  const maxTotal = params.cvtRatioLow * params.cvtFinalRatio;

  const totalRatio = clamp(requiredTotalRatio, minTotal, maxTotal);
  const cvtRatio = totalRatio / params.cvtFinalRatio;

  // Clutch engagement based on wheel speed vs low-ratio engagement speed
  const engageSpeedMs =
    ((params.cvtEngageRpm / maxTotal) * params.tireCircumferenceM) / 60;
  const clutchEngaged =
    speedMs >= engageSpeedMs * 1.05
      ? 1.0
      : throttle > 0.1
        ? clamp(0.65 + (speedMs / Math.max(0.5, engageSpeedMs)) * 0.35, 0.65, 1.0)
        : 0.0;

  let rpm: number;
  if (clutchEngaged < 0.99 && throttle > 0.1) {
    // Slipping centrifugal clutch: engine leaps smoothly toward engagement RPM
    const wheelDrivenRpm = wheelRpm * totalRatio;
    const slipRpm = Math.max(params.idleRpm, params.cvtEngageRpm * (0.72 + 0.28 * throttle));
    rpm = Math.max(wheelDrivenRpm, slipRpm);
  } else if (wheelRpm < 10) {
    rpm = params.idleRpm + throttle * (params.cvtEngageRpm - params.idleRpm) * 0.9;
  } else {
    rpm = wheelRpm * totalRatio;
  }

  let status = 'Leerlauf';
  if (throttle > 0.05 && speedMs < 0.3 && clutchEngaged < 0.5) status = 'Anfahren / Kupplung';
  else if (clutchEngaged < 0.95 && throttle > 0.05) status = 'Kupplung schleift';
  else if (cvtRatio > params.cvtRatioLow - 0.04) status = 'Kurz (Anzug)';
  else if (cvtRatio <= params.cvtRatioHigh + 0.025) status = 'Ausgefahren (Overdrive)';
  else status = 'Variomatik schaltet';

  return {
    cvtRatio,
    rpm: clamp(rpm, params.idleRpm, params.revLimitRpm),
    clutchEngaged,
    status,
  };
}

/**
 * Evaluates full drivetrain force balance at a given road speed (m/s).
 * Returns exact drive force, aero drag, rolling resistance, and best gear (for manual).
 */
export function evaluateDrivetrainAtSpeed(
  params: ResolvedSetupParams,
  speedMs: number
): {
  rpm: number;
  gear: number;
  totalRatio: number;
  enginePs: number;
  engineNm: number;
  driveForceN: number;
  dragForceN: number;
  rollForceN: number;
  netForceN: number;
} {
  const wheelOmega = speedMs / params.wheelRadiusRearM;
  const wheelRpm = (wheelOmega * 60) / (2 * Math.PI);

  const dragForceN = 0.5 * AIR_DENSITY * params.cdA * speedMs * speedMs;
  const rollForceN = params.crr * params.totalMassKg * GRAVITY;

  if (params.vehicle.drivetrain === 'cvt') {
    const op = solveCvtOperatingPoint(params, speedMs, 1.0);
    const totalRatio = op.cvtRatio * params.cvtFinalRatio;
    const out = evaluateEngineAtRpm(params, op.rpm);
    const wheelTorqueNm = out.nm * totalRatio * params.drivetrainEfficiency;
    const driveForceN = wheelTorqueNm / params.wheelRadiusRearM;
    return {
      rpm: op.rpm,
      gear: 1,
      totalRatio,
      enginePs: out.ps,
      engineNm: out.nm,
      driveForceN,
      dragForceN,
      rollForceN,
      netForceN: driveForceN - dragForceN - rollForceN,
    };
  } else {
    // Manual: pick the gear yielding the highest forward drive force at this speed
    let bestForce = -Infinity;
    let bestGear = 1;
    let bestRpm = params.idleRpm;
    let bestRatio = params.manualPrimaryRatio * params.manualGearRatios[0] * params.manualSecondaryRatio;
    let bestPs = 0;
    let bestNm = 0;

    for (let g = 0; g < params.manualGearRatios.length; g++) {
      const totalRatio = params.manualPrimaryRatio * params.manualGearRatios[g] * params.manualSecondaryRatio;
      const rpm = Math.max(params.idleRpm, wheelRpm * totalRatio);
      if (rpm > params.revLimitRpm + 20) continue;
      const out = evaluateEngineAtRpm(params, rpm);
      const driveForceN = (out.nm * totalRatio * params.drivetrainEfficiency) / params.wheelRadiusRearM;
      if (driveForceN > bestForce) {
        bestForce = driveForceN;
        bestGear = g + 1;
        bestRpm = rpm;
        bestRatio = totalRatio;
        bestPs = out.ps;
        bestNm = out.nm;
      }
    }
    if (bestForce === -Infinity) {
      const lastIdx = params.manualGearRatios.length - 1;
      const totalRatio = params.manualPrimaryRatio * params.manualGearRatios[lastIdx] * params.manualSecondaryRatio;
      bestGear = lastIdx + 1;
      bestRpm = Math.min(params.revLimitRpm, wheelRpm * totalRatio);
      bestRatio = totalRatio;
      bestForce = 0;
    }
    return {
      rpm: bestRpm,
      gear: bestGear,
      totalRatio: bestRatio,
      enginePs: bestPs,
      engineNm: bestNm,
      driveForceN: bestForce,
      dragForceN,
      rollForceN,
      netForceN: bestForce - dragForceN - rollForceN,
    };
  }
}

/**
 * Full unified setup metrics calculation (Config UI, Dyno reference, Top-speed solver).
 */
export function computeSetupMetrics(setup: TuningSetup): SetupMetrics {
  const params = resolveSetupParams(setup);
  const curve = generateEngineCurve(params, 72);

  let peakPs = 0;
  let peakPsRpm = params.peakRpm;
  let peakNm = 0;
  let peakNmRpm = params.peakRpm;
  let wheelPeakPs = 0;

  for (const pt of curve) {
    if (pt.ps > peakPs) {
      peakPs = pt.ps;
      peakPsRpm = pt.rpm;
    }
    if (pt.nm > peakNm) {
      peakNm = pt.nm;
      peakNmRpm = pt.rpm;
    }
    if (pt.wheelPs > wheelPeakPs) {
      wheelPeakPs = pt.wheelPs;
    }
  }

  // Numerical equilibrium solver using the EXACT SAME drivetrain function as live driving!
  let topSpeedMs = 0;
  let topSpeedRpm = params.idleRpm;
  const maxScanMs = 65; // 234 km/h
  const stepMs = 0.25;
  for (let v = 1.0; v <= maxScanMs; v += stepMs) {
    const res = evaluateDrivetrainAtSpeed(params, v);
    if (res.netForceN > 0) {
      topSpeedMs = v;
      topSpeedRpm = res.rpm;
    } else if (v > 6) {
      // Refine linearly between v-stepMs and v
      const prev = evaluateDrivetrainAtSpeed(params, v - stepMs);
      if (prev.netForceN > 0) {
        const t = prev.netForceN / (prev.netForceN - res.netForceN);
        topSpeedMs = v - stepMs + t * stepMs;
        topSpeedRpm = prev.rpm + t * (res.rpm - prev.rpm);
      }
      break;
    }
  }

  // Determine WHY top speed is capped (Aero/Power vs Rev/Gear limit)
  const theoreticalTopSpeedKmh = msToKmh(topSpeedMs);
  const isAtRevLimit = topSpeedRpm >= params.revLimitRpm - 450;
  let topSpeedLimiterReason: 'aero_power' | 'rev_gear' | 'cvt_overrev' = 'aero_power';
  let topSpeedLimiterText = 'Luftwiderstand / Motorleistung';

  if (isAtRevLimit) {
    if (params.vehicle.drivetrain === 'cvt') {
      topSpeedLimiterReason = 'cvt_overrev';
      topSpeedLimiterText = 'Übersetzung / Drehzahlgrenze (längeres Getriebe möglich)';
    } else {
      topSpeedLimiterReason = 'rev_gear';
      topSpeedLimiterText = 'Übersetzung / Drehzahlgrenze (größeres Ritzel möglich)';
    }
  }

  // Estimate physical wheelie tendency at 18 km/h full-throttle launch with realistic weight shift back
  const launchState = evaluateDrivetrainAtSpeed(params, kmhToMs(18));
  const effRearM = Math.max(0.24, params.vehicle.cgFromRearM - 0.14);
  const liftTorque = launchState.driveForceN * (params.vehicle.cgHeightM + 0.03);
  const gravityHoldTorque = params.totalMassKg * GRAVITY * effRearM;
  const liftRatio = liftTorque / gravityHoldTorque;

  let wheelieCapability: 'sehr gering' | 'mittel' | 'stark' | 'extrem' = 'sehr gering';
  if (liftRatio >= 0.88) wheelieCapability = 'extrem';
  else if (liftRatio >= 0.65) wheelieCapability = 'stark';
  else if (liftRatio >= 0.48) wheelieCapability = 'mittel';

  return {
    peakPs,
    peakKw: psToKw(peakPs),
    peakPsRpm,
    peakNm,
    peakNmRpm,
    wheelPeakPs,
    idleRpm: params.idleRpm,
    revLimitRpm: params.revLimitRpm,
    engageRpm: params.vehicle.drivetrain === 'cvt' ? params.cvtEngageRpm : params.manualEngageRpm,
    totalMassKg: params.totalMassKg,
    drivetrainEfficiency: params.drivetrainEfficiency,
    cdA: params.cdA,
    crr: params.crr,
    powerToWeightPsPerTon: (peakPs / params.totalMassKg) * 1000,
    theoreticalTopSpeedKmh,
    theoreticalTopSpeedRpm: topSpeedRpm,
    topSpeedLimiterReason,
    topSpeedLimiterText,
    synergyPercent: params.synergyPercent,
    synergyNotes: params.synergyNotes,
    curve,
    tierLabel: params.tierLabel,
    wheelieCapability,
  };
}

export function createInitialSimState(params: ResolvedSetupParams): SimState {
  return {
    running: true,
    timeS: 0,
    distanceM: 0,
    lateralM: 0,
    worldX: 0,
    worldZ: 0,
    worldHeadingRad: 0,
    leanAngleRad: 0,
    headingRad: 0,
    speedMs: 0,
    rpm: params.idleRpm,
    gear: 1,
    cvtRatio: params.cvtRatioLow,
    clutchEngaged: 0,
    shiftTimerS: 0,
    shiftCooldownS: 0,
    accelMs2: 0,
    currentPs: 0,
    currentKw: 0,
    currentNm: 0,
    wheelTorqueNm: 0,
    driveForceN: 0,
    dragForceN: 0,
    rollForceN: 0,
    load: 0,
    throttleSmooth: 0,
    wheelieAngleRad: 0,
    wheelieVelRadS: 0,
    wheelRotationRad: 0,
    dynoRollerAngleRad: 0,
    zeroTo50S: null,
    zeroTo100S: null,
    quarterMileS: null,
    peakRecordedKmh: 0,
    peakRecordedAccel: 0,
    peakWheelieDeg: 0,
    cvtStatusText: params.vehicle.drivetrain === 'cvt' ? 'Leerlauf' : '1. Gang',
    crashed: false,
    crashRollRad: 0,
    wheelieActive: false,
    wheelieTimeS: 0,
    bestRunWheelieS: 0,
    pendingCash: 0,
    comboMultiplier: 1.0,
    comboLabel: '',
    bankedCashDelta: 0,
    lastBankedCash: 0,
    lastBankedTimerS: 0,
    lastCrashLostCash: 0,
    speedBonusAccum: 0,
    forkCompressionM: 0,
    shockSquatM: 0,
    brakeRotorHeat: 0,
    slipAngleRad: 0,
  };
}

export function requestManualShift(
  state: SimState,
  params: ResolvedSetupParams,
  direction: 1 | -1
): SimState {
  if (params.vehicle.drivetrain !== 'manual') return state;
  const maxGear = params.manualGearRatios.length;
  const nextGear = clamp(state.gear + direction, 1, maxGear);
  if (nextGear === state.gear) return state;

  const next = { ...state, gear: nextGear };
  if (direction === 1) {
    // Brief ignition cut during upshift for realistic sound & RPM drop
    next.shiftTimerS = 0.095;
  } else {
    // Rev-match blip on downshift
    const ratio = params.manualPrimaryRatio * params.manualGearRatios[nextGear - 1] * params.manualSecondaryRatio;
    const wheelRpm = ((next.speedMs / params.wheelRadiusRearM) * 60) / (2 * Math.PI);
    next.rpm = clamp(wheelRpm * ratio + 450, params.idleRpm, params.revLimitRpm);
  }
  return next;
}

/**
 * Steps the 3D driving physics by `dt` seconds.
 * Uses the exact same torque curve, CdA, Crr, mass, efficiency, and wheel radius
 * as `computeSetupMetrics`, guaranteeing 100% parity between specs, dyno, and driving.
 */
export function stepSimulation(
  prev: SimState,
  params: ResolvedSetupParams,
  inputs: SimInputs,
  dtRaw: number,
  autoShiftManual = true,
  mods?: ModSettings,
  freeSteer = false
): SimState {
  const dt = clamp(dtRaw, 0.001, 0.05);
  const s: SimState = { ...prev, bankedCashDelta: 0 };
  if (s.lastBankedTimerS > 0) s.lastBankedTimerS = Math.max(0, s.lastBankedTimerS - dt);

  // If bike already tipped over, slide cleanly to a stop and flop onto its side
  if (s.crashed) {
    s.throttleSmooth *= 1 - clamp(dt * 8, 0, 1);
    s.speedMs = Math.max(0, s.speedMs - 9.5 * dt);
    s.accelMs2 = -9.5;
    s.rpm += (params.idleRpm * 0.7 - s.rpm) * clamp(dt * 6, 0, 1);
    s.distanceM += s.speedMs * dt;
    s.wheelRotationRad += (s.speedMs / params.wheelRadiusRearM) * dt;
    s.crashRollRad += (1.38 - s.crashRollRad) * clamp(dt * 7, 0, 1);
    s.wheelieAngleRad += (0.28 - s.wheelieAngleRad) * clamp(dt * 5, 0, 1);
    s.load = 0;
    s.cvtStatusText = 'Umgekippt!';
    return s;
  }

  s.throttleSmooth += (clamp(inputs.throttle, 0, 1) - s.throttleSmooth) * clamp(dt * 12, 0, 1);
  if (s.shiftTimerS > 0) s.shiftTimerS = Math.max(0, s.shiftTimerS - dt);
  if (s.shiftCooldownS > 0) s.shiftCooldownS = Math.max(0, s.shiftCooldownS - dt);

  const effThrottle = s.shiftTimerS > 0 ? 0.0 : s.throttleSmooth;
  const wheelOmega = s.speedMs / params.wheelRadiusRearM;
  const wheelRpm = (wheelOmega * 60) / (2 * Math.PI);

  let targetRpm = params.idleRpm;
  let totalRatio = params.cvtRatioLow * params.cvtFinalRatio;
  let clutchEngaged = 0;

  if (params.vehicle.drivetrain === 'cvt') {
    const op = solveCvtOperatingPoint(params, s.speedMs, effThrottle);
    // Smooth variator ratio transition for realistic belt shift inertia
    const ratioRate = effThrottle > 0.1 ? 3.8 : 2.6;
    s.cvtRatio += (op.cvtRatio - s.cvtRatio) * clamp(dt * ratioRate, 0, 1);
    totalRatio = s.cvtRatio * params.cvtFinalRatio;
    targetRpm = op.rpm;
    clutchEngaged = op.clutchEngaged;
    s.gear = 1;
    s.cvtStatusText = op.status;
  } else {
    // Manual 6-speed gearbox
    const maxGear = params.manualGearRatios.length;
    const gIdx = clamp(s.gear - 1, 0, maxGear - 1);
    totalRatio = params.manualPrimaryRatio * params.manualGearRatios[gIdx] * params.manualSecondaryRatio;
    const wheelDrivenRpm = wheelRpm * totalRatio;

    const manualClutchPulled = inputs.clutch > 0.5;
    if (manualClutchPulled) {
      clutchEngaged = 0;
      targetRpm = params.idleRpm + effThrottle * (params.revLimitRpm - params.idleRpm) * 0.92;
    } else if (wheelDrivenRpm < params.manualEngageRpm) {
      // Launching in 1st gear with controlled clutch modulation
      if (effThrottle > 0.08) {
        clutchEngaged = clamp(0.35 + (wheelDrivenRpm / params.manualEngageRpm) * 0.65, 0.35, 1.0);
        targetRpm = Math.max(wheelDrivenRpm, params.manualEngageRpm * (0.65 + 0.35 * effThrottle));
      } else {
        clutchEngaged = s.speedMs > 1.2 ? 0.5 : 0;
        targetRpm = Math.max(params.idleRpm, wheelDrivenRpm);
      }
    } else {
      clutchEngaged = 1.0;
      targetRpm = wheelDrivenRpm;
    }

    // Optional auto-shift helper for casual/touch riding
    if (autoShiftManual && !manualClutchPulled && s.shiftCooldownS <= 0 && s.shiftTimerS <= 0) {
      if (s.gear < maxGear && wheelDrivenRpm >= Math.min(params.revLimitRpm - 350, params.peakRpm + 750) && effThrottle > 0.25) {
        s.gear += 1;
        s.shiftTimerS = 0.09;
        s.shiftCooldownS = 0.35;
      } else if (s.gear > 1 && wheelDrivenRpm < Math.max(params.idleRpm + 1800, params.peakRpm * 0.52) && s.speedMs > 2) {
        s.gear -= 1;
        s.shiftCooldownS = 0.28;
      }
    }
    const newTotalRatio = params.manualPrimaryRatio * params.manualGearRatios[s.gear - 1] * params.manualSecondaryRatio;
    totalRatio = newTotalRatio;
    s.cvtStatusText = manualClutchPulled ? `Gang ${s.gear} (Kupplung)` : `Gang ${s.gear} / ${maxGear}`;
  }

  // Smooth engine RPM inertia (fast rev on 2-stroke!)
  const rpmFollowRate = s.shiftTimerS > 0 ? 11 : effThrottle > 0.1 ? 14 : 7.5;
  s.rpm += (targetRpm - s.rpm) * clamp(dt * rpmFollowRate, 0, 1);
  s.rpm = clamp(s.rpm, params.idleRpm, params.revLimitRpm);
  s.clutchEngaged = clutchEngaged;

  // Engine output at current RPM & throttle (with optional Mod power boost)
  const fullOut = evaluateEngineAtRpm(params, s.rpm);
  const netThrottleFactor = effThrottle;
  const engineBrakingFactor = effThrottle < 0.05 && clutchEngaged > 0.4 && s.speedMs > 0.5 ? -0.14 : 0;
  const powerBoost = mods ? clamp(mods.powerBoostMult, 1.0, 3.0) : 1.0;

  const enginePs = fullOut.ps * netThrottleFactor * powerBoost;
  const engineNm = (fullOut.nm * netThrottleFactor + fullOut.nm * engineBrakingFactor) * powerBoost;
  const wheelTorqueNm = engineNm * totalRatio * params.drivetrainEfficiency * clutchEngaged;

  // Traction-limited drive force (Semi-Slicks launch harder than knobby tires)
  const maxTractionN = params.totalMassKg * GRAVITY * 0.92 * params.gripMult;
  const rawDriveForceN = wheelTorqueNm / params.wheelRadiusRearM;
  const driveForceN = clamp(rawDriveForceN, -maxTractionN * 0.4, maxTractionN);

  // Resistive forces
  const dragForceN = 0.5 * AIR_DENSITY * params.cdA * s.speedMs * s.speedMs;
  const rollForceN = s.speedMs > 0.05 ? params.crr * params.totalMassKg * GRAVITY : 0;
  const brakeForceN = (clamp(inputs.brake, 0, 1) * 0.85 + clamp(inputs.rearBrake, 0, 1) * 0.45) * params.totalMassKg * GRAVITY * (s.speedMs > 0.05 ? 1 : 0);

  // Rotational inertia factor (~1.06 accounts for spinning wheels, crank, variator)
  const effMassKg = params.totalMassKg * 1.06;
  const netForceN = driveForceN - dragForceN - rollForceN - brakeForceN;
  const accelMs2 = netForceN / effMassKg;

  const prevSpeedMs = s.speedMs;
  s.speedMs = Math.max(0, s.speedMs + accelMs2 * dt);
  s.accelMs2 = (s.speedMs - prevSpeedMs) / dt;

  if (freeSteer) {
    // Full 3D city steering & realistic corner lean angle
    const steerInput = clamp(inputs.steer, -1, 1);
    if (s.speedMs > 0.35) {
      const speedTurnScale = clamp(s.speedMs / 7.5, 0.28, 1.0) * (1 - clamp((s.speedMs - 24) / 45, 0, 0.38));
      const yawRate = 1.95 * speedTurnScale;
      s.worldHeadingRad -= steerInput * yawRate * dt;
    }
    const targetLean = s.speedMs > 1.2 ? steerInput * clamp(s.speedMs / 16, 0.2, 0.56) : 0;
    s.leanAngleRad += (targetLean - s.leanAngleRad) * clamp(dt * 9, 0, 1);
    s.headingRad = s.worldHeadingRad;
    s.worldX += Math.cos(s.worldHeadingRad) * s.speedMs * dt;
    s.worldZ -= Math.sin(s.worldHeadingRad) * s.speedMs * dt;
    s.distanceM += s.speedMs * dt;
  } else {
    // Dragstrip lane steering
    if (s.speedMs > 0.4) {
      const steerRate = clamp(inputs.steer, -1, 1) * 0.55 * clamp(s.speedMs / 10, 0.25, 1.0);
      s.headingRad = clamp(s.headingRad - steerRate * dt, -0.45, 0.45);
      s.headingRad *= 1 - clamp(dt * 3.0, 0, 1);
      s.lateralM = clamp(s.lateralM + Math.sin(s.headingRad) * s.speedMs * dt, -4.2, 4.2);
    } else {
      s.headingRad *= 0.85;
    }
    const targetLean = s.speedMs > 1.5 ? clamp(inputs.steer, -1, 1) * 0.22 : 0;
    s.leanAngleRad += (targetLean - s.leanAngleRad) * clamp(dt * 8, 0, 1);
    s.distanceM += Math.cos(s.headingRad) * s.speedMs * dt;
    s.worldX = s.distanceM;
    s.worldZ = s.lateralM;
  }
  s.wheelRotationRad += (s.speedMs / params.wheelRadiusRearM) * dt;

  // Dynamic suspension load transfer (fork dive under braking & rear shock squat under acceleration)
  const targetForkComp = clamp(Math.max(0, -s.accelMs2) * 0.0036, 0, 0.042);
  s.forkCompressionM = (s.forkCompressionM ?? 0) + (targetForkComp - (s.forkCompressionM ?? 0)) * clamp(dt * 14, 0, 1);

  const targetShockSquat = clamp(Math.max(0, s.accelMs2) * 0.0026, 0, 0.032);
  s.shockSquatM = (s.shockSquatM ?? 0) + (targetShockSquat - (s.shockSquatM ?? 0)) * clamp(dt * 12, 0, 1);

  // Dynamic brake rotor heating from friction and convective airflow cooling
  const brakeIntensity = clamp(inputs.brake, 0, 1) + clamp(inputs.rearBrake, 0, 1) * 0.4;
  const heatInflow = brakeIntensity * (s.speedMs / 20) * 0.72;
  const cooling = 0.24 + (s.speedMs / 28) * 0.82;
  s.brakeRotorHeat = clamp((s.brakeRotorHeat ?? 0) + (heatInflow - (s.brakeRotorHeat ?? 0) * cooling) * dt, 0, 1.0);

  // Progressive tire lateral slip angle at high lean angles
  const targetSlip =
    s.speedMs > 4.0 && Math.abs(s.leanAngleRad) > 0.32
      ? s.leanAngleRad * 0.075 * (1.15 - clamp(params.gripMult - 0.9, 0, 0.45))
      : 0;
  s.slipAngleRad = (s.slipAngleRad ?? 0) + (targetSlip - (s.slipAngleRad ?? 0)) * clamp(dt * 9, 0, 1);

  // Update physical telemetry fields
  s.currentPs = Math.max(0, enginePs);
  s.currentKw = psToKw(s.currentPs);
  s.currentNm = Math.max(0, engineNm);
  s.wheelTorqueNm = wheelTorqueNm;
  s.driveForceN = driveForceN;
  s.dragForceN = dragForceN;
  s.rollForceN = rollForceN;
  s.load = clamp(effThrottle * 0.72 + (clutchEngaged > 0.5 ? clamp(s.accelMs2 / 9, 0, 0.28) : 0), 0, 1);

  // =========================================================================
  // PHYSICAL WHEELIE DYNAMICS (rear-axle pitch moment balance)
  // =========================================================================
  // Shifting rider weight back moves CG closer to rear axle & slightly higher
  const riderLeanShiftM = inputs.leanBack ? 0.22 : 0.0;
  const effectiveCgRearM = Math.max(0.18, params.vehicle.cgFromRearM - riderLeanShiftM);
  const effectiveCgHeightM = params.vehicle.cgHeightM + (inputs.leanBack ? 0.05 : 0.0);

  // Moment of inertia about rear contact patch (I ≈ m * r^2 + chassis inertia)
  const inertiaPitch = params.totalMassKg * (effectiveCgRearM * effectiveCgRearM + effectiveCgHeightM * effectiveCgHeightM) + 28;

  // Drive lift torque vs gravity restoring torque (plus rider lean tug impulse when speed > 2 km/h)
  const theta = s.wheelieAngleRad;
  const liftTorqueNm = Math.max(0, driveForceN) * effectiveCgHeightM * Math.cos(theta * 0.5);
  const gravityTorqueNm = params.totalMassKg * GRAVITY * effectiveCgRearM * Math.cos(theta + Math.atan2(effectiveCgHeightM, effectiveCgRearM) * 0.35);
  const aeroDownTorqueNm = dragForceN * (effectiveCgHeightM * 0.55);
  // Rider lean-back gives a stronger clutch-up tug so wheelies & over-balance risk feel exciting
  const easyLift = mods?.easyWheelie ? 1.85 : 1.0;
  const easyExtra = mods?.easyWheelie && inputs.leanBack && effThrottle > 0.2 ? 320 : 0;
  const riderTugTorqueNm =
    inputs.leanBack && effThrottle > 0.25 && s.speedMs > 1.0 && s.speedMs < 40
      ? Math.min(680, (driveForceN * 0.34 + 65) * easyLift + easyExtra)
      : 0;
  // Rear brake cleanly drops the front wheel down to save a steep wheelie
  const rearBrakeDropTorqueNm = inputs.rearBrake * 780;

  let netPitchTorque = liftTorqueNm + riderTugTorqueNm - gravityTorqueNm - aeroDownTorqueNm - rearBrakeDropTorqueNm;

  // On the ground (theta == 0), front wheel rests on ground unless lifting torque exceeds gravity torque
  if (theta <= 0.0005 && netPitchTorque < 0) {
    s.wheelieAngleRad = 0;
    s.wheelieVelRadS = 0;
  } else {
    const antiLoop = Boolean(mods?.wheelieControl);
    const targetDeg = clamp(mods?.wheelieTargetDeg ?? 54, 35, 65);
    const targetRad = (targetDeg * Math.PI) / 180;
    const balancePointRad = (55 * Math.PI) / 180;
    const crashAngleRad = (74 * Math.PI) / 180;

    if (antiLoop) {
      // Wheelie Control smoothly caps & holds pitch right around the chosen balance angle
      if (theta > targetRad - 0.1) {
        netPitchTorque -= (theta - (targetRad - 0.1)) * 4200;
      }
      if (theta > targetRad - 0.04 && s.wheelieVelRadS > 0) {
        s.wheelieVelRadS *= 1 - clamp(dt * 12, 0, 1);
      }
    } else if (theta > balancePointRad && inputs.rearBrake < 0.15) {
      // Past ~55 deg balance point, leaning back & staying on gas tips you past 74 deg!
      netPitchTorque += (theta - balancePointRad) * 950;
    }

    const damping = 3.6 * s.wheelieVelRadS * inertiaPitch * 0.03;
    const alpha = (netPitchTorque - damping) / inertiaPitch;
    s.wheelieVelRadS += alpha * dt;
    s.wheelieVelRadS *= 1 - clamp(dt * 2.0, 0, 1);
    s.wheelieAngleRad += s.wheelieVelRadS * dt;

    if (s.wheelieAngleRad < 0) {
      s.wheelieAngleRad = 0;
      s.wheelieVelRadS = Math.max(0, -s.wheelieVelRadS * 0.22); // realistic fork compression bounce
    } else if (antiLoop && s.wheelieAngleRad > targetRad) {
      s.wheelieAngleRad = targetRad;
      s.wheelieVelRadS = Math.min(0, s.wheelieVelRadS);
    } else if (!antiLoop && s.wheelieAngleRad >= crashAngleRad) {
      // Tipped over backwards! Crash loses the unbanked combo cash
      s.wheelieAngleRad = crashAngleRad;
      s.wheelieVelRadS = 0;
      s.crashed = true;
      s.lastCrashLostCash = Math.round(s.pendingCash);
      s.pendingCash = 0;
      s.wheelieActive = false;
      s.wheelieTimeS = 0;
      s.comboMultiplier = 1.0;
      s.comboLabel = '';
      s.cvtStatusText = 'Umgekippt!';
    }
  }

  // Benchmarks (start clock on throttle input from standstill)
  const kmh = msToKmh(s.speedMs);
  if (s.timeS > 0 || effThrottle > 0.15) {
    s.timeS += dt;
  }
  if (s.zeroTo50S === null && kmh >= 50) s.zeroTo50S = s.timeS;
  if (s.zeroTo100S === null && kmh >= 100) s.zeroTo100S = s.timeS;
  if (s.quarterMileS === null && s.distanceM >= 402.336) s.quarterMileS = s.timeS;
  if (kmh > s.peakRecordedKmh) s.peakRecordedKmh = kmh;
  if (s.accelMs2 > s.peakRecordedAccel) s.peakRecordedAccel = s.accelMs2;
  const wheelieDeg = (s.wheelieAngleRad * 180) / Math.PI;
  if (wheelieDeg > s.peakWheelieDeg) s.peakWheelieDeg = wheelieDeg;

  // =========================================================================
  // WHEELIE CASH, SPEED BONUS & DYNAMIC MULTIPLIERS
  // =========================================================================
  if (!s.crashed) {
    const cashBoost = mods ? clamp(mods.cashBoostMult, 1.0, 10.0) : 1.0;
    const speedBonus =
      kmh >= 135 ? 2.5 : kmh >= 100 ? 1.75 : kmh >= 70 ? 1.0 : kmh >= 40 ? 0.5 : 0;

    if (wheelieDeg >= 10 && kmh >= 8) {
      s.wheelieActive = true;
      s.wheelieTimeS += dt;
      if (s.wheelieTimeS > s.bestRunWheelieS) s.bestRunWheelieS = s.wheelieTimeS;

      const durationBonus = Math.min(3.0, Math.floor(s.wheelieTimeS / 0.8) * 0.25);
      const balanceBonus = wheelieDeg >= 34 && wheelieDeg <= 64 ? 1.0 : 0;
      const mult = clamp(1.0 + durationBonus + speedBonus + balanceBonus, 1.0, 8.0);
      s.comboMultiplier = mult;
      const tags: string[] = ['Wheelie'];
      if (balanceBonus > 0) tags.push('Balance');
      if (speedBonus >= 1.0) tags.push('Speed');
      s.comboLabel = tags.join(' + ');

      s.pendingCash += 18 * mult * cashBoost * dt;
    } else {
      // Clean landing banks the active wheelie combo immediately!
      if (s.wheelieActive && wheelieDeg <= 6) {
        const landed = Math.round(s.pendingCash);
        if (landed > 0) {
          s.bankedCashDelta += landed;
          s.lastBankedCash = landed;
          s.lastBankedTimerS = 2.4;
        }
        s.pendingCash = 0;
        s.wheelieActive = false;
        s.wheelieTimeS = 0;
      }

      // High-speed multiplier cash ticks directly into wallet every 15 €
      if (kmh >= 55) {
        const spdMult = clamp(1.0 + speedBonus, 1.0, 4.0);
        s.comboMultiplier = spdMult;
        s.comboLabel = kmh >= 110 ? 'Topspeed' : 'Highspeed';
        s.speedBonusAccum += 5.5 * spdMult * cashBoost * dt;
        if (s.speedBonusAccum >= 15) {
          const payout = Math.floor(s.speedBonusAccum);
          s.speedBonusAccum -= payout;
          s.bankedCashDelta += payout;
          s.lastBankedCash = payout;
          s.lastBankedTimerS = 1.6;
        }
      } else if (!s.wheelieActive) {
        s.comboMultiplier = 1.0;
        s.comboLabel = '';
      }
    }
  }

  return s;
}
