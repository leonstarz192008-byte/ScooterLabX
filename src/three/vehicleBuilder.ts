import * as THREE from 'three';
import { getPartById } from '../data/parts';
import { getVehicleById } from '../data/vehicles';
import { PlateConfig, TuningSetup, VehicleSpec, XrayMode } from '../types/scooter';
import { fitExhaustModelToMount, fitScooterModelToChassis } from './customModelLoader';
import { ProceduralTextureSet } from './proceduralTextures';
import {
  buildDetailedCockpit,
  buildDetailedExhaust,
  buildDetailedLicensePlate,
  buildDetailedWheel,
  createArchedPanel,
  createLoftedShell,
} from './vehicleParts';

export interface BuiltVehicleRig {
  /** Root positioned at rear axle ground contact (y=0, x=0, z=0) so wheelies pivot naturally around the rear tire! */
  root: THREE.Group;
  pitchPivot: THREE.Group;
  frontWheelSpin: THREE.Group;
  rearWheelSpin: THREE.Group;
  steeringPivot: THREE.Group;
  exhaustTipWorldLocal: THREE.Vector3;
  plateTipLocal: THREE.Vector3 | null;
  fairingMaterials: THREE.MeshStandardMaterial[];
  crankSpin: THREE.Object3D | null;
  variatorSpin: THREE.Object3D | null;
  clutchSpin: THREE.Object3D | null;
  frontRotorMat?: THREE.MeshStandardMaterial | null;
  dispose: () => void;
}

/** Crisp beveled panel for sharp livery accents / frame spars */
function sharpPanel(pts: Array<[number, number]>, depth: number, bevel = 0.008): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.75,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Main modular vehicle builder — doubly-curved lofted bodywork, multi-part wheels with wave rotors,
 * welded-cone exhausts, open mechanical engine bays, recessed LED/projector headlights, and GLB overrides.
 */
