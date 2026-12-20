import * as THREE from 'three';
import { getPartById } from '../data/parts';
import { getVehicleById } from '../data/vehicles';
import { PlateConfig, TuningSetup, VehicleSpec, XrayMode } from '../types/scooter';
import { fitExhaustModelToMount, fitScooterModelToChassis } from './customModelLoader';
import { ProceduralTextureSet } from './proceduralTextures';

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
  dispose: () => void;
}

/** Smooth spline-based extruded panel (zero boxy slabs!) */
function smoothPanel(
  pts: Array<[number, number]>,
  depth: number,
  bevel = 0.018,
  tension = 0.45
): THREE.ExtrudeGeometry {
  const vecs = pts.map(([x, y]) => new THREE.Vector2(x, y));
  const curve = new THREE.SplineCurve([...vecs, vecs[0]]);
  const sampled = curve.getPoints(Math.max(20, pts.length * 6));
  const shape = new THREE.Shape(sampled);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  // Slight unused param guard
  void tension;
  return geo;
}

/** Crisp beveled straight-edge panel for sharp sport ribs / trim decals */
function sharpPanel(
  pts: Array<[number, number]>,
  depth: number,
  bevel = 0.012
): THREE.ExtrudeGeometry {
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

/** Complete multi-part composite wheel with contoured tire, rim lip, Y-spokes, rotor & caliper */
function buildWheel(
  radius: number,
  width: number,
  rimColor: string,
  rimSecondary: string | undefined,
  rimStyle: string,
  tireStyle: string,
  tireColor: string,
  tireRoughness: number,
  isRear: boolean
): THREE.Group {
  const group = new THREE.Group();
  const rimRadius = radius * 0.67;
  const tubeRadius = (radius - rimRadius) * 0.54;
  const torusCenterR = radius - tubeRadius;

  // Tire carcass
  const tireMat = new THREE.MeshStandardMaterial({
    color: tireColor,
    roughness: tireRoughness,
    metalness: 0.06,
  });
  const tireGeo = new THREE.TorusGeometry(torusCenterR, Math.min(tubeRadius * 1.15, width * 0.52), 16, 36);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.scale.set(1, 1, (width / (tubeRadius * 2.02)) * 0.94);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  group.add(tireMesh);

  // Enduro knobby tread blocks
  if (tireStyle === 'knobby') {
    const knobGeo = new THREE.BoxGeometry(0.024, 0.016, width * 0.86);
    const knobMat = new THREE.MeshStandardMaterial({ color: '#17191d', roughness: 0.96 });
    const count = 24;
    const inst = new THREE.InstancedMesh(knobGeo, knobMat, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * (radius - 0.004), Math.sin(a) * (radius - 0.004), 0);
      dummy.rotation.set(0, 0, a + Math.PI / 2);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.computeBoundingSphere();
    group.add(inst);
  }

  // Semi-slick orange sidewall ring accent
  if (tireStyle === 'slick') {
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.45, metalness: 0.1 });
    const stripeGeo = new THREE.TorusGeometry(torusCenterR * 0.92, 0.005, 6, 36);
    for (const side of [-1, 1]) {
      const s = new THREE.Mesh(stripeGeo, stripeMat);
      s.position.z = side * (width * 0.45);
      group.add(s);
    }
  }

  // Rim barrel
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    metalness: 0.86,
    roughness: 0.2,
  });
  const rimGeo = new THREE.CylinderGeometry(rimRadius, rimRadius, width * 0.72, 28, 1, true);
  rimGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(rimGeo, rimMat));

  // Outer rim lip accents
  const lipMat = new THREE.MeshStandardMaterial({
    color: rimSecondary ?? rimColor,
    metalness: 0.9,
    roughness: 0.18,
  });
  const lipGeo = new THREE.TorusGeometry(rimRadius, 0.011, 8, 32);
  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, lipMat);
    lip.position.z = side * (width * 0.35);
    group.add(lip);
  }

  // Center hub
  const hubGeo = new THREE.CylinderGeometry(rimRadius * 0.28, rimRadius * 0.28, width * 0.68, 18);
  hubGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(hubGeo, rimMat));

  // Spokes (5-spoke split OEM vs 10-spoke racing)
  const spokeCount = rimStyle === '10spoke' ? 10 : 5;
  const spokeLen = rimRadius * 0.86;
  const spokeGeo = new THREE.BoxGeometry(spokeLen, rimStyle === '10spoke' ? 0.014 : 0.025, 0.024);
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const sp = new THREE.Mesh(spokeGeo, i % 2 === 0 ? rimMat : lipMat);
    sp.position.set(Math.cos(a) * spokeLen * 0.48, Math.sin(a) * spokeLen * 0.48, 0);
    sp.rotation.z = a + (rimStyle === '10spoke' ? (i % 2 === 0 ? 0.17 : -0.17) : 0);
    group.add(sp);
  }

  // Wave brake rotor + bolts
  const rotorR = rimRadius * 0.63;
  const rotorGeo = new THREE.RingGeometry(rotorR * 0.56, rotorR, 24);
  const rotorMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.94,
    roughness: 0.22,
    side: THREE.DoubleSide,
  });
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.z = isRear ? width * 0.39 : width * 0.39;
  group.add(rotor);

  const calGeo = new THREE.BoxGeometry(0.052, 0.042, 0.036);
  const calMat = new THREE.MeshStandardMaterial({ color: '#dc2626', metalness: 0.7, roughness: 0.28 });
  const cal = new THREE.Mesh(calGeo, calMat);
  cal.position.set(rotorR * 0.72, rotorR * 0.22, rotor.position.z);
  group.add(cal);

  return group;
}

