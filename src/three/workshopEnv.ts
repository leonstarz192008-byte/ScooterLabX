import * as THREE from 'three';
import { ProceduralTextureSet } from './proceduralTextures';

function makeWorkshopWallSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Dark brushed aluminum / pegboard backdrop
  ctx.fillStyle = '#0e1118';
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle pegboard dots
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 24; y < 500; y += 22) {
    for (let x = 24; x < 1000; x += 22) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  // Neon purple & orange border glow
  const grad = ctx.createLinearGradient(0, 0, 1024, 512);
  grad.addColorStop(0, '#9333ea');
  grad.addColorStop(0.5, '#f97316');
  grad.addColorStop(1, '#7c3aed');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 484);

  // Brand headline
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 92px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SCOOTERLAB', 430, 175);

  ctx.fillStyle = '#a855f7';
  ctx.font = 'italic bold 118px sans-serif';
  ctx.fillText('X', 795, 185);

  // Tagline bar
  ctx.fillStyle = '#f97316';
  ctx.fillRect(140, 222, 744, 4);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('BUILD  •  TUNE  •  RIDE', 512, 290);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 24px monospace';
  ctx.fillText('2-STROKE TUNING LAB  //  70CC - 100CC RACING', 512, 365);

  // Accent corner stripes
  ctx.fillStyle = '#9333ea';
  ctx.fillRect(60, 425, 220, 10);
  ctx.fillStyle = '#f97316';
  ctx.fillRect(744, 425, 220, 10);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeDynoScreenTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 1024, 512);

  // Grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 2;
  for (let x = 60; x <= 680; x += 62) {
    ctx.beginPath();
    ctx.moveTo(x, 60);
    ctx.lineTo(x, 430);
    ctx.stroke();
  }
  for (let y = 60; y <= 430; y += 62) {
    ctx.beginPath();
    ctx.moveTo(60, y);
    ctx.lineTo(680, y);
    ctx.stroke();
  }

  // Dyno PS & Nm curves
  ctx.strokeStyle = '#a855f7';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(60, 405);
  ctx.bezierCurveTo(220, 390, 410, 220, 565, 110);
  ctx.bezierCurveTo(615, 82, 645, 128, 680, 195);
  ctx.stroke();

  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(60, 360);
  ctx.bezierCurveTo(240, 315, 420, 225, 555, 185);
  ctx.bezierCurveTo(620, 175, 650, 210, 680, 255);
  ctx.stroke();

  // Telemetry readout column
  ctx.fillStyle = '#111827';
  ctx.fillRect(715, 55, 260, 385);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.strokeRect(715, 55, 260, 385);

  const drawMetric = (label: string, val: string, color: string, y: number) => {
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, 740, y);
    ctx.fillStyle = color;
    ctx.font = 'bold 54px monospace';
    ctx.fillText(val, 740, y + 54);
  };
  drawMetric('PEAK PS', '30.5', '#c084fc', 110);
  drawMetric('TOP KM/H', '130', '#fb923c', 235);
  drawMetric('TORQUE NM', '11.2', '#38bdf8', 360);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeHazardStripeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#f59e0b';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 24, 64);
    ctx.lineTo(x + 56, 0);
    ctx.lineTo(x + 32, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export interface TuningWorkshopEnv {
  group: THREE.Group;
  turntableGroup: THREE.Group;
  dispose: () => void;
}

export function createTuningWorkshopEnvironment(
  textures: ProceduralTextureSet,
  maxAnisotropy: number
): TuningWorkshopEnv {
  const group = new THREE.Group();
  const turntableGroup = new THREE.Group();
  group.add(turntableGroup);

  const extraTextures: THREE.Texture[] = [];

  // 1. Sealed Epoxy Concrete Floor + Safety Bay Marking
  const floorMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: textures.concreteMap,
    bumpMap: textures.concreteBump,
    bumpScale: 0.012,
    roughness: 0.44,
    metalness: 0.14,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const hazardTex = makeHazardStripeTexture(maxAnisotropy);
  extraTextures.push(hazardTex);
  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.52,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Safety bay outline around hero work zone
  const bayStrips: Array<[number, number, number, number, number]> = [
    [0.58, 0.004, -2.55, 5.2, 0.14],
    [0.58, 0.004, 2.55, 5.2, 0.14],
    [-2.02, 0.004, 0, 0.14, 5.24],
    [3.18, 0.004, 0, 0.14, 5.24],
  ];
  for (const [x, y, z, w, d] of bayStrips) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, d), hazardMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(x, y, z);
    strip.receiveShadow = true;
    group.add(strip);
  }

  // Hero Turntable Platform (hidden automatically on Dyno mode)
  const turntableBase = new THREE.Mesh(
    new THREE.CylinderGeometry(1.96, 2.06, 0.036, 48),
    new THREE.MeshStandardMaterial({ color: '#1b202b', roughness: 0.38, metalness: 0.45 })
  );
  turntableBase.position.set(0.58, -0.015, 0);
  turntableBase.receiveShadow = true;
  turntableGroup.add(turntableBase);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.98, 0.014, 8, 64),
    new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#f97316', emissiveIntensity: 0.85 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0.58, 0.006, 0);
  turntableGroup.add(ring);

  // 2. Workshop Walls, Steel Columns & Overhead Trusses
  const wallDarkMat = new THREE.MeshStandardMaterial({
    color: '#171b24',
    roughness: 0.84,
    metalness: 0.12,
  });
  const wallLowerMat = new THREE.MeshStandardMaterial({
    color: '#202633',
    roughness: 0.72,
    metalness: 0.22,
  });
  const steelBeamMat = new THREE.MeshStandardMaterial({
    color: '#2c3442',
    roughness: 0.42,
    metalness: 0.74,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#161a22',
    roughness: 0.48,
    metalness: 0.68,
  });
  const cabinetRedMat = new THREE.MeshPhysicalMaterial({
    color: '#b91c1c',
    roughness: 0.28,
    metalness: 0.45,
    clearcoat: 0.6,
  });
  const purpleAccentMat = new THREE.MeshStandardMaterial({
    color: '#9333ea',
    emissive: '#7e22ce',
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  const orangeAccentMat = new THREE.MeshStandardMaterial({
    color: '#f97316',
    emissive: '#ea580c',
    emissiveIntensity: 1.25,
    roughness: 0.28,
  });
  const ledTubeMat = new THREE.MeshStandardMaterial({
    color: '#ede9fe',
    emissive: '#a855f7',
    emissiveIntensity: 2.1,
    roughness: 0.2,
  });
  const warmLedTubeMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    emissive: '#e2e8f0',
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });

  // Back wall (z = -5.6), left wall (x = -6.2), right wall (x = 7.4)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(14.2, 5.4, 0.24), wallDarkMat);
  backWall.position.set(0.6, 2.7, -5.6);
  backWall.receiveShadow = true;
  group.add(backWall);

  const backWainscot = new THREE.Mesh(new THREE.BoxGeometry(14.0, 1.35, 0.28), wallLowerMat);
  backWainscot.position.set(0.6, 0.675, -5.56);
  group.add(backWainscot);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 5.4, 14.0), wallDarkMat);
  leftWall.position.set(-6.2, 2.7, 1.2);
  leftWall.receiveShadow = true;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 5.4, 14.0), wallDarkMat);
  rightWall.position.set(7.4, 2.7, 1.2);
  rightWall.receiveShadow = true;
  group.add(rightWall);

  // Overhead steel ceiling beams & hanging neon LED tubes
  const colPositions: Array<[number, number]> = [
    [-5.95, -5.35],
    [-1.6, -5.35],
    [2.8, -5.35],
    [7.15, -5.35],
    [-5.95, -1.2],
    [7.15, -1.2],
    [-5.95, 3.0],
    [7.15, 3.0],
  ];
  const colGeo = new THREE.BoxGeometry(0.22, 5.2, 0.22);
  for (const [cx, cz] of colPositions) {
    const col = new THREE.Mesh(colGeo, steelBeamMat);
    col.position.set(cx, 2.6, cz);
    group.add(col);
  }

  for (const tz of [-4.2, -1.2, 1.8]) {
    const truss = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.18, 0.2), steelBeamMat);
    truss.position.set(0.6, 4.7, tz);
    group.add(truss);

    // Suspended purple workshop light bar
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 0.12), darkMetalMat);
    fixture.position.set(0.58, 4.05, tz);
    group.add(fixture);
    const tube = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.035, 0.06), tz === -1.2 ? warmLedTubeMat : ledTubeMat);
    tube.position.set(0.58, 4.01, tz);
    group.add(tube);
  }

  // Subtle ambient purple & warm workshop wall-wash point lights
  const purpleWash = new THREE.PointLight('#a855f7', 2.4, 14, 1.6);
  purpleWash.position.set(-2.4, 3.4, -3.4);
  group.add(purpleWash);

  const orangeWash = new THREE.PointLight('#fb923c', 1.8, 12, 1.6);
  orangeWash.position.set(3.4, 2.8, -3.4);
  group.add(orangeWash);

  // 3. Back Wall Hero Sign & Dyno Telemetry Monitor
  const signTex = makeWorkshopWallSignTexture(maxAnisotropy);
  const screenTex = makeDynoScreenTexture(maxAnisotropy);
  extraTextures.push(signTex, screenTex);

  const signGroup = new THREE.Group();
  signGroup.position.set(-4.35, 1.38, -5.36);
  signGroup.scale.setScalar(0.76);
  const signFrame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.62, 0.08), darkMetalMat);
  const signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(3.08, 1.5),
    new THREE.MeshBasicMaterial({ map: signTex })
  );
  signFace.position.z = 0.045;
  signGroup.add(signFrame, signFace);
  group.add(signGroup);

  const monitorGroup = new THREE.Group();
  monitorGroup.position.set(1.65, 1.24, -5.36);
  monitorGroup.scale.setScalar(0.8);
  const monFrame = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.56, 0.1), darkMetalMat);
  const monScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(2.86, 1.42),
    new THREE.MeshBasicMaterial({ map: screenTex })
  );
  monScreen.position.z = 0.055;
  monitorGroup.add(monFrame, monScreen);
  group.add(monitorGroup);

  // 4. Pro Tuning Workbench & Pegboard (Back-Center-Left: x = -1.45, z = -4.75)
  const benchGroup = new THREE.Group();
  benchGroup.position.set(-1.45, 0, -4.75);

  const benchLegs: Array<[number, number]> = [
    [-1.45, -0.35],
    [1.45, -0.35],
    [-1.45, 0.35],
    [1.45, 0.35],
  ];
  const legGeo = new THREE.BoxGeometry(0.08, 0.9, 0.08);
  for (const [lx, lz] of benchLegs) {
    const leg = new THREE.Mesh(legGeo, steelBeamMat);
    leg.position.set(lx, 0.45, lz);
    benchGroup.add(leg);
  }
  const woodMat = new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.72, metalness: 0.04 });
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.07, 0.85), woodMat);
  benchTop.position.set(0, 0.93, 0);
  benchTop.castShadow = true;
  benchTop.receiveShadow = true;
  benchGroup.add(benchTop);

  // Red rolling tool cabinet tucked under right side of workbench
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.82, 0.72), cabinetRedMat);
  cabBody.position.set(0.75, 0.44, 0.02);
  cabBody.castShadow = true;
  benchGroup.add(cabBody);

  const handleMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.25, metalness: 0.9 });
  for (let d = 0; d < 4; d++) {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.035, 0.04), handleMat);
    handle.position.set(0.75, 0.2 + d * 0.17, 0.39);
    benchGroup.add(handle);
  }

  // Bench props: spray cans, vise, tuning cylinder head
  const canGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.18, 12);
  const canColors = ['#2563eb', '#dc2626', '#eab308'];
  canColors.forEach((col, i) => {
    const can = new THREE.Mesh(
      canGeo,
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.32, metalness: 0.5 })
    );
    can.position.set(-1.15 + i * 0.11, 1.055, -0.18);
    benchGroup.add(can);
  });

  // Spare anodized tuning cylinder head on bench
  const spareCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.14, 16),
    new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85, roughness: 0.28 })
  );
  spareCyl.position.set(0.1, 1.035, 0.06);
  const spareHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.11, 0.05, 16),
    orangeAccentMat
  );
  spareHead.position.set(0.1, 1.13, 0.06);
  benchGroup.add(spareCyl, spareHead);

  // Pegboard wrenches row on wall above bench
  for (let w = 0; w < 8; w++) {
    const h = 0.22 + (w % 4) * 0.05;
    const wrench = new THREE.Mesh(new THREE.BoxGeometry(0.035, h, 0.015), handleMat);
    wrench.position.set(-0.95 + w * 0.14, 1.48 - h * 0.35, -0.55);
    benchGroup.add(wrench);
  }
  group.add(benchGroup);

  // 5. Rolling Mechanic Pit Cart & Exhaust Stand (Back-Right: x = 3.5, z = -4.1)
  const cartGroup = new THREE.Group();
  cartGroup.position.set(3.5, 0, -4.1);
  cartGroup.rotation.y = -0.4;

  const cartFrame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.92, 0.62), cabinetRedMat);
  cartFrame.position.y = 0.52;
  cartFrame.castShadow = true;
  cartGroup.add(cartFrame);
  for (let d = 0; d < 5; d++) {
    const dh = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.032, 0.04), handleMat);
    dh.position.set(0, 0.22 + d * 0.15, 0.32);
    cartGroup.add(dh);
  }
  const wheelGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [
    [-0.45, -0.24],
    [0.45, -0.24],
    [-0.45, 0.24],
    [0.45, 0.24],
  ]) {
    const w = new THREE.Mesh(wheelGeo, darkMetalMat);
    w.position.set(wx, 0.06, wz);
    cartGroup.add(w);
  }
  group.add(cartGroup);

  // 6. Left-Side Tire Rack & 2-Stroke Racing Oil Drums (x = -4.9, z = -1.8 .. +1.2)
  const rackGroup = new THREE.Group();
  rackGroup.position.set(-5.15, 0, -1.6);

  const uprightGeo = new THREE.BoxGeometry(0.07, 2.2, 0.07);
  for (const [ux, uz] of [
    [-0.25, -1.05],
    [0.25, -1.05],
    [-0.25, 1.05],
    [0.25, 1.05],
  ]) {
    const up = new THREE.Mesh(uprightGeo, steelBeamMat);
    up.position.set(ux, 1.1, uz);
    rackGroup.add(up);
  }
  for (const ry of [0.45, 1.35]) {
    for (const bx of [-0.22, 0.22]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 2.15), orangeAccentMat);
      bar.position.set(bx, ry, 0);
      rackGroup.add(bar);
    }
  }
  const tireMat = new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.88, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#9333ea', roughness: 0.3, metalness: 0.72 });
  const tireGeo = new THREE.TorusGeometry(0.24, 0.085, 12, 22);
  tireGeo.rotateY(Math.PI / 2);
  const rimDiscGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.09, 16);
  rimDiscGeo.rotateZ(Math.PI / 2);

  for (let row = 0; row < 2; row++) {
    for (let t = 0; t < 4; t++) {
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.position.set(0, 0.72 + row * 0.9, -0.72 + t * 0.48);
      const rim = new THREE.Mesh(rimDiscGeo, rimMat);
      tire.add(rim);
      rackGroup.add(tire);
    }
  }
  group.add(rackGroup);

  // Two 2-Stroke Racing Oil Barrels + Air Compressor on Left Wall (x = -5.0, z = +1.4)
  const drumGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.88, 20);
  const drumConfigs: Array<[number, number, string]> = [
    [-5.15, 0.65, '#1e3a8a'],
    [-5.05, 1.35, '#7e22ce'],
  ];
  for (const [dx, dz, col] of drumConfigs) {
    const drum = new THREE.Mesh(
      drumGeo,
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.38, metalness: 0.45 })
    );
    drum.position.set(dx, 0.44, dz);
    drum.castShadow = true;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.286, 0.286, 0.1, 20),
      orangeAccentMat
    );
    drum.add(band);
    group.add(drum);
  }

  // Right-Side Exhaust Display & Compressor Rig (x = +5.8, z = -0.6)
  const displayGroup = new THREE.Group();
  displayGroup.position.set(5.9, 0, -0.6);
  const dispPanel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 2.6), darkMetalMat);
  dispPanel.position.y = 1.1;
  displayGroup.add(dispPanel);

  // Mounted hydro-formed display expansion chambers with purple/carbon silencers
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.15, 0.75, -0.85),
    new THREE.Vector3(-0.22, 0.92, -0.25),
    new THREE.Vector3(-0.24, 1.12, 0.35),
    new THREE.Vector3(-0.18, 1.35, 0.85),
  ]);
  for (const rowY of [0, 0.55]) {
    const pipe = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 18, 0.055, 10, false),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85, roughness: 0.22 })
    );
    pipe.position.y = rowY;
    const sil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.34, 14),
      rowY === 0 ? purpleAccentMat : orangeAccentMat
    );
    sil.rotation.x = Math.PI / 2;
    sil.position.set(-0.18, 1.36 + rowY, 0.98);
    displayGroup.add(pipe, sil);
  }
  group.add(displayGroup);

  const dispose = () => {
    for (const tex of extraTextures) {
      tex.dispose();
    }
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  };

  return { group, turntableGroup, dispose };
}