export function buildVehicleRig(
  setup: TuningSetup,
  textures: ProceduralTextureSet,
  xrayMode: XrayMode,
  plateConfig?: PlateConfig,
  customScooterModel?: THREE.Group | null,
  customExhaustModel?: THREE.Group | null
): BuiltVehicleRig {
  const vehicle: VehicleSpec = getVehicleById(setup.vehicleId);
  const c = vehicle.chassis;
  const isMoped = vehicle.drivetrain === 'manual';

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
  const manualClutch = getPartById(setup.parts.manualClutch);
  const belt = getPartById(setup.parts.belt);
  const rims = getPartById(setup.parts.rims);
  const tires = getPartById(setup.parts.tires);
  const shock = getPartById(setup.parts.shock);
  const handlebar = getPartById(setup.parts.handlebar);
  const grips = getPartById(setup.parts.grips);
  const seat = getPartById(setup.parts.seat);
  const paint = getPartById(setup.parts.fairingColor);
  const light = getPartById(setup.parts.lighting);

  const isOemPaint = !paint || paint.visual.color === 'OEM';
  const primaryColor = isOemPaint ? c.defaultPrimaryColor : paint.visual.color;
  const secondaryColor = isOemPaint ? c.defaultSecondaryColor : (paint.visual.secondaryColor ?? '#111827');
  const accentHex = c.defaultAccentColor;

  const fairingOpacity = xrayMode === 'ghost' ? 0.2 : xrayMode === 'hidden' ? 0.0 : 1.0;
  const fairingTransparent = xrayMode !== 'solid';

  const makeFairingMat = (hex: string, roughness = 0.18, metalness = 0.42) =>
    new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: isOemPaint ? roughness : (paint?.visual.roughness ?? roughness),
      metalness: isOemPaint ? metalness : (paint?.visual.metalness ?? metalness),
      clearcoat: isOemPaint || paint?.visual.finish === 'gloss' || paint?.visual.finish === 'metallic' ? 0.9 : 0.0,
      clearcoatRoughness: 0.12,
      transparent: fairingTransparent,
      opacity: fairingOpacity,
      depthWrite: !fairingTransparent,
      visible: xrayMode !== 'hidden',
    });

  const primaryMat = makeFairingMat(primaryColor);
  const secondaryMat = makeFairingMat(secondaryColor, 0.3, 0.28);
  const fairingMaterials = [primaryMat, secondaryMat];

  const frameMat = new THREE.MeshStandardMaterial({ color: c.frameColor, metalness: 0.82, roughness: 0.26 });
  const darkPlasticMat = new THREE.MeshStandardMaterial({ color: '#171a21', roughness: 0.72, metalness: 0.14 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: '#13151a', roughness: 0.9, metalness: 0.05 });
  const engineCaseMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.86, roughness: 0.26 });
  const aluminumMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.9, roughness: 0.2 });
  const radiatorMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    map: textures.radiatorMap,
    metalness: 0.75,
    roughness: 0.35,
  });
  const clearLensMat = new THREE.MeshPhysicalMaterial({
    color: '#e2e8f0',
    roughness: 0.06,
    metalness: 0.08,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });

  const root = new THREE.Group();
  const pitchPivot = new THREE.Group();
  root.add(pitchPivot);

  const wb = c.wheelbase;
  const sH = c.seatHeight;
  const sharp = c.fairingSharpness;

  // ---------------- WHEELS ----------------
  const rimCol = rims?.id === 'rim-oem-5' ? c.wheelBaseColor : (rims?.visual.color ?? c.wheelBaseColor);
  const useWireSpokes =
    rims?.id === 'rim-oem-5' &&
    (c.bodyStyle === 'enduro' || vehicle.id === 'aprilia-sx50-2019' || vehicle.id === 'derbi-senda-xtreme-2014');

  const rearWheelSpin = buildDetailedWheel(
    c.rearWheelRadius,
    c.rearTireWidth,
    rimCol,
    rims?.visual.secondaryColor,
    rims?.visual.styleTag ?? '5spoke',
    tires?.visual.styleTag ?? 'street',
    tires?.visual.color ?? '#1e2025',
    tires?.visual.roughness ?? 0.86,
    true,
    useWireSpokes,
    textures
  );
  rearWheelSpin.position.set(0, c.rearWheelRadius, 0);
  pitchPivot.add(rearWheelSpin);

  // Connected Steering Assembly Pivot (centered directly on head tube)
  const headPivotX = wb - 0.14;
  const headPivotY = sH - 0.04;
  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(headPivotX, headPivotY, 0);
  pitchPivot.add(steeringPivot);

  const frontWheelSpin = buildDetailedWheel(
    c.frontWheelRadius,
    c.frontTireWidth,
    rimCol,
    rims?.visual.secondaryColor,
    rims?.visual.styleTag ?? '5spoke',
    tires?.visual.styleTag ?? 'street',
    tires?.visual.color ?? '#1e2025',
    tires?.visual.roughness ?? 0.86,
    false,
    useWireSpokes,
    textures
  );
  frontWheelSpin.position.set(wb - headPivotX, c.frontWheelRadius - headPivotY, 0);
  steeringPivot.add(frontWheelSpin);

  // ---------------- CONTINUOUS FRONT FORKS, DUST SEALS, TRIPLE CLAMP & FENDER ----------------
  const forkColor = c.frontForkType === 'usd' ? '#eab308' : '#cbd5e1';
  const forkMat = new THREE.MeshStandardMaterial({ color: forkColor, metalness: 0.92, roughness: 0.16 });
  const forkLowerMat = new THREE.MeshStandardMaterial({ color: '#1b1e25', metalness: 0.68, roughness: 0.3 });
  const forkSpanZ = c.frontTireWidth * 0.74 + 0.026;

  const fwLocal = frontWheelSpin.position;
  const topForkPos = new THREE.Vector3(0.02, -0.02, 0);
  const forkVec = fwLocal.clone().sub(topForkPos);
  const forkLength = forkVec.length();
  const forkAngle = Math.atan2(forkVec.x, -forkVec.y);

  for (const side of c.frontForkType === 'leading_link' ? [1] : [-1, 1]) {
    const leg = new THREE.Group();
    const isUsd = c.frontForkType === 'usd';
    const upper = new THREE.Mesh(
      new THREE.CylinderGeometry(isUsd ? 0.025 : 0.017, isUsd ? 0.024 : 0.017, forkLength * 0.56, 14),
      isUsd ? forkMat : forkLowerMat
    );
    upper.position.y = forkLength * 0.22;

    const lower = new THREE.Mesh(
      new THREE.CylinderGeometry(isUsd ? 0.018 : 0.024, isUsd ? 0.018 : 0.023, forkLength * 0.56, 14),
      isUsd ? forkLowerMat : forkMat
    );
    lower.position.y = -forkLength * 0.22;

    // Fork dust seal collar
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 14), rubberMat);
    seal.position.y = -forkLength * 0.02;

    // Lower machined axle lug
    const axleLug = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.044, 0.03), aluminumMat);
    axleLug.position.y = -forkLength * 0.48;

    leg.add(upper, lower, seal, axleLug);

    if (isMoped && isUsd) {
      // Protective MX fork slider guards
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.034, forkLength * 0.36, 0.014), darkPlasticMat);
      guard.position.set(0.02, -forkLength * 0.24, side * 0.014);
      leg.add(guard);
    }

    leg.position.set(
      (topForkPos.x + fwLocal.x) * 0.5,
      (topForkPos.y + fwLocal.y) * 0.5,
      side * forkSpanZ
    );
    leg.rotation.z = forkAngle;
    steeringPivot.add(leg);
  }

  // CNC Triple Clamps + Steering Stem
  const clampGeo = new THREE.BoxGeometry(0.072, 0.024, forkSpanZ * 2 + 0.056);
  const topClamp = new THREE.Mesh(clampGeo, aluminumMat);
  topClamp.position.set(0.01, -0.01, 0);
  steeringPivot.add(topClamp);

  const lowClamp = new THREE.Mesh(clampGeo, frameMat);
  lowClamp.position.set(0.045, -0.17, 0);
  steeringPivot.add(lowClamp);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.027, 0.27, 14), frameMat);
  stem.position.set(-0.015, 0.05, 0);
  stem.rotation.z = 0.24;
  steeringPivot.add(stem);

  // Contoured curved front fender
  const fenderGeo = isMoped
    ? createArchedPanel(
        [
          { x: fwLocal.x - 0.14, y: fwLocal.y + c.frontWheelRadius + 0.05, halfW: 0.07, thickness: 0.018, camber: 0.02 },
          { x: fwLocal.x + 0.02, y: fwLocal.y + c.frontWheelRadius + 0.13, halfW: 0.088, thickness: 0.02, camber: 0.026 },
          { x: fwLocal.x + 0.22, y: fwLocal.y + c.frontWheelRadius + 0.14, halfW: 0.076, thickness: 0.016, camber: 0.022 },
          { x: fwLocal.x + 0.36, y: fwLocal.y + c.frontWheelRadius + 0.11, halfW: 0.048, thickness: 0.012, camber: 0.014 },
        ],
        8
      )
    : createArchedPanel(
        [
          { x: fwLocal.x - 0.14, y: fwLocal.y + c.frontWheelRadius * 0.72, halfW: c.frontTireWidth * 0.62, thickness: 0.016, camber: 0.022 },
          { x: fwLocal.x - 0.04, y: fwLocal.y + c.frontWheelRadius * 0.99, halfW: c.frontTireWidth * 0.68, thickness: 0.018, camber: 0.026 },
          { x: fwLocal.x + 0.10, y: fwLocal.y + c.frontWheelRadius * 0.99, halfW: c.frontTireWidth * 0.62, thickness: 0.016, camber: 0.024 },
          { x: fwLocal.x + 0.21, y: fwLocal.y + c.frontWheelRadius * 0.78, halfW: c.frontTireWidth * 0.45, thickness: 0.012, camber: 0.015 },
        ],
        8
      );
  const frontFender = new THREE.Mesh(fenderGeo, primaryMat);
  frontFender.castShadow = true;
  steeringPivot.add(frontFender);

  // ---------------- ENGINE BLOCK & INTERNAL TUNING PARTS ----------------
  let crankSpin: THREE.Object3D | null = null;
  let variatorSpin: THREE.Object3D | null = null;
  let clutchSpin: THREE.Object3D | null = null;

  const engineGroup = new THREE.Group();
  engineGroup.position.copy(
    isMoped
      ? new THREE.Vector3(wb * 0.44, c.rearWheelRadius + 0.12, 0)
      : new THREE.Vector3(0.24, c.rearWheelRadius + 0.02, 0)
  );
  pitchPivot.add(engineGroup);

  // Sculpted Engine Crankcase
  const caseShell = new THREE.Mesh(
    createLoftedShell(
      isMoped
        ? [
            { x: -0.15, yCenter: -0.01, halfH: 0.08, halfW: 0.095, crease: 0.35 },
            { x: 0.0, yCenter: 0.0, halfH: 0.098, halfW: 0.105, crease: 0.4 },
            { x: 0.14, yCenter: -0.01, halfH: 0.075, halfW: 0.09, crease: 0.35 },
          ]
        : [
            { x: -0.24, yCenter: 0.0, halfH: 0.068, halfW: 0.08, crease: 0.3 },
            { x: 0.02, yCenter: 0.0, halfH: 0.088, halfW: 0.09, crease: 0.4 },
            { x: 0.15, yCenter: 0.0, halfH: 0.075, halfW: 0.085, crease: 0.35 },
          ],
      16
    ),
    engineCaseMat
  );
  caseShell.castShadow = true;
  engineGroup.add(caseShell);

  // Water pump / ignition stator housing + coolant hose (LC) or fan shroud (AC)
  const wpCover = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.062, 0.032, 16),
    c.cooling === 'LC' ? engineCaseMat : darkPlasticMat
  );
  wpCover.rotation.x = Math.PI / 2;
  wpCover.position.set(isMoped ? 0.02 : 0.08, 0.0, 0.105);
  engineGroup.add(wpCover);

  // Crankshaft flywheel / stator accent
  const crankGroup = new THREE.Group();
  crankGroup.position.set(isMoped ? 0.02 : 0.08, 0.0, 0.118);
  const crankWeb = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.048, 0.02, 18),
    new THREE.MeshStandardMaterial({ color: crank?.visual.color ?? '#94a3b8', metalness: 0.92, roughness: 0.18 })
  );
  crankWeb.rotation.x = Math.PI / 2;
  const crankAccent = new THREE.Mesh(
    new THREE.BoxGeometry(0.076, 0.015, 0.024),
    new THREE.MeshStandardMaterial({ color: crank?.visual.secondaryColor ?? '#334155', metalness: 0.85, roughness: 0.24 })
  );
  crankGroup.add(crankWeb, crankAccent);
  engineGroup.add(crankGroup);
  crankSpin = crankGroup;

  // Kickstarter lever on left side (CVT) or right side (manual)
  const kickArm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.014), aluminumMat);
  kickArm.position.set(isMoped ? -0.05 : -0.18, 0.03, isMoped ? 0.115 : -0.135);
  kickArm.rotation.z = 0.48;
  const kickPedal = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.045, 8), rubberMat);
  kickPedal.rotation.x = Math.PI / 2;
  kickPedal.position.set(-0.048, 0.01, isMoped ? 0.02 : -0.02);
  kickArm.add(kickPedal);
  engineGroup.add(kickArm);

  // Cylinder (visibly scales 50 -> 70 -> 80 -> 100cc TwoFast!)
  const cylScale = cyl?.visual.scale ?? 1.0;
  const cylBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052 * cylScale, 0.056 * cylScale, 0.125 * cylScale, 16),
    new THREE.MeshStandardMaterial({
      color: cyl?.visual.color ?? '#64748b',
      metalness: cyl?.visual.metalness ?? 0.72,
      roughness: cyl?.visual.roughness ?? 0.38,
    })
  );
  cylBody.position.set(isMoped ? 0.05 : 0.17, isMoped ? 0.15 : 0.04, 0);
  cylBody.rotation.z = isMoped ? -0.18 : -1.25;
  cylBody.castShadow = true;
  engineGroup.add(cylBody);

  if (c.cooling === 'AC' || cylScale >= 1.08) {
    const finMat = new THREE.MeshStandardMaterial({
      color: cyl?.visual.secondaryColor ?? '#475569',
      metalness: 0.85,
      roughness: 0.25,
    });
    for (let i = -2; i <= 2; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.118 * cylScale, 0.008, 0.118 * cylScale), finMat);
      fin.position.set(0, i * 0.021 * cylScale, 0);
      cylBody.add(fin);
    }
  }

  // CNC Cylinder Head (anodized Red / 2Fast Blue / Gold / OEM)
  const headMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056 * cylScale, 0.06 * cylScale, 0.046 * cylScale, 18),
    new THREE.MeshStandardMaterial({
      color: head?.visual.color ?? '#94a3b8',
      metalness: head?.visual.metalness ?? 0.85,
      roughness: head?.visual.roughness ?? 0.22,
    })
  );
  headMesh.position.y = 0.08 * cylScale;
  cylBody.add(headMesh);

  const plugBoot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.013, 0.038, 8),
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.6 })
  );
  plugBoot.position.y = 0.038 * cylScale;
  headMesh.add(plugBoot);

  // LC Coolant Hose from water pump to cylinder
  if (c.cooling === 'LC') {
    const hosePts = isMoped
      ? [new THREE.Vector3(0.05, 0.02, 0.11), new THREE.Vector3(0.13, 0.14, 0.09), new THREE.Vector3(0.22, 0.22, 0.05)]
      : [new THREE.Vector3(0.1, 0.01, 0.11), new THREE.Vector3(0.24, 0.06, 0.09), new THREE.Vector3(0.42, 0.16, 0.06)];
    engineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hosePts), 12, 0.011, 8, false), rubberMat));
  }

  // Reed Valve Block & Intake Manifold
  const reedBlock = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, 0.055, 0.062),
    new THREE.MeshStandardMaterial({
      color: reed?.visual.color ?? '#64748b',
      metalness: reed?.visual.metalness ?? 0.6,
      roughness: reed?.visual.roughness ?? 0.38,
    })
  );
  reedBlock.position.set(isMoped ? -0.05 : 0.12, isMoped ? 0.12 : 0.11, 0);
  engineGroup.add(reedBlock);

  const intakeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.026, 0.09, 12),
    new THREE.MeshStandardMaterial({
      color: intake?.visual.color ?? '#1f2937',
      metalness: intake?.visual.metalness ?? 0.25,
      roughness: intake?.visual.roughness ?? 0.7,
    })
  );
  intakeMesh.rotation.z = isMoped ? 1.15 : 0.52;
  intakeMesh.position.set(isMoped ? -0.1 : 0.1, isMoped ? 0.15 : 0.17, 0);
  engineGroup.add(intakeMesh);

  // Carburetor (visibly grows 12mm -> 32mm PWK!)
  const carbScale = carb?.visual.scale ?? 1.0;
  const carbBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028 * carbScale, 0.032 * carbScale, 0.088 * carbScale, 14),
    new THREE.MeshStandardMaterial({
      color: carb?.visual.color ?? '#a1a1aa',
      metalness: carb?.visual.metalness ?? 0.85,
      roughness: carb?.visual.roughness ?? 0.25,
    })
  );
  carbBody.position.set(isMoped ? -0.16 : 0.07, isMoped ? 0.17 : 0.23, 0);
  engineGroup.add(carbBody);

  const carbCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024 * carbScale, 0.024 * carbScale, 0.018 * carbScale, 12),
    new THREE.MeshStandardMaterial({ color: carb?.visual.secondaryColor ?? '#334155', metalness: 0.75, roughness: 0.3 })
  );
  carbCap.position.y = 0.048 * carbScale;
  carbBody.add(carbCap);

  // Air Filter
  const airStyle = filter?.visual.styleTag ?? 'box';
  const airPos = isMoped ? new THREE.Vector3(-0.27, 0.18, 0) : new THREE.Vector3(-0.08, 0.21, -0.07);
  if (airStyle === 'pod') {
    const pod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.044, 0.11, 16),
      new THREE.MeshStandardMaterial({ color: filter?.visual.color ?? '#f97316', roughness: 0.85 })
    );
    pod.rotation.z = Math.PI / 2;
    pod.position.copy(airPos);
    engineGroup.add(pod);
  } else if (airStyle === 'stack') {
    const stack = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.026, 0.08, 18),
      new THREE.MeshStandardMaterial({ color: filter?.visual.color ?? '#2563eb', metalness: 0.92, roughness: 0.16 })
    );
    stack.rotation.z = Math.PI / 2;
    stack.position.copy(airPos);
    engineGroup.add(stack);
  } else {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.115, 0.08),
      new THREE.MeshStandardMaterial({ color: filter?.visual.color ?? '#18181b', roughness: 0.8 })
    );
    box.position.set(isMoped ? -0.27 : -0.11, isMoped ? 0.19 : 0.15, isMoped ? 0 : -0.12);
    engineGroup.add(box);
    if (airStyle === 'box_sport') {
      const spongeAccent = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.036, 0.086),
        new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.8 })
      );
      spongeAccent.position.copy(box.position);
      engineGroup.add(spongeAccent);
    }
  }

  // Left-side Drivetrain: CVT or Manual Chain/Sprocket
  if (!isMoped) {
    const cvtCoverMat = new THREE.MeshStandardMaterial({
      color: '#222630',
      metalness: 0.68,
      roughness: 0.36,
      transparent: xrayMode !== 'solid',
      opacity: xrayMode === 'solid' ? 1.0 : 0.18,
      depthWrite: xrayMode === 'solid',
      visible: xrayMode !== 'hidden',
    });
    const cvtCover = new THREE.Mesh(
      createLoftedShell(
        [
          { x: -0.29, yCenter: 0.01, halfH: 0.072, halfW: 0.022, crease: 0.5 },
          { x: -0.14, yCenter: 0.01, halfH: 0.068, halfW: 0.026, crease: 0.5 },
          { x: 0.08, yCenter: -0.005, halfH: 0.068, halfW: 0.026, crease: 0.5 },
          { x: 0.16, yCenter: 0.0, halfH: 0.05, halfW: 0.02, crease: 0.4 },
        ],
        14
      ),
      cvtCoverMat
    );
    cvtCover.position.set(0, 0, -0.11);
    engineGroup.add(cvtCover);

    const varG = new THREE.Group();
    varG.position.set(0.06, 0.0, -0.102);
    const varPulley = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.056, 0.024, 18),
      new THREE.MeshStandardMaterial({ color: variator?.visual.color ?? '#cbd5e1', metalness: 0.9, roughness: 0.22 })
    );
    varPulley.rotation.x = Math.PI / 2;
    const varFan = new THREE.Mesh(
      new THREE.BoxGeometry(0.096, 0.012, 0.028),
      new THREE.MeshStandardMaterial({ color: variator?.visual.secondaryColor ?? '#334155', metalness: 0.8 })
    );
    varG.add(varPulley, varFan);
    engineGroup.add(varG);
    variatorSpin = varG;

    const clG = new THREE.Group();
    clG.position.set(-0.24, -0.01, -0.102);
    const clBell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.032, 18),
      new THREE.MeshStandardMaterial({ color: clutch?.visual.color ?? '#64748b', metalness: 0.85, roughness: 0.26 })
    );
    clBell.rotation.x = Math.PI / 2;
    const contraRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.032, 0.008, 8, 16),
      new THREE.MeshStandardMaterial({ color: contra?.visual.color ?? '#52525b', roughness: 0.4 })
    );
    contraRing.position.z = -0.016;
    clG.add(clBell, contraRing);
    engineGroup.add(clG);
    clutchSpin = clG;

    const beltMat = new THREE.MeshStandardMaterial({ color: belt?.visual.secondaryColor ?? '#18181b', roughness: 0.85 });
    const beltTop = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.02, 0.016), beltMat);
    beltTop.position.set(-0.09, 0.036, -0.102);
    const beltBot = beltTop.clone();
    beltBot.position.set(-0.09, -0.045, -0.102);
    engineGroup.add(beltTop, beltBot);
  } else {
    const clBasket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.064, 0.028, 18),
      new THREE.MeshStandardMaterial({ color: manualClutch?.visual.color ?? '#64748b', metalness: 0.88, roughness: 0.24 })
    );
    clBasket.rotation.x = Math.PI / 2;
    clBasket.position.set(-0.04, -0.01, -0.11);
    engineGroup.add(clBasket);
    clutchSpin = clBasket;

    const rearSprocket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.008, 24),
      new THREE.MeshStandardMaterial({ color: '#f97316', metalness: 0.86, roughness: 0.24 })
    );
    rearSprocket.rotation.x = Math.PI / 2;
    rearSprocket.position.set(0, 0, -c.rearTireWidth * 0.56);
    rearWheelSpin.add(rearSprocket);

    // Sculpted cast-aluminum box-section swingarm + chain slider
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(
        createLoftedShell(
          [
            { x: -0.03, yCenter: c.rearWheelRadius, halfH: 0.024, halfW: 0.016, crease: 0.7 },
            { x: wb * 0.22, yCenter: c.rearWheelRadius + 0.02, halfH: 0.03, halfW: 0.019, crease: 0.7 },
            { x: wb * 0.44, yCenter: c.rearWheelRadius + 0.04, halfH: 0.036, halfW: 0.02, crease: 0.7 },
          ],
          10
        ),
        aluminumMat
      );
      arm.position.z = side * (c.rearTireWidth * 0.7);
      arm.castShadow = true;
      pitchPivot.add(arm);
    }

    const chainMat = new THREE.MeshStandardMaterial({ color: '#d4a33b', metalness: 0.88, roughness: 0.26 });
    for (const yOff of [0.062, -0.045]) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(wb * 0.42, 0.012, 0.014), chainMat);
      ch.position.set(wb * 0.21, c.rearWheelRadius + 0.04 + yOff, -c.rearTireWidth * 0.56);
      pitchPivot.add(ch);
    }
  }

  // Rear Shock Absorber + Anodized Clevis + Piggyback
  const shockColor = shock?.visual.color ?? '#27272a';
  const shockSec = shock?.visual.secondaryColor ?? '#94a3b8';
  const shockG = new THREE.Group();
  shockG.position.set(isMoped ? 0.34 : 0.09, c.rearWheelRadius + (isMoped ? 0.25 : 0.21), c.rearShockType === 'mono_center' ? 0 : -0.115);
  shockG.rotation.z = isMoped ? -0.45 : -0.22;
  shockG.add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, isMoped ? 0.32 : 0.28, 12),
      new THREE.MeshStandardMaterial({ color: shockSec, metalness: 0.9, roughness: 0.18 })
    )
  );
  const coilMat = new THREE.MeshStandardMaterial({ color: shockColor, metalness: 0.65, roughness: 0.28 });
  for (let i = -3; i <= 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.0065, 8, 16), coilMat);
    ring.rotation.x = Math.PI / 2;
    ring.rotation.y = 0.14;
    ring.position.y = i * 0.026;
    shockG.add(ring);
  }
  if (shock?.visual.styleTag === 'piggyback') {
    const pig = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.1, 14),
      new THREE.MeshStandardMaterial({ color: '#f97316', metalness: 0.9, roughness: 0.18 })
    );
    pig.position.set(0.04, 0.08, -0.02);
    shockG.add(pig);
  }
  pitchPivot.add(shockG);

  // ---------------- SCULPTED DOUBLY-CURVED CHASSIS & FAIRING BODYWORK ----------------
  if (isMoped) {
    // True 3D Tubular Perimeter / Trellis Frame
    for (const side of [-1, 1]) {
      const upperTube = new THREE.CatmullRomCurve3([
        new THREE.Vector3(wb * 0.36, c.rearWheelRadius + 0.06, side * 0.095),
        new THREE.Vector3(wb * 0.56, sH - 0.12, side * 0.115),
        new THREE.Vector3(wb * 0.79, sH - 0.01, side * 0.045),
      ]);
      const lowerTube = new THREE.CatmullRomCurve3([
        new THREE.Vector3(wb * 0.36, c.rearWheelRadius + 0.06, side * 0.095),
        new THREE.Vector3(wb * 0.55, c.rearWheelRadius + 0.02, side * 0.09),
        new THREE.Vector3(wb * 0.77, sH - 0.16, side * 0.045),
      ]);
      const sparA = new THREE.Mesh(new THREE.TubeGeometry(upperTube, 14, 0.018, 8, false), frameMat);
      const sparB = new THREE.Mesh(new THREE.TubeGeometry(lowerTube, 14, 0.015, 8, false), frameMat);
      sparA.castShadow = true;
      pitchPivot.add(sparA, sparB);

      // Rear subframe loop
      const subCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(wb * 0.42, sH - 0.15, side * 0.09),
        new THREE.Vector3(wb * 0.15, sH - 0.06, side * 0.085),
        new THREE.Vector3(-0.14, sH - 0.01 + c.tailRise * 0.12, side * 0.065),
      ]);
      pitchPivot.add(new THREE.Mesh(new THREE.TubeGeometry(subCurve, 10, 0.011, 8, false), frameMat));

      // Rider & passenger footpegs
      const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.075, 8), aluminumMat);
      peg.rotation.x = Math.PI / 2;
      peg.position.set(wb * 0.42, c.rearWheelRadius + 0.02, side * 0.175);
      pitchPivot.add(peg);
    }

    // Lofted 3D Supermoto Fuel Tank + CNC Fuel Cap
    const tankGeo = createLoftedShell(
      [
        { x: wb * 0.48, yCenter: sH - 0.05, halfH: 0.065, halfW: 0.085, topWidthRatio: 0.75, crease: 0.4 },
        { x: wb * 0.62, yCenter: sH + 0.005, halfH: 0.095, halfW: 0.125, topWidthRatio: 0.68, crease: 0.5 },
        { x: wb * 0.76, yCenter: sH + 0.01, halfH: 0.095, halfW: 0.115, topWidthRatio: 0.6, crease: 0.5 },
        { x: wb * 0.86, yCenter: sH - 0.05, halfH: 0.06, halfW: 0.065, topWidthRatio: 0.65, crease: 0.4 },
      ],
      18
    );
    const tankBody = new THREE.Mesh(tankGeo, primaryMat);
    tankBody.castShadow = true;
    pitchPivot.add(tankBody);

    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.016, 14), aluminumMat);
    fuelCap.position.set(wb * 0.71, sH + 0.095, 0);
    fuelCap.rotation.z = -0.18;
    pitchPivot.add(fuelCap);

    // Sharp Twin Supermoto Radiator Shrouds + Recessed Dual Aluminum Radiators
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(
        sharpPanel(
          [
            [wb * 0.54, sH - 0.05],
            [wb * 0.87, sH - 0.02],
            [wb * 0.78, sH - 0.18],
            [wb * 0.55, sH - 0.15],
          ],
          0.014,
          0.005
        ),
        secondaryMat
      );
      wing.position.z = side * 0.118;
      wing.rotation.y = side * -0.18;
      wing.castShadow = true;
      pitchPivot.add(wing);

      const radPanel = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.145, 0.068), radiatorMat);
      radPanel.position.set(wb * 0.73, c.rearWheelRadius + 0.31, side * 0.072);
      radPanel.rotation.z = 0.28;
      pitchPivot.add(radPanel);
    }

    // Swept Supermoto Side Number Plates & Sharp Ducktail
    const tailGeo = createArchedPanel(
      [
        { x: -0.24, y: sH + 0.03 + c.tailRise * 0.22, halfW: 0.065, thickness: 0.016, camber: 0.016 },
        { x: -0.02, y: sH + 0.01 + c.tailRise * 0.1, halfW: 0.105, thickness: 0.024, camber: 0.022 },
        { x: wb * 0.24, y: sH - 0.02, halfW: 0.125, thickness: 0.034, camber: 0.026 },
        { x: wb * 0.44, y: sH - 0.08, halfW: 0.105, thickness: 0.03, camber: 0.02 },
      ],
      8
    );
    const tail = new THREE.Mesh(tailGeo, primaryMat);
    tail.castShadow = true;
    pitchPivot.add(tail);

    for (const side of [-1, 1]) {
      const sidePlate = new THREE.Mesh(
        sharpPanel(
          [
            [-0.08, sH - 0.03 + c.tailRise * 0.1],
            [wb * 0.22, sH - 0.03],
            [wb * 0.36, sH - 0.13],
            [wb * 0.18, sH - 0.17],
          ],
          0.014,
          0.005
        ),
        secondaryMat
      );
      sidePlate.position.z = side * 0.115;
      sidePlate.rotation.y = side * 0.08;
      pitchPivot.add(sidePlate);
    }

    // Contoured Narrow Enduro / SM Seat
    const seatGeo = createLoftedShell(
      [
        { x: -0.02, yCenter: sH + 0.02 + c.tailRise * 0.06, halfH: 0.036, halfW: 0.072, topWidthRatio: 0.72 },
        { x: wb * 0.22, yCenter: sH + 0.015, halfH: 0.044, halfW: 0.095, topWidthRatio: 0.78 },
        { x: wb * 0.44, yCenter: sH + 0.01, halfH: 0.042, halfW: 0.09, topWidthRatio: 0.74 },
        { x: wb * 0.62, yCenter: sH + 0.055, halfH: 0.03, halfW: 0.065, topWidthRatio: 0.7 },
      ],
      16
    );
    const seatMesh = new THREE.Mesh(
      seatGeo,
      new THREE.MeshStandardMaterial({ color: seat?.visual.color ?? '#1e2026', roughness: seat?.visual.roughness ?? 0.84 })
    );
    seatMesh.castShadow = true;
    pitchPivot.add(seatMesh);

    if (seat?.visual.secondaryColor) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(wb * 0.38, 0.014, 0.145),
        new THREE.MeshStandardMaterial({ color: seat.visual.secondaryColor, roughness: 0.72 })
      );
      stripe.position.set(wb * 0.24, sH + 0.042, 0);
      pitchPivot.add(stripe);
    }

    // Compact LED Rear Tail Lamp tucked under ducktail
    const tailLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 0.024, 0.095),
      new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#ef4444', emissiveIntensity: 1.5 })
    );
    tailLight.position.set(-0.21, sH + 0.005 + c.tailRise * 0.18, 0);
    pitchPivot.add(tailLight);
  } else {
    // --- DOUBLY-CURVED SPORT / COMPACT / MAXI / NAKED SCOOTER ---
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, wb * 0.68, 12), frameMat);
    spine.rotation.z = Math.PI / 2 - 0.12;
    spine.position.set(wb * 0.48, c.rearWheelRadius + 0.09, 0);
    pitchPivot.add(spine);

    const headTube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.56, 12), frameMat);
    headTube.position.set(headPivotX - 0.04, headPivotY - 0.24, 0);
    headTube.rotation.z = 0.24;
    pitchPivot.add(headTube);

    // Textured Floorboard + Aluminum Checker Plate Inserts (or Gilera Runner Tunnel Spine + Fuel Cap!)
    const hasTunnel = c.bodyStyle === 'maxi_scooter' || c.deckLength < 0.38;
    const deck = new THREE.Mesh(
      createLoftedShell(
        [
          { x: wb * 0.24, yCenter: c.rearWheelRadius - 0.015, halfH: 0.038, halfW: 0.175, topWidthRatio: 0.96, bottomWidthRatio: 0.78 },
          { x: wb * 0.5, yCenter: c.rearWheelRadius - 0.02, halfH: 0.038, halfW: 0.18, topWidthRatio: 0.96, bottomWidthRatio: 0.78 },
          { x: wb * 0.73, yCenter: c.rearWheelRadius - 0.005, halfH: 0.042, halfW: 0.165, topWidthRatio: 0.92, bottomWidthRatio: 0.72 },
        ],
        16
      ),
      darkPlasticMat
    );
    deck.castShadow = true;
    pitchPivot.add(deck);

    for (const side of [-1, 1]) {
      const footplate = new THREE.Mesh(new THREE.BoxGeometry(wb * 0.36, 0.008, 0.088), aluminumMat);
      footplate.position.set(wb * 0.48, c.rearWheelRadius + 0.022, side * 0.112);
      pitchPivot.add(footplate);
    }

    if (hasTunnel) {
      const tunnelGeo = createLoftedShell(
        [
          { x: wb * 0.28, yCenter: c.rearWheelRadius + 0.08, halfH: 0.085, halfW: 0.08, topWidthRatio: 0.7, crease: 0.4 },
          { x: wb * 0.5, yCenter: c.rearWheelRadius + 0.1, halfH: 0.095, halfW: 0.095, topWidthRatio: 0.65, crease: 0.45 },
          { x: wb * 0.71, yCenter: c.rearWheelRadius + 0.12, halfH: 0.1, halfW: 0.088, topWidthRatio: 0.68, crease: 0.4 },
        ],
        16
      );
      const tunnel = new THREE.Mesh(tunnelGeo, secondaryMat);
      tunnel.castShadow = true;
      pitchPivot.add(tunnel);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 14), aluminumMat);
      cap.position.set(wb * 0.53, c.rearWheelRadius + 0.195, 0);
      pitchPivot.add(cap);
    }

    // Swept Lower Belly Pan & Side Skirts (tapered V-bottom!)
    const bellySkirt = new THREE.Mesh(
      createLoftedShell(
        [
          { x: wb * 0.24, yCenter: c.rearWheelRadius - 0.035, halfH: 0.044, halfW: 0.165, topWidthRatio: 1.0, bottomWidthRatio: 0.55, crease: 0.6 },
          { x: wb * 0.52, yCenter: c.rearWheelRadius - 0.045, halfH: 0.048, halfW: 0.175, topWidthRatio: 1.0, bottomWidthRatio: 0.55, crease: 0.6 },
          { x: wb * 0.78, yCenter: c.rearWheelRadius - 0.015, halfH: 0.056, halfW: 0.155, topWidthRatio: 0.96, bottomWidthRatio: 0.5, crease: 0.6 },
        ],
        18
      ),
      secondaryMat
    );
    bellySkirt.castShadow = true;
    pitchPivot.add(bellySkirt);

    // Sculpted Open-Wheel-Arch Rear Tail Fairing (swept diagonal underseat line leaving engine & rear tire arch open)
    const rearFairing = new THREE.Mesh(
      createLoftedShell(
        [
          { x: -0.24 - sharp * 0.05, yCenter: sH - 0.07 + c.tailRise * 0.19, halfH: 0.042, halfW: 0.088, topWidthRatio: 0.76, bottomWidthRatio: 0.62, crease: 0.65 },
          { x: -0.06, yCenter: sH - 0.075 + c.tailRise * 0.11, halfH: 0.095, halfW: 0.155, topWidthRatio: 0.85, bottomWidthRatio: 0.68, crease: 0.6 },
          { x: wb * 0.14, yCenter: sH - 0.1, halfH: 0.12, halfW: 0.172, topWidthRatio: 0.88, bottomWidthRatio: 0.72, crease: 0.55 },
          { x: wb * 0.34, yCenter: sH - 0.14, halfH: 0.118, halfW: 0.155, topWidthRatio: 0.84, bottomWidthRatio: 0.72, crease: 0.5 },
          { x: wb * 0.44, yCenter: sH - 0.21, halfH: 0.078, halfW: 0.14, topWidthRatio: 0.82, bottomWidthRatio: 0.78 },
        ],
        20
      ),
      primaryMat
    );
    rearFairing.castShadow = true;
    pitchPivot.add(rearFairing);

    // Lower underseat mud-pan bridge connecting rear fairing smoothly to floorboard
    const seatBridge = new THREE.Mesh(
      createLoftedShell(
        [
          { x: wb * 0.28, yCenter: sH - 0.21, halfH: 0.065, halfW: 0.14, crease: 0.35 },
          { x: wb * 0.38, yCenter: c.rearWheelRadius + 0.12, halfH: 0.06, halfW: 0.145, crease: 0.35 },
          { x: wb * 0.46, yCenter: c.rearWheelRadius + 0.03, halfH: 0.042, halfW: 0.145, crease: 0.3 },
        ],
        14
      ),
      darkPlasticMat
    );
    pitchPivot.add(seatBridge);

    // Inner Rear Wheel Hugger Mudguard + Undertray
    const hugger = new THREE.Mesh(
      createArchedPanel(
        [
          { x: -0.2, y: c.rearWheelRadius + 0.08, halfW: c.rearTireWidth * 0.55, thickness: 0.012, camber: 0.02 },
          { x: -0.09, y: c.rearWheelRadius + 0.135, halfW: c.rearTireWidth * 0.58, thickness: 0.014, camber: 0.022 },
          { x: 0.05, y: c.rearWheelRadius + 0.125, halfW: c.rearTireWidth * 0.55, thickness: 0.012, camber: 0.018 },
        ],
        6
      ),
      darkPlasticMat
    );
    pitchPivot.add(hugger);

    // Swept Sport Livery Boomerang Side Trim + Cooling Gills + Passenger Grab Spoiler
    for (const side of [-1, 1]) {
      const decal = new THREE.Mesh(
        sharpPanel(
          [
            [-0.17, sH - 0.075 + c.tailRise * 0.15],
            [wb * 0.25, sH - 0.135],
            [wb * 0.2, sH - 0.205],
            [-0.11, sH - 0.135 + c.tailRise * 0.14],
          ],
          0.012,
          0.004
        ),
        secondaryMat
      );
      decal.position.z = side * 0.162;
      decal.rotation.y = side * 0.12;
      pitchPivot.add(decal);

      // Side air intake gill slot
      const gill = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.016), darkPlasticMat);
      gill.position.set(wb * 0.27, sH - 0.175, side * 0.148);
      gill.rotation.z = -0.3;
      pitchPivot.add(gill);
    }

    // Rear passenger grab wing / Aerox spoiler
    if (sharp > 0.72) {
      const wing = new THREE.Mesh(
        createArchedPanel(
          [
            { x: -0.25 - sharp * 0.04, y: sH - 0.01 + c.tailRise * 0.2, halfW: 0.09, thickness: 0.016, camber: 0.01 },
            { x: -0.14, y: sH - 0.02 + c.tailRise * 0.15, halfW: 0.115, thickness: 0.018, camber: 0.014 },
          ],
          6
        ),
        secondaryMat
      );
      wing.castShadow = true;
      pitchPivot.add(wing);
    }

    // Doubly-Curved Raked Aerodynamic Front Shield & Supersport V-Beak (completely encloses head tube & clamps!)
    const noseFairing = new THREE.Mesh(
      createLoftedShell(
        [
          { x: wb * 0.73, yCenter: sH - 0.16, halfH: 0.19, halfW: 0.145, topWidthRatio: 0.88, bottomWidthRatio: 0.84, crease: 0.4 },
          { x: wb * 0.84, yCenter: sH - 0.17, halfH: 0.225, halfW: 0.172, topWidthRatio: 0.82, bottomWidthRatio: 0.74, crease: 0.65 },
          { x: wb * 0.945 + sharp * 0.02, yCenter: c.frontWheelRadius + 0.30, halfH: 0.20, halfW: 0.155, topWidthRatio: 0.72, bottomWidthRatio: 0.58, crease: 0.8 },
          { x: wb * 1.03 + sharp * 0.035, yCenter: c.frontWheelRadius + 0.24, halfH: 0.092, halfW: 0.072, topWidthRatio: 0.55, bottomWidthRatio: 0.44, crease: 0.88 },
        ],
        22
      ),
      primaryMat
    );
    noseFairing.castShadow = true;
    pitchPivot.add(noseFairing);

    // Lower Front Belly-V Apron connecting nose smoothly to floorboard
    const lowerApron = new THREE.Mesh(
      createLoftedShell(
        [
          { x: wb * 0.7, yCenter: c.rearWheelRadius + 0.03, halfH: 0.06, halfW: 0.15, topWidthRatio: 0.9, bottomWidthRatio: 0.65, crease: 0.4 },
          { x: wb * 0.81, yCenter: c.rearWheelRadius + 0.085, halfH: 0.095, halfW: 0.155, topWidthRatio: 0.85, bottomWidthRatio: 0.6, crease: 0.55 },
          { x: wb * 0.92, yCenter: c.frontWheelRadius + 0.15, halfH: 0.08, halfW: 0.115, topWidthRatio: 0.75, bottomWidthRatio: 0.5, crease: 0.7 },
        ],
        18
      ),
      primaryMat
    );
    lowerApron.castShadow = true;
    pitchPivot.add(lowerApron);

    // Sculpted Matte Inner Knee-Shield Console + Ignition Lock
    const innerShield = new THREE.Mesh(
      createLoftedShell(
        [
          { x: wb * 0.7, yCenter: sH - 0.18, halfH: 0.175, halfW: 0.136, topWidthRatio: 0.92, bottomWidthRatio: 0.86, crease: 0.28 },
          { x: wb * 0.76, yCenter: sH - 0.18, halfH: 0.19, halfW: 0.145, topWidthRatio: 0.88, bottomWidthRatio: 0.82, crease: 0.3 },
        ],
        16
      ),
      darkPlasticMat
    );
    pitchPivot.add(innerShield);

    const ignitionBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 12), aluminumMat);
    ignitionBarrel.rotation.z = Math.PI / 2 - 0.25;
    ignitionBarrel.position.set(wb * 0.692, sH - 0.13, 0.055);
    pitchPivot.add(ignitionBarrel);

    // Recessed Aluminum Front Radiator / Cooling Intake Grille
    const grillHousing = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.105, 0.145), darkPlasticMat);
    grillHousing.position.set(wb * 0.96 + sharp * 0.02, c.frontWheelRadius + 0.165, 0);
    grillHousing.rotation.z = 0.5;
    pitchPivot.add(grillHousing);

    const grillCore = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.088, 0.128), radiatorMat);
    grillCore.position.set(wb * 0.97 + sharp * 0.02, c.frontWheelRadius + 0.165, 0);
    grillCore.rotation.z = 0.5;
    pitchPivot.add(grillCore);

    // Contoured 2-Level Sport Scooter Seat + Stitched Piping Seam
    const seatGeo = createLoftedShell(
      [
        { x: -0.1, yCenter: sH + 0.035 + c.tailRise * 0.06, halfH: 0.042, halfW: 0.105, topWidthRatio: 0.76, bottomWidthRatio: 0.86 },
        { x: wb * 0.1, yCenter: sH + 0.015, halfH: 0.052, halfW: 0.14, topWidthRatio: 0.8, bottomWidthRatio: 0.9 },
        { x: wb * 0.28, yCenter: sH - 0.018, halfH: 0.046, halfW: 0.132, topWidthRatio: 0.78, bottomWidthRatio: 0.88 },
        { x: wb * 0.41, yCenter: sH - 0.035, halfH: 0.038, halfW: 0.108, topWidthRatio: 0.72, bottomWidthRatio: 0.82 },
      ],
      18
    );
    const seatMesh = new THREE.Mesh(
      seatGeo,
      new THREE.MeshStandardMaterial({ color: seat?.visual.color ?? '#1e2026', roughness: seat?.visual.roughness ?? 0.82 })
    );
    seatMesh.castShadow = true;
    pitchPivot.add(seatMesh);

    if (seat?.visual.secondaryColor) {
      const seam = new THREE.Mesh(
        createArchedPanel(
          [
            { x: -0.06, y: sH + 0.042 + c.tailRise * 0.05, halfW: 0.118, thickness: 0.012, camber: 0.01 },
            { x: wb * 0.24, y: sH - 0.01, halfW: 0.14, thickness: 0.012, camber: 0.01 },
            { x: wb * 0.39, y: sH - 0.03, halfW: 0.116, thickness: 0.012, camber: 0.01 },
          ],
          6
        ),
        new THREE.MeshStandardMaterial({ color: seat.visual.secondaryColor, roughness: 0.68 })
      );
      pitchPivot.add(seam);
    }

    // Slim Rear License-Plate Fender Bracket (cropped clean for Schleifer)
    const shortTail = plateConfig?.style === 'schleifer' || plateConfig?.style === 'off';
    const rearMudguard = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, shortTail ? 0.11 : 0.18, 0.115),
      darkPlasticMat
    );
    rearMudguard.position.set(
      shortTail ? -0.23 : -0.255,
      sH - 0.15 + c.tailRise * 0.16,
      0
    );
    rearMudguard.rotation.z = -0.38;
    pitchPivot.add(rearMudguard);

    // Recessed Twin LED Tail Lamp + Clear Outer Lens
    const tailBucket = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.058, 0.165), darkPlasticMat);
    tailBucket.position.set(-0.225 - sharp * 0.04, sH - 0.088 + c.tailRise * 0.19, 0);
    pitchPivot.add(tailBucket);

    for (const side of [-1, 1]) {
      const tailLed = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.038, 0.062),
        new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#ef4444', emissiveIntensity: 1.55 })
      );
      tailLed.position.set(-0.236 - sharp * 0.04, sH - 0.088 + c.tailRise * 0.19, side * 0.042);
      pitchPivot.add(tailLed);
    }
  }

  // ---------------- CONNECTED COCKPIT, HANDLEBAR, GAUGE, LEVERS & STEALTH MIRRORS ----------------
  const barStyle = handlebar?.visual.styleTag ?? 'stock';
  const barIsDownhill = barStyle === 'downhill' || isMoped || c.bodyStyle === 'naked_scooter';
  const barMat = new THREE.MeshStandardMaterial({
    color: handlebar?.visual.color ?? '#1e293b',
    metalness: handlebar?.visual.metalness ?? 0.78,
    roughness: handlebar?.visual.roughness ?? 0.26,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: grips?.visual.color ?? '#18181b',
    roughness: grips?.visual.roughness ?? 0.88,
  });

  buildDetailedCockpit({
    steeringPivot,
    barIsDownhill,
    isMoped,
    primaryMat,
    secondaryMat,
    darkPlasticMat,
    frameMat,
    barMat,
    gripMat,
    textures,
  });

  // ---------------- RECESSED PROJECTOR / LED HEADLIGHTS + CLEAR POLYCARBONATE LENS ----------------
  const lightStyle = light?.visual.styleTag ?? 'halogen';
  const lightColor = light?.visual.color ?? '#fef3c7';
  const isRaceCover = lightStyle === 'race';
  const lightMat = new THREE.MeshStandardMaterial({
    color: isRaceCover ? '#18181b' : lightColor,
    emissive: isRaceCover ? '#000000' : lightColor,
    emissiveIntensity: isRaceCover ? 0 : 1.75,
    roughness: 0.1,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: isRaceCover ? '#000000' : lightColor,
    emissiveIntensity: isRaceCover ? 0 : 1.4,
    roughness: 0.15,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });

  if (isMoped) {
    // Sharp sculpted MX/Supermoto headlight mask + recessed LED projector
    const mask = new THREE.Mesh(
      createLoftedShell(
        [
          { x: 0.075, yCenter: 0.025, halfH: 0.105, halfW: 0.098, crease: 0.78 },
          { x: 0.12, yCenter: 0.012, halfH: 0.092, halfW: 0.085, topWidthRatio: 0.74, bottomWidthRatio: 0.66, crease: 0.85 },
          { x: 0.155, yCenter: -0.004, halfH: 0.058, halfW: 0.062, crease: 0.9 },
        ],
        16
      ),
      primaryMat
    );
    mask.castShadow = true;
    steeringPivot.add(mask);

    const bucket = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.082, 0.112), darkPlasticMat);
    bucket.position.set(0.145, 0.01, 0);
    bucket.rotation.z = 0.28;
    steeringPivot.add(bucket);

    const lamp = new THREE.Mesh(
      isRaceCover ? new THREE.BoxGeometry(0.016, 0.076, 0.102) : new THREE.BoxGeometry(0.02, 0.066, 0.094),
      lightMat
    );
    lamp.position.set(0.155, 0.01, 0);
    lamp.rotation.z = 0.28;
    steeringPivot.add(lamp);

    if (!isRaceCover) {
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.074, 0.102), clearLensMat);
      visor.position.set(0.163, 0.01, 0);
      visor.rotation.z = 0.28;
      steeringPivot.add(visor);
    }
  } else {
    const hlX = wb * 0.985 + sharp * 0.025;
    const hlY = c.frontWheelRadius + 0.275;

    if (c.headlightStyle === 'dual_sport' || c.headlightStyle === 'naked_twin') {
      for (const side of [-1, 1]) {
        const zOff = side * 0.064;
        // Recessed matte-black reflector housing
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.04, 0.036, 18), darkPlasticMat);
        bezel.rotation.z = Math.PI / 2 - 0.3;
        bezel.rotation.y = side * 0.18;
        bezel.position.set(hlX - 0.008, hlY, zOff);
        pitchPivot.add(bezel);

        // Inner projector bulb
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 10), lightMat);
        bulb.scale.set(0.65, 1, 1);
        bulb.position.set(hlX + 0.002, hlY, zOff);
        pitchPivot.add(bulb);

        // Sleek LED eyebrow / "Böser Blick"
        const brow = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.068), drlMat);
        brow.position.set(hlX + 0.014, hlY + 0.034, zOff);
        brow.rotation.x = side * 0.26;
        brow.rotation.y = side * 0.18;
        pitchPivot.add(brow);

        // Glossy outer clear lens
        const outerLens = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.008, 18), clearLensMat);
        outerLens.rotation.z = Math.PI / 2 - 0.3;
        outerLens.rotation.y = side * 0.18;
        outerLens.position.set(hlX + 0.012, hlY + 0.004, zOff);
        pitchPivot.add(outerLens);

        // Side amber turn indicator
        const blinker = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, 0.014), amberMat);
        blinker.position.set(hlX - 0.045, hlY + 0.04, side * 0.128);
        pitchPivot.add(blinker);
      }
    } else if (c.headlightStyle === 'single_round') {
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.062, 0.036, 20), darkPlasticMat);
      bezel.rotation.z = Math.PI / 2 - 0.28;
      bezel.position.set(hlX - 0.01, hlY + 0.016, 0);
      pitchPivot.add(bezel);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), lightMat);
      bulb.scale.set(0.55, 1, 1);
      bulb.position.set(hlX + 0.002, hlY + 0.018, 0);
      pitchPivot.add(bulb);

      const outerLens = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.008, 20), clearLensMat);
      outerLens.rotation.z = Math.PI / 2 - 0.28;
      outerLens.position.set(hlX + 0.012, hlY + 0.02, 0);
      pitchPivot.add(outerLens);
    } else {
      // Aggressive V-shaped Angry Eye / Strip LED (NRG Power, Speedfight 3, Malaguti F12, SR50 Street)
      for (const side of [-1, 1]) {
        const zOff = side * 0.058;
        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.048, 0.095), darkPlasticMat);
        housing.position.set(hlX - 0.004, hlY + 0.008, zOff);
        housing.rotation.z = 0.28;
        housing.rotation.x = side * 0.22;
        housing.rotation.y = side * 0.22;
        pitchPivot.add(housing);

        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.032, 0.082), lightMat);
        strip.position.set(hlX + 0.01, hlY + 0.01, zOff);
        strip.rotation.z = 0.28;
        strip.rotation.x = side * 0.22;
        strip.rotation.y = side * 0.22;
        pitchPivot.add(strip);

        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.042, 0.092), clearLensMat);
        lens.position.set(hlX + 0.018, hlY + 0.012, zOff);
        lens.rotation.z = 0.28;
        lens.rotation.x = side * 0.22;
        lens.rotation.y = side * 0.22;
        pitchPivot.add(lens);
      }
    }
  }

  // ---------------- WELDED-CONE EXHAUST ----------------
  const exhMountStart = isMoped
    ? new THREE.Vector3(wb * 0.44 + 0.1, c.rearWheelRadius + 0.26, 0.06)
    : new THREE.Vector3(0.42, c.rearWheelRadius + 0.02, 0.055);
  let exhaustGroup: THREE.Group;
  let tipLocal: THREE.Vector3;
  if (customExhaustModel) {
    const fittedExh = fitExhaustModelToMount(customExhaustModel, c.rearWheelRadius, isMoped);
    exhaustGroup = fittedExh.group;
    tipLocal = fittedExh.tipLocal;
  } else {
    const builtExh = buildDetailedExhaust(
      exh?.visual.exhaustShape ?? 'stock_box',
      exh?.visual.color ?? '#27272a',
      exh?.visual.silencerColor ?? '#3f3f46',
      exh?.visual.metalness ?? 0.65,
      exh?.visual.roughness ?? 0.4,
      isMoped,
      textures.carbonMap,
      exh?.visual.finish === 'carbon',
      exhMountStart,
      c.rearWheelRadius
    );
    exhaustGroup = builtExh.group;
    tipLocal = builtExh.tipLocal;
  }
  pitchPivot.add(exhaustGroup);

  // ---------------- CUSTOM SCOOTER GLB OVERLAY ----------------
  if (customScooterModel) {
    const toHide: THREE.Object3D[] = [];
    pitchPivot.children.forEach((child) => {
      if (child !== exhaustGroup && child !== steeringPivot) {
        toHide.push(child);
      }
    });
    toHide.forEach((cObj) => {
      cObj.visible = false;
    });
    steeringPivot.visible = false;
    const fittedScooter = fitScooterModelToChassis(customScooterModel, wb);
    pitchPivot.add(fittedScooter);
  }

  // ---------------- KENNZEICHEN & KENNZEICHEN-SCHLEIFER ----------------
  let plateTipLocal: THREE.Vector3 | null = null;
  if (plateConfig && plateConfig.style !== 'off') {
    const builtPlate = buildDetailedLicensePlate(
      plateConfig,
      isMoped,
      c.rearWheelRadius,
      sH,
      c.tailRise
    );
    pitchPivot.add(builtPlate.group);
    if (plateConfig.style === 'schleifer') {
      plateTipLocal = builtPlate.scrapeTipLocal;
    }
  }

  const sharedTextures = new Set<THREE.Texture | null>([
    textures.concreteMap,
    textures.concreteBump,
    textures.asphaltMap,
    textures.asphaltBump,
    textures.rollerMap,
    textures.contactShadow,
    textures.carbonMap,
    textures.tireBump,
    textures.radiatorMap,
    textures.dashMap,
  ]);

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          const std = m as THREE.MeshStandardMaterial;
          if (std.map && !sharedTextures.has(std.map)) std.map.dispose();
          if (std.bumpMap && !sharedTextures.has(std.bumpMap)) std.bumpMap.dispose();
          if (std.emissiveMap && !sharedTextures.has(std.emissiveMap)) std.emissiveMap.dispose();
          m.dispose();
        });
      }
    });
  };

  let frontRotorMat: THREE.MeshStandardMaterial | null = null;
  frontWheelSpin.traverse((child) => {
    if (child instanceof THREE.Mesh && child.name === 'frontRotorMesh' && child.material instanceof THREE.MeshStandardMaterial) {
      frontRotorMat = child.material;
    }
  });

  return {
    root,
    pitchPivot,
    frontWheelSpin,
    rearWheelSpin,
    steeringPivot,
    exhaustTipWorldLocal: tipLocal,
    plateTipLocal,
    fairingMaterials,
    crankSpin,
    variatorSpin,
    clutchSpin,
    frontRotorMat,
    dispose,
  };
}