/** Hydro-formed 2-stroke expansion chamber exhaust / OEM muffler */
function buildExhaust(
  shape: string,
  pipeColor: string,
  silencerColor: string,
  metalness: number,
  roughness: number,
  isMoped: boolean,
  carbonMap: THREE.CanvasTexture,
  isCarbon: boolean,
  mountStart: THREE.Vector3,
  rearAxleY: number
): { group: THREE.Group; tipLocal: THREE.Vector3 } {
  const g = new THREE.Group();

  const pipeMat = new THREE.MeshStandardMaterial({ color: pipeColor, metalness, roughness });
  const silMat = new THREE.MeshStandardMaterial({
    color: isCarbon ? '#ffffff' : silencerColor,
    map: isCarbon ? carbonMap : null,
    metalness: isCarbon ? 0.35 : 0.82,
    roughness: isCarbon ? 0.25 : 0.22,
  });

  if (shape === 'stock_box' && !isMoped) {
    const headerPts = [
      mountStart.clone(),
      new THREE.Vector3(mountStart.x - 0.14, mountStart.y - 0.09, mountStart.z + 0.08),
      new THREE.Vector3(mountStart.x - 0.26, rearAxleY - 0.04, 0.155),
    ];
    const header = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(headerPts), 14, 0.017, 10, false), pipeMat);
    header.castShadow = true;
    g.add(header);

    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.42, 18), pipeMat);
    can.rotation.z = Math.PI / 2 - 0.16;
    can.position.set(-0.02, rearAxleY + 0.03, 0.175);
    can.castShadow = true;
    g.add(can);

    const shield = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.072, 0.012),
      new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 0.88, roughness: 0.24 })
    );
    shield.rotation.z = -0.16;
    shield.position.set(-0.03, rearAxleY + 0.04, 0.232);
    g.add(shield);

    const tip = new THREE.Vector3(-0.24, rearAxleY + 0.07, 0.18);
    const tipMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.06, 10), pipeMat);
    tipMesh.rotation.z = Math.PI / 2 - 0.2;
    tipMesh.position.copy(tip);
    g.add(tipMesh);

    return { group: g, tipLocal: tip.clone().add(new THREE.Vector3(-0.04, 0.01, 0)) };
  }

  const bellyRadius = shape === 'high_end_hydro' ? 0.07 : shape === 'racing_belly' ? 0.06 : 0.046;

  const curvePts = isMoped
    ? [
        mountStart.clone(),
        new THREE.Vector3(mountStart.x + 0.1, mountStart.y - 0.05, mountStart.z + 0.1),
        new THREE.Vector3(mountStart.x - 0.02, mountStart.y + 0.06, 0.175),
        new THREE.Vector3(0.32, rearAxleY + 0.36, 0.165),
        new THREE.Vector3(0.06, rearAxleY + 0.45, 0.15),
      ]
    : [
        mountStart.clone(),
        new THREE.Vector3(mountStart.x - 0.12, mountStart.y - 0.1, 0.115),
        new THREE.Vector3(mountStart.x - 0.26, rearAxleY - 0.065, 0.175),
        new THREE.Vector3(0.14, rearAxleY - 0.04, 0.19),
        new THREE.Vector3(0.02, rearAxleY + 0.05, 0.19),
        new THREE.Vector3(-0.09, rearAxleY + 0.16, 0.185),
      ];

  const curve = new THREE.CatmullRomCurve3(curvePts);
  const segs = 24;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const p0 = curve.getPoint(t0);
    const p1 = curve.getPoint(t1);
    const rAt = (t: number) => {
      if (t < 0.25) return 0.017 + (t / 0.25) * 0.008;
      if (t < 0.56) return 0.025 + ((t - 0.25) / 0.31) * (bellyRadius - 0.025);
      if (t < 0.85) return bellyRadius - ((t - 0.56) / 0.29) * (bellyRadius - 0.018);
      return 0.018;
    };
    const r0 = rAt(t0);
    const r1 = rAt(t1);
    const len = p0.distanceTo(p1) * 1.1;
    const cylGeo = new THREE.CylinderGeometry(r1, r0, len, 14);
    const segMat =
      shape === 'high_end_hydro' && i % 3 === 0
        ? new THREE.MeshStandardMaterial({ color: '#a07c64', metalness: 0.92, roughness: 0.2 })
        : pipeMat;
    const seg = new THREE.Mesh(cylGeo, segMat);
    const mid = p0.clone().lerp(p1, 0.5);
    seg.position.copy(mid);
    seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
    seg.castShadow = true;
    g.add(seg);
  }

  const silStart = curve.getPoint(1);
  const silLength = shape === 'high_end_hydro' ? 0.28 : 0.25;
  const silAngle = isMoped ? 0.16 : 0.36;
  const silGeo = new THREE.CylinderGeometry(0.032, 0.032, silLength, 16);
  silGeo.rotateZ(Math.PI / 2 - silAngle);
  const silMesh = new THREE.Mesh(silGeo, silMat);
  silMesh.position.set(
    silStart.x - Math.cos(silAngle) * silLength * 0.45,
    silStart.y + Math.sin(silAngle) * silLength * 0.45,
    silStart.z
  );
  silMesh.castShadow = true;
  g.add(silMesh);

  const clampMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.18 });
  const clampGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.022, 16);
  clampGeo.rotateZ(Math.PI / 2 - silAngle);
  const clampMesh = new THREE.Mesh(clampGeo, clampMat);
  clampMesh.position.copy(silMesh.position);
  g.add(clampMesh);

  const tipLocal = new THREE.Vector3(
    silMesh.position.x - Math.cos(silAngle) * silLength * 0.52,
    silMesh.position.y + Math.sin(silAngle) * silLength * 0.52,
    silStart.z
  );
  const stinger = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.055, 10), clampMat);
  stinger.rotation.z = Math.PI / 2 - silAngle;
  stinger.position.copy(tipLocal);
  g.add(stinger);

  return { group: g, tipLocal };
}

function buildLicensePlate(
  plateConfig: PlateConfig,
  isMoped: boolean,
  rearWheelRadius: number,
  seatHeight: number,
  tailRise: number
): { group: THREE.Group; scrapeTipLocal: THREE.Vector3 } {
  const g = new THREE.Group();
  const isSchleifer = plateConfig.style === 'schleifer';

  const inkHex =
    plateConfig.yearColor === 'green'
      ? '#15803d'
      : plateConfig.yearColor === 'black'
        ? '#0f172a'
        : '#1d4ed8';

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 160);

  ctx.strokeStyle = inkHex;
  ctx.lineWidth = 7;
  ctx.strokeRect(5, 5, 118, 150);

  ctx.fillStyle = inkHex;
  ctx.font = 'bold 42px monospace';
  ctx.textAlign = 'center';
  ctx.fillText((plateConfig.textTop || '684').toUpperCase().slice(0, 4), 64, 56);
  ctx.fillText((plateConfig.textBottom || 'SLX').toUpperCase().slice(0, 4), 64, 110);

  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('GDV 26', 64, 138);

  if (isSchleifer) {
    // Authentic scraped/ground lower metal edge on Kennzeichen-Schleifer!
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 136, 128, 24);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      ctx.moveTo(6 + i * 9, 134);
      ctx.lineTo(14 + i * 9, 160);
      ctx.stroke();
    }
  }

  const plateTex = new THREE.CanvasTexture(canvas);
  plateTex.colorSpace = THREE.SRGBColorSpace;

  const holderMat = new THREE.MeshStandardMaterial({
    color: '#18181b',
    metalness: 0.72,
    roughness: 0.32,
  });
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(isSchleifer ? 0.14 : 0.08, 0.016, 0.036),
    holderMat
  );
  arm.position.set(isSchleifer ? 0.045 : 0.03, 0.055, 0);
  arm.rotation.z = isSchleifer ? -0.35 : 0.25;
  g.add(arm);

  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(0.006, 0.142, 0.12),
    holderMat
  );
  backing.castShadow = true;
  g.add(backing);

  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.114, 0.136),
    new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: isSchleifer ? 0.42 : 0.28,
      metalness: isSchleifer ? 0.35 : 0.12,
    })
  );
  face.rotation.y = -Math.PI / 2;
  face.position.x = -0.004;
  g.add(face);

  if (isSchleifer) {
    // Tilted backward/upward cleanly behind the tail so all digits show & wheelies scrape asphalt!
    g.position.set(-0.355, isMoped ? seatHeight - 0.12 : rearWheelRadius + 0.135, 0);
    g.rotation.z = 0.56;
  } else {
    g.position.set(-0.33, isMoped ? seatHeight - 0.08 + tailRise * 0.1 : rearWheelRadius + 0.25, 0);
    g.rotation.z = -0.34;
  }

  const scrapeTipLocal = new THREE.Vector3(g.position.x - 0.06, g.position.y - 0.065, 0);
  return { group: g, scrapeTipLocal };
}

/**
 * Main modular vehicle builder — sculpted curved bodywork, fully connected steering column,
 * mirrors, brake levers, recessed dual headlights, Kennzeichen + Schleifer, and GLB overrides.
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

  const fairingOpacity = xrayMode === 'ghost' ? 0.2 : xrayMode === 'hidden' ? 0.0 : 1.0;
  const fairingTransparent = xrayMode !== 'solid';

  const makeFairingMat = (hex: string, roughness = 0.2, metalness = 0.45) =>
    new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: isOemPaint ? roughness : (paint?.visual.roughness ?? roughness),
      metalness: isOemPaint ? metalness : (paint?.visual.metalness ?? metalness),
      clearcoat: isOemPaint || paint?.visual.finish === 'gloss' || paint?.visual.finish === 'metallic' ? 0.85 : 0.0,
      clearcoatRoughness: 0.14,
      transparent: fairingTransparent,
      opacity: fairingOpacity,
      depthWrite: !fairingTransparent,
      visible: xrayMode !== 'hidden',
    });

  const primaryMat = makeFairingMat(primaryColor);
  const secondaryMat = makeFairingMat(secondaryColor, 0.32, 0.3);
  const fairingMaterials = [primaryMat, secondaryMat];

  const frameMat = new THREE.MeshStandardMaterial({ color: c.frameColor, metalness: 0.78, roughness: 0.3 });
  const darkPlasticMat = new THREE.MeshStandardMaterial({ color: '#171a21', roughness: 0.78, metalness: 0.12 });
  const engineCaseMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.84, roughness: 0.28 });

  const root = new THREE.Group();
  const pitchPivot = new THREE.Group();
  root.add(pitchPivot);

  const wb = c.wheelbase;
  const sH = c.seatHeight;
  const sharp = c.fairingSharpness;

  // ---------------- WHEELS ----------------
  const rimCol = rims?.id === 'rim-oem-5' ? c.wheelBaseColor : (rims?.visual.color ?? c.wheelBaseColor);
  const rearWheelSpin = buildWheel(
    c.rearWheelRadius,
    c.rearTireWidth,
    rimCol,
    rims?.visual.secondaryColor,
    rims?.visual.styleTag ?? '5spoke',
    tires?.visual.styleTag ?? 'street',
    tires?.visual.color ?? '#1f2126',
    tires?.visual.roughness ?? 0.85,
    true
  );
  rearWheelSpin.position.set(0, c.rearWheelRadius, 0);
  pitchPivot.add(rearWheelSpin);

  // Connected Steering Assembly Pivot (centered directly on head tube!)
  const headPivotX = wb - 0.14;
  const headPivotY = sH - 0.04;
  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(headPivotX, headPivotY, 0);
  pitchPivot.add(steeringPivot);

  // Front wheel offset relative to steeringPivot so world position == (wb, frontWheelRadius, 0)
  const frontWheelSpin = buildWheel(
    c.frontWheelRadius,
    c.frontTireWidth,
    rimCol,
    rims?.visual.secondaryColor,
    rims?.visual.styleTag ?? '5spoke',
    tires?.visual.styleTag ?? 'street',
    tires?.visual.color ?? '#1f2126',
    tires?.visual.roughness ?? 0.85,
    false
  );
  frontWheelSpin.position.set(wb - headPivotX, c.frontWheelRadius - headPivotY, 0);
  steeringPivot.add(frontWheelSpin);

  // ---------------- CONTINUOUS FRONT FORKS & TRIPLE CLAMP ----------------
  const forkColor = c.frontForkType === 'usd' ? '#eab308' : '#cbd5e1';
  const forkMat = new THREE.MeshStandardMaterial({ color: forkColor, metalness: 0.92, roughness: 0.18 });
  const forkLowerMat = new THREE.MeshStandardMaterial({ color: '#1b1e25', metalness: 0.65, roughness: 0.34 });
  const forkSpanZ = c.frontTireWidth * 0.72 + 0.025;

  const fwLocal = frontWheelSpin.position;
  const topForkPos = new THREE.Vector3(0.02, -0.02, 0);
  const forkVec = fwLocal.clone().sub(topForkPos);
  const forkLength = forkVec.length();
  const forkAngle = Math.atan2(forkVec.x, -forkVec.y);

  for (const side of c.frontForkType === 'leading_link' ? [1] : [-1, 1]) {
    const leg = new THREE.Group();
    const upper = new THREE.Mesh(
      new THREE.CylinderGeometry(c.frontForkType === 'usd' ? 0.024 : 0.017, c.frontForkType === 'usd' ? 0.024 : 0.017, forkLength * 0.56, 12),
      c.frontForkType === 'usd' ? forkMat : forkLowerMat
    );
    upper.position.y = forkLength * 0.22;
    const lower = new THREE.Mesh(
      new THREE.CylinderGeometry(c.frontForkType === 'usd' ? 0.019 : 0.024, c.frontForkType === 'usd' ? 0.019 : 0.024, forkLength * 0.56, 12),
      c.frontForkType === 'usd' ? forkLowerMat : forkMat
    );
    lower.position.y = -forkLength * 0.22;
    leg.add(upper, lower);
    leg.position.set(
      (topForkPos.x + fwLocal.x) * 0.5,
      (topForkPos.y + fwLocal.y) * 0.5,
      side * forkSpanZ
    );
    leg.rotation.z = forkAngle;
    steeringPivot.add(leg);
  }

  // Upper & lower triple clamps (connects forks cleanly to steering stem!)
  const clampGeo = new THREE.BoxGeometry(0.075, 0.026, forkSpanZ * 2 + 0.06);
  const topClamp = new THREE.Mesh(clampGeo, frameMat);
  topClamp.position.set(0.01, -0.01, 0);
  steeringPivot.add(topClamp);
  const lowClamp = new THREE.Mesh(clampGeo, frameMat);
  lowClamp.position.set(0.045, -0.17, 0);
  steeringPivot.add(lowClamp);

  // Connected central steering stem column (reaches cleanly up into handlebar!)
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.28, 12), frameMat);
  stem.position.set(-0.015, 0.05, 0);
  stem.rotation.z = 0.24;
  steeringPivot.add(stem);

  // Contoured curved front fender hugging the front tire
  const fenderGeo = isMoped
    ? smoothPanel(
        [
          [-0.08, 0.14],
          [0.06, 0.24],
          [0.29, 0.23],
          [0.4, 0.18],
          [0.24, 0.19],
          [-0.02, 0.11],
        ],
        c.frontTireWidth + 0.03,
        0.012
      )
    : smoothPanel(
        [
          [-0.14, 0.04],
          [-0.02, 0.14],
          [0.14, 0.15],
          [0.22, 0.06],
          [0.14, 0.09],
          [-0.02, 0.08],
        ],
        c.frontTireWidth + 0.04,
        0.012
      );
  const frontFender = new THREE.Mesh(fenderGeo, primaryMat);
  frontFender.position.set(fwLocal.x - 0.03, fwLocal.y + c.frontWheelRadius * (isMoped ? 0.65 : 0.68), 0);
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

  const caseMesh = new THREE.Mesh(
    isMoped ? new THREE.BoxGeometry(0.28, 0.2, 0.2) : new THREE.BoxGeometry(0.32, 0.18, 0.17),
    engineCaseMat
  );
  caseMesh.castShadow = true;
  engineGroup.add(caseMesh);

  // Crankshaft inspection window / flywheel
  const crankGroup = new THREE.Group();
  crankGroup.position.set(isMoped ? 0.02 : 0.08, 0.0, 0.105);
  const crankWeb = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.056, 0.028, 18),
    new THREE.MeshStandardMaterial({ color: crank?.visual.color ?? '#94a3b8', metalness: 0.92, roughness: 0.18 })
  );
  crankWeb.rotation.x = Math.PI / 2;
  const crankAccent = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.016, 0.032),
    new THREE.MeshStandardMaterial({ color: crank?.visual.secondaryColor ?? '#334155', metalness: 0.85, roughness: 0.24 })
  );
  crankGroup.add(crankWeb, crankAccent);
  engineGroup.add(crankGroup);
  crankSpin = crankGroup;

  // Cylinder (visibly scales 50 -> 70 -> 80 -> 100cc TwoFast!)
  const cylScale = cyl?.visual.scale ?? 1.0;
  const cylBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052 * cylScale, 0.056 * cylScale, 0.125 * cylScale, 14),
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

  if (c.cooling === 'AC' || cylScale >= 1.1) {
    const finMat = new THREE.MeshStandardMaterial({
      color: cyl?.visual.secondaryColor ?? '#475569',
      metalness: 0.85,
      roughness: 0.25,
    });
    for (let i = -2; i <= 2; i++) {
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.062 * cylScale, 0.062 * cylScale, 0.008, 12), finMat);
      fin.position.set(0, i * 0.021 * cylScale, 0);
      cylBody.add(fin);
    }
  }

  // CNC Cylinder Head (anodized Red / 2Fast Blue / Gold / OEM)
  const headMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056 * cylScale, 0.06 * cylScale, 0.046 * cylScale, 16),
    new THREE.MeshStandardMaterial({
      color: head?.visual.color ?? '#94a3b8',
      metalness: head?.visual.metalness ?? 0.85,
      roughness: head?.visual.roughness ?? 0.22,
    })
  );
  headMesh.position.y = 0.08 * cylScale;
  cylBody.add(headMesh);

  const plugBoot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.014, 0.036, 8),
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.6 })
  );
  plugBoot.position.y = 0.038 * cylScale;
  headMesh.add(plugBoot);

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
    new THREE.BoxGeometry(0.06 * carbScale, 0.088 * carbScale, 0.052 * carbScale),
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
      new THREE.BoxGeometry(0.24, 0.12, 0.08),
      new THREE.MeshStandardMaterial({ color: filter?.visual.color ?? '#18181b', roughness: 0.8 })
    );
    box.position.set(isMoped ? -0.27 : -0.11, isMoped ? 0.19 : 0.17, isMoped ? 0 : -0.12);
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
      metalness: 0.65,
      roughness: 0.42,
      transparent: xrayMode !== 'solid',
      opacity: xrayMode === 'solid' ? 1.0 : 0.18,
      depthWrite: xrayMode === 'solid',
      visible: xrayMode !== 'hidden',
    });
    const cvtCover = new THREE.Mesh(
      smoothPanel(
        [
          [-0.28, -0.075],
          [0.14, -0.07],
          [0.17, 0.05],
          [-0.25, 0.09],
        ],
        0.045,
        0.015
      ),
      cvtCoverMat
    );
    cvtCover.position.set(-0.08, 0.0, -0.115);
    engineGroup.add(cvtCover);

    const varG = new THREE.Group();
    varG.position.set(0.06, 0.0, -0.105);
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
    clG.position.set(-0.24, -0.01, -0.105);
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
    beltTop.position.set(-0.09, 0.036, -0.105);
    const beltBot = beltTop.clone();
    beltBot.position.set(-0.09, -0.045, -0.105);
    engineGroup.add(beltTop, beltBot);
  } else {
    const clBasket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.064, 0.028, 16),
      new THREE.MeshStandardMaterial({ color: manualClutch?.visual.color ?? '#64748b', metalness: 0.88, roughness: 0.24 })
    );
    clBasket.rotation.x = Math.PI / 2;
    clBasket.position.set(-0.04, -0.01, -0.11);
    engineGroup.add(clBasket);
    clutchSpin = clBasket;

    const rearSprocket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.008, 22),
      new THREE.MeshStandardMaterial({ color: '#f97316', metalness: 0.85, roughness: 0.24 })
    );
    rearSprocket.rotation.x = Math.PI / 2;
    rearSprocket.position.set(0, 0, -c.rearTireWidth * 0.56);
    rearWheelSpin.add(rearSprocket);

    const swingGeo = new THREE.BoxGeometry(wb * 0.45, 0.048, 0.03);
    const swingMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.84, roughness: 0.24 });
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(swingGeo, swingMat);
      arm.position.set(wb * 0.21, c.rearWheelRadius + 0.02, side * (c.rearTireWidth * 0.68));
      arm.rotation.z = 0.08;
      pitchPivot.add(arm);
    }

    const chainMat = new THREE.MeshStandardMaterial({ color: '#d4a33b', metalness: 0.88, roughness: 0.28 });
    for (const yOff of [0.06, -0.045]) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(wb * 0.4, 0.012, 0.014), chainMat);
      ch.position.set(wb * 0.21, c.rearWheelRadius + 0.04 + yOff, -c.rearTireWidth * 0.56);
      pitchPivot.add(ch);
    }
  }

  // Rear shock absorber
  const shockColor = shock?.visual.color ?? '#27272a';
  const shockSec = shock?.visual.secondaryColor ?? '#94a3b8';
  const shockG = new THREE.Group();
  shockG.position.set(isMoped ? 0.34 : 0.09, c.rearWheelRadius + (isMoped ? 0.25 : 0.21), c.rearShockType === 'mono_center' ? 0 : -0.115);
  shockG.rotation.z = isMoped ? -0.45 : -0.22;
  shockG.add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, isMoped ? 0.32 : 0.28, 10),
      new THREE.MeshStandardMaterial({ color: shockSec, metalness: 0.9, roughness: 0.2 })
    )
  );
  const coilMat = new THREE.MeshStandardMaterial({ color: shockColor, metalness: 0.6, roughness: 0.3 });
  for (let i = -3; i <= 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 14), coilMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = i * 0.026;
    shockG.add(ring);
  }
  if (shock?.visual.styleTag === 'piggyback') {
    const pig = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.1, 12),
      new THREE.MeshStandardMaterial({ color: '#f97316', metalness: 0.9, roughness: 0.18 })
    );
    pig.position.set(0.04, 0.08, -0.02);
    shockG.add(pig);
  }
  pitchPivot.add(shockG);

  // ---------------- SCULPTED CHASSIS & FAIRING SILHOUETTES ----------------
  if (isMoped) {
    // Supermoto / Enduro perimeter frame
    const framePts: Array<[number, number]> = [
      [wb * 0.34, c.rearWheelRadius + 0.06],
      [wb * 0.48, sH - 0.16],
      [wb * 0.78, sH + 0.02],
      [wb * 0.80, sH - 0.1],
      [wb * 0.54, c.rearWheelRadius + 0.02],
    ];
    for (const side of [-1, 1]) {
      const spar = new THREE.Mesh(sharpPanel(framePts, 0.028, 0.008), frameMat);
      spar.position.z = side * 0.115;
      spar.castShadow = true;
      pitchPivot.add(spar);
    }

    // Smooth tank & sharp radiator shrouds
    const tankBody = new THREE.Mesh(
      smoothPanel(
        [
          [wb * 0.48, sH - 0.08],
          [wb * 0.76, sH + 0.1],
          [wb * 0.9, sH - 0.06],
          [wb * 0.72, sH - 0.24],
          [wb * 0.52, sH - 0.16],
        ],
        0.23,
        0.02
      ),
      primaryMat
    );
    tankBody.castShadow = true;
    pitchPivot.add(tankBody);

    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(
        sharpPanel(
          [
            [wb * 0.56, sH - 0.08],
            [wb * 0.88, sH - 0.03],
            [wb * 0.78, sH - 0.2],
            [wb * 0.54, sH - 0.19],
          ],
          0.018,
          0.007
        ),
        secondaryMat
      );
      wing.position.z = side * 0.14;
      pitchPivot.add(wing);
    }

    const tail = new THREE.Mesh(
      smoothPanel(
        [
          [-0.22, sH + 0.03 + c.tailRise * 0.22],
          [wb * 0.22, sH - 0.01],
          [wb * 0.44, sH - 0.12],
          [wb * 0.24, sH - 0.18],
          [-0.08, sH - 0.06 + c.tailRise * 0.14],
        ],
        0.18,
        0.014
      ),
      primaryMat
    );
    tail.castShadow = true;
    pitchPivot.add(tail);

    const seatMesh = new THREE.Mesh(
      smoothPanel(
        [
          [0.02, sH - 0.02],
          [wb * 0.54, sH - 0.02],
          [wb * 0.63, sH + 0.06],
          [wb * 0.55, sH + 0.08],
          [0.04, sH + 0.06],
        ],
        0.16,
        0.018
      ),
      new THREE.MeshStandardMaterial({ color: seat?.visual.color ?? '#1e2026', roughness: seat?.visual.roughness ?? 0.82 })
    );
    seatMesh.castShadow = true;
    pitchPivot.add(seatMesh);

    if (seat?.visual.secondaryColor) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(wb * 0.45, 0.015, 0.185),
        new THREE.MeshStandardMaterial({ color: seat.visual.secondaryColor, roughness: 0.7 })
      );
      stripe.position.set(wb * 0.3, sH + 0.026, 0);
      pitchPivot.add(stripe);
    }

    // Radiator behind front wheel
    const rad = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.2, 0.18),
      new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.82, roughness: 0.35 })
    );
    rad.position.set(wb * 0.72, c.rearWheelRadius + 0.22, 0);
    rad.rotation.z = 0.2;
    pitchPivot.add(rad);
  } else {
    // --- SCULPTED SPORT / COMPACT / MAXI / NAKED SCOOTER ---
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, wb * 0.68, 10), frameMat);
    spine.rotation.z = Math.PI / 2 - 0.12;
    spine.position.set(wb * 0.48, c.rearWheelRadius + 0.09, 0);
    pitchPivot.add(spine);

    const headTube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.56, 12), frameMat);
    headTube.position.set(headPivotX - 0.04, headPivotY - 0.24, 0);
    headTube.rotation.z = 0.24;
    pitchPivot.add(headTube);

    // Lower belly pan & contoured step-through floorboard
    const hasTunnel = c.bodyStyle === 'maxi_scooter' || c.deckLength < 0.38;
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(wb * 0.48, hasTunnel ? 0.16 : 0.06, hasTunnel ? 0.24 : 0.33),
      darkPlasticMat
    );
    deck.position.set(wb * 0.48, c.rearWheelRadius + (hasTunnel ? 0.05 : -0.02), 0);
    deck.castShadow = true;
    pitchPivot.add(deck);

    // Side belly skirt trim (gives low aggressive stance!)
    const bellySkirt = new THREE.Mesh(
      smoothPanel(
        [
          [wb * 0.28, c.rearWheelRadius - 0.04],
          [wb * 0.74, c.rearWheelRadius - 0.05],
          [wb * 0.76, c.rearWheelRadius + 0.05],
          [wb * 0.30, c.rearWheelRadius + 0.04],
        ],
        0.31,
        0.015
      ),
      secondaryMat
    );
    pitchPivot.add(bellySkirt);

    // Sleek sculpted rear body fairing (tapered, curved, rising tail!)
    const rearFairing = new THREE.Mesh(
      smoothPanel(
        [
          [-0.22 - sharp * 0.06, sH - 0.07 + c.tailRise * 0.19],
          [wb * 0.10, sH - 0.04],
          [wb * 0.38, sH - 0.16],
          [wb * 0.37, c.rearWheelRadius + 0.02],
          [0.08, c.rearWheelRadius + 0.16],
          [-0.18, sH - 0.15 + c.tailRise * 0.18],
        ],
        0.29,
        0.028
      ),
      primaryMat
    );
    rearFairing.castShadow = true;
    pitchPivot.add(rearFairing);

    // Racing side livery boomerang decals
    for (const side of [-1, 1]) {
      const decal = new THREE.Mesh(
        sharpPanel(
          [
            [-0.16, sH - 0.08 + c.tailRise * 0.15],
            [wb * 0.27, sH - 0.14],
            [wb * 0.22, sH - 0.22],
            [-0.10, sH - 0.14 + c.tailRise * 0.14],
          ],
          0.012,
          0.004
        ),
        secondaryMat
      );
      decal.position.z = side * 0.175;
      pitchPivot.add(decal);
    }

    // Swept aerodynamic front legshield & beak nose fairing
    const noseFairing = new THREE.Mesh(
      smoothPanel(
        [
          [wb * 0.65, c.frontWheelRadius + 0.05],
          [wb * 0.72, sH - 0.01],
          [wb * 0.87 + sharp * 0.05, sH - 0.04],
          [wb * 0.99 + sharp * 0.04, c.frontWheelRadius + 0.28],
          [wb * 0.84, c.frontWheelRadius + 0.02],
        ],
        0.31,
        0.03
      ),
      primaryMat
    );
    noseFairing.castShadow = true;
    pitchPivot.add(noseFairing);

    // Dark inner knee-shield console wrapping seamlessly around head tube
    const innerShield = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.50, 0.28),
      darkPlasticMat
    );
    innerShield.position.set(wb * 0.72, c.frontWheelRadius + 0.28, 0);
    innerShield.rotation.z = 0.22;
    pitchPivot.add(innerShield);

    // Front intake grill accent
    const grill = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.19), darkPlasticMat);
    grill.position.set(wb * 0.96, c.frontWheelRadius + 0.26, 0);
    grill.rotation.z = 0.35;
    pitchPivot.add(grill);

    // Contoured sport scooter seat (lower nose + raised passenger pad)
    const seatMesh = new THREE.Mesh(
      smoothPanel(
        [
          [-0.08, sH - 0.04],
          [wb * 0.18, sH - 0.05],
          [wb * 0.38, sH - 0.07],
          [wb * 0.41, sH + 0.01],
          [wb * 0.18, sH + 0.04],
          [-0.05, sH + 0.07],
        ],
        0.26,
        0.026
      ),
      new THREE.MeshStandardMaterial({ color: seat?.visual.color ?? '#1e2026', roughness: seat?.visual.roughness ?? 0.8 })
    );
    seatMesh.castShadow = true;
    pitchPivot.add(seatMesh);

    if (seat?.visual.secondaryColor) {
      const seam = new THREE.Mesh(
        new THREE.BoxGeometry(wb * 0.36, 0.016, 0.295),
        new THREE.MeshStandardMaterial({ color: seat.visual.secondaryColor, roughness: 0.7 })
      );
      seam.position.set(wb * 0.16, sH - 0.01, 0);
      pitchPivot.add(seam);
    }

    // Rear license-plate mudguard fender (cropped short when running Schleifer or no plate)
    const shortTail = plateConfig?.style === 'schleifer' || plateConfig?.style === 'off';
    const rearMudguard = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, shortTail ? 0.13 : 0.21, 0.145),
      darkPlasticMat
    );
    rearMudguard.position.set(
      shortTail ? -0.22 : -0.24,
      c.rearWheelRadius + (shortTail ? 0.34 : 0.28),
      0
    );
    rearMudguard.rotation.z = -0.35;
    pitchPivot.add(rearMudguard);

    // Recessed sport taillight
    const tailLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.055, 0.17),
      new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#ef4444', emissiveIntensity: 1.4 })
    );
    tailLight.position.set(-0.22 - sharp * 0.04, sH - 0.09 + c.tailRise * 0.19, 0);
    pitchPivot.add(tailLight);
  }

  // ---------------- CONNECTED HANDLEBAR, GRIPS, LEVERS & MIRRORS ----------------
  const barStyle = handlebar?.visual.styleTag ?? 'stock';
  const barIsDownhill = barStyle === 'downhill' || isMoped || c.bodyStyle === 'naked_scooter';
  const barY = 0.16;

  const barMat = new THREE.MeshStandardMaterial({
    color: handlebar?.visual.color ?? '#1e293b',
    metalness: handlebar?.visual.metalness ?? 0.75,
    roughness: handlebar?.visual.roughness ?? 0.28,
  });

  if (barIsDownhill) {
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.11, 0.09), frameMat);
    riser.position.set(-0.04, barY - 0.04, 0);
    steeringPivot.add(riser);

    const barTube = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.74, 12), barMat);
    barTube.rotation.x = Math.PI / 2;
    barTube.position.set(-0.05, barY, 0);
    barTube.castShadow = true;
    steeringPivot.add(barTube);
  } else {
    // Sculpted cockpit shroud firmly seated on the steering stem!
    const cowlGeo = smoothPanel(
      [
        [-0.14, -0.05],
        [0.06, -0.06],
        [0.12, 0.02],
        [0.02, 0.08],
        [-0.12, 0.07],
      ],
      0.34,
      0.022
    );
    const cowl = new THREE.Mesh(cowlGeo, primaryMat);
    cowl.position.set(-0.03, barY - 0.02, 0);
    cowl.castShadow = true;
    steeringPivot.add(cowl);

    // Side handlebar arms connecting cowl straight to grips
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.56, 10), darkPlasticMat);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(-0.05, barY, 0);
    steeringPivot.add(arm);

    // Digital tachometer cluster glass
    const speedo = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.075, 0.15),
      new THREE.MeshStandardMaterial({ color: '#0f172a', emissive: '#38bdf8', emissiveIntensity: 0.45 })
    );
    speedo.position.set(-0.145, barY + 0.01, 0);
    speedo.rotation.z = -0.35;
    steeringPivot.add(speedo);
  }

  // Grips, brake levers & compact sport mirrors
  const gripMat = new THREE.MeshStandardMaterial({
    color: grips?.visual.color ?? '#18181b',
    roughness: grips?.visual.roughness ?? 0.85,
  });
  const leverMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.2 });
  for (const side of [-1, 1]) {
    const zPos = side * (barIsDownhill ? 0.31 : 0.25);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.125, 12), gripMat);
    grip.rotation.x = Math.PI / 2;
    grip.position.set(-0.05, barY, zPos);
    steeringPivot.add(grip);

    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.012, 0.1), leverMat);
    lever.position.set(0.005, barY - 0.005, zPos - side * 0.035);
    steeringPivot.add(lever);

    // Compact sport mirrors
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.13, 6), frameMat);
    stalk.position.set(-0.02, barY + 0.085, side * 0.17);
    stalk.rotation.x = side * -0.32;
    steeringPivot.add(stalk);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.052, 0.095), darkPlasticMat);
    mirror.position.set(-0.02, barY + 0.14, side * 0.22);
    steeringPivot.add(mirror);
  }

  // ---------------- HEADLIGHTS (CLEANLY PROUD OF FRONT NOSE!) ----------------
  const lightStyle = light?.visual.styleTag ?? 'halogen';
  const lightColor = light?.visual.color ?? '#fef3c7';
  const lightMat = new THREE.MeshStandardMaterial({
    color: lightStyle === 'race' ? '#18181b' : lightColor,
    emissive: lightStyle === 'race' ? '#000000' : lightColor,
    emissiveIntensity: lightStyle === 'race' ? 0 : 1.7,
    roughness: 0.12,
  });

  if (isMoped) {
    const mask = new THREE.Mesh(sharpPanel([[-0.04, -0.14], [0.06, -0.09], [0.08, 0.1], [-0.03, 0.12]], 0.21, 0.014), primaryMat);
    mask.position.set(0.08, 0.02, 0);
    mask.rotation.z = 0.2;
    steeringPivot.add(mask);

    const lamp = new THREE.Mesh(
      lightStyle === 'race' ? new THREE.BoxGeometry(0.02, 0.11, 0.14) : new THREE.BoxGeometry(0.03, 0.095, 0.12),
      lightMat
    );
    lamp.position.set(0.15, 0.02, 0);
    lamp.rotation.z = 0.2;
    steeringPivot.add(lamp);
  } else {
    const hlX = wb * 0.99 + sharp * 0.04 + 0.042;
    const hlY = c.frontWheelRadius + 0.305;
    if (c.headlightStyle === 'dual_sport' || c.headlightStyle === 'naked_twin') {
      for (const side of [-1, 1]) {
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.049, 0.032, 16), darkPlasticMat);
        bezel.rotation.z = Math.PI / 2 - 0.24;
        bezel.position.set(hlX - 0.01, hlY, side * 0.072);
        pitchPivot.add(bezel);
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.038, 16), lightMat);
        lamp.rotation.z = Math.PI / 2 - 0.24;
        lamp.position.set(hlX, hlY, side * 0.072);
        pitchPivot.add(lamp);
      }
    } else if (c.headlightStyle === 'single_round') {
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.032, 18), darkPlasticMat);
      bezel.rotation.z = Math.PI / 2 - 0.24;
      bezel.position.set(hlX - 0.01, hlY + 0.02, 0);
      pitchPivot.add(bezel);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.038, 18), lightMat);
      lamp.rotation.z = Math.PI / 2 - 0.24;
      lamp.position.set(hlX, hlY + 0.02, 0);
      pitchPivot.add(lamp);
    } else {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.075, 0.22), lightMat);
      lamp.rotation.z = 0.24;
      lamp.position.set(hlX, hlY + 0.01, 0);
      pitchPivot.add(lamp);
    }
  }

  // ---------------- EXHAUST ----------------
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
    const builtExh = buildExhaust(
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
    // Hide procedural body meshes while keeping wheelie/steering pivots & mounted plate/exhaust active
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
    const builtPlate = buildLicensePlate(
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

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => {
            if (m.map && m.map !== textures.carbonMap && m.map !== textures.concreteMap) {
              m.map.dispose();
            }
            m.dispose();
          });
        } else {
          if (obj.material.map && obj.material.map !== textures.carbonMap && obj.material.map !== textures.concreteMap) {
            obj.material.map.dispose();
          }
          obj.material.dispose();
        }
      }
    });
  };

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
    dispose,
  };
}
