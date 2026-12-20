import * as THREE from 'three';
import {
  OPEN_WORLD_AVENUES,
  OPEN_WORLD_DRAG_PORTAL,
  OPEN_WORLD_LIMIT,
  OPEN_WORLD_OBSTACLES,
  OPEN_WORLD_PLAZA_RADIUS,
  OPEN_WORLD_ROAD_HALF_WIDTH,
} from '../physics/openWorld';
import { ProceduralTextureSet } from './proceduralTextures';

function makeBannerTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  width = 512,
  height = 160
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#09070f';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, width - 20, height - 20);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, width / 2, height * 0.42);

    ctx.fillStyle = accentHex;
    ctx.font = '700 22px sans-serif';
    ctx.fillText(subtitle, width / 2, height * 0.75);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Cohesive 360m x 360m 3D Online Open World environment matching src/physics/openWorld.ts:
 * - Central Treffpunkt-Plaza with glowing Neon-Lila ring, parking bays, and SCOOTERLAB X arch
 * - Connected road grid & ring avenues with intersections and dashed markings
 * - Tuning-Viertel (west), Drag-Allee + DRAG RACE portal arch (east), Stadtpark & Ring (north/south)
 * - Instanced streetlamps, pine trees, and curb accents for crisp mobile & desktop performance
 */
export function createOpenWorldEnvironment(textures: ProceduralTextureSet): {
  group: THREE.Group;
  update: (timeSec: number) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const createdTextures: THREE.Texture[] = [];

  // Continuous deep asphalt/urban terrain extending beyond fog horizon
  const groundGeo = new THREE.PlaneGeometry(460, 460);
  const groundMat = new THREE.MeshStandardMaterial({
    color: '#11151d',
    roughness: 0.94,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.025;
  ground.receiveShadow = true;
  group.add(ground);

  // Subtle park lawn strips in the outer North/South zones
  const lawnMat = new THREE.MeshStandardMaterial({
    color: '#12241d',
    roughness: 0.96,
    metalness: 0.02,
  });
  for (const side of [-1, 1]) {
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(210, 44), lawnMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(0, -0.015, side * 144);
    lawn.receiveShadow = true;
    group.add(lawn);
  }

  // Main connected road network along OPEN_WORLD_AVENUES ([-112, 0, 112])
  const roadMat = new THREE.MeshStandardMaterial({
    color: '#202632',
    roughness: 0.84,
    metalness: 0.08,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: '#2b3140',
    roughness: 0.8,
    metalness: 0.08,
  });
  const purpleDashMat = new THREE.MeshStandardMaterial({
    color: '#a855f7',
    emissive: '#9333ea',
    emissiveIntensity: 0.35,
    roughness: 0.45,
  });
  const whiteLineMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.6,
  });

  const roadLen = 112 * 2 + OPEN_WORLD_ROAD_HALF_WIDTH * 2 + 28;
  const roadWidth = OPEN_WORLD_ROAD_HALF_WIDTH * 2;

  for (const av of OPEN_WORLD_AVENUES) {
    // East-West avenue
    const roadX = new THREE.Mesh(new THREE.PlaneGeometry(roadLen, roadWidth), roadMat);
    roadX.rotation.x = -Math.PI / 2;
    roadX.position.set(0, 0.002, av);
    roadX.receiveShadow = true;
    group.add(roadX);

    // North-South avenue
    const roadZ = new THREE.Mesh(new THREE.PlaneGeometry(roadWidth, roadLen), roadMat);
    roadZ.rotation.x = -Math.PI / 2;
    roadZ.position.set(av, 0.004, 0);
    roadZ.receiveShadow = true;
    group.add(roadZ);
  }

  // Crisp Neon-Lila dashed centerlines across all avenues using InstancedMesh
  const dashGeo = new THREE.PlaneGeometry(3.1, 0.24);
  const dashesPerRoad = 28;
  const totalDashes = OPEN_WORLD_AVENUES.length * 2 * dashesPerRoad;
  const dashInst = new THREE.InstancedMesh(dashGeo, purpleDashMat, totalDashes);
  const dummy = new THREE.Object3D();
  let dashIdx = 0;
  for (const av of OPEN_WORLD_AVENUES) {
    for (let i = 0; i < dashesPerRoad; i++) {
      const pos = -124 + (i / (dashesPerRoad - 1)) * 248;
      // East-West dash (skip middle of Treffpunkt-Plaza)
      const skipCenter = av === 0 && Math.abs(pos) < OPEN_WORLD_PLAZA_RADIUS + 2;
      if (skipCenter) {
        dummy.position.set(0, -10, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
      } else {
        dummy.position.set(pos, 0.009, av);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(1, 1, 1);
      }
      dummy.updateMatrix();
      dashInst.setMatrixAt(dashIdx++, dummy.matrix);

      if (skipCenter) {
        dummy.position.set(0, -10, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
      } else {
        dummy.position.set(av, 0.01, pos);
        dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
        dummy.scale.set(1, 1, 1);
      }
      dummy.updateMatrix();
      dashInst.setMatrixAt(dashIdx++, dummy.matrix);
    }
  }
  dashInst.instanceMatrix.needsUpdate = true;
  group.add(dashInst);

  // Subtle white shoulder lines along the Drag-Allee (x = 26..108, z = ±6.8)
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(82, 0.2), whiteLineMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(66, 0.011, side * 6.8);
    group.add(line);
  }

  // === CENTRAL TREFFPUNKT-PLAZA (x = 0, z = 0) ===
  const plazaDisc = new THREE.Mesh(
    new THREE.CircleGeometry(OPEN_WORLD_PLAZA_RADIUS, 48),
    new THREE.MeshStandardMaterial({ color: '#1b1e29', roughness: 0.72, metalness: 0.16 })
  );
  plazaDisc.rotation.x = -Math.PI / 2;
  plazaDisc.position.y = 0.006;
  plazaDisc.receiveShadow = true;
  group.add(plazaDisc);

  const plazaRingMat = new THREE.MeshStandardMaterial({
    color: '#c084fc',
    emissive: '#9333ea',
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(OPEN_WORLD_PLAZA_RADIUS - 0.55, OPEN_WORLD_PLAZA_RADIUS, 64),
    plazaRingMat
  );
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.014;
  group.add(outerRing);

  const innerRing = new THREE.Mesh(new THREE.RingGeometry(11.8, 12.25, 48), plazaRingMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.014;
  group.add(innerRing);

  // 8 radial parking bay stripes matching getOpenWorldSpawnPose(slotIndex)
  const bayGeo = new THREE.PlaneGeometry(3.2, 0.16);
  for (let s = 0; s < 8; s++) {
    const angle = (s / 8) * Math.PI * 2;
    const bay = new THREE.Mesh(bayGeo, whiteLineMat);
    bay.rotation.x = -Math.PI / 2;
    bay.rotation.z = -angle;
    bay.position.set(Math.cos(angle) * 14.5, 0.015, Math.sin(angle) * 14.5);
    group.add(bay);
  }

  // Central SCOOTERLAB X landmark tower/monument arch (non-blocking overhead clearance!)
  const trussMat = new THREE.MeshStandardMaterial({
    color: '#1f2330',
    metalness: 0.72,
    roughness: 0.35,
  });
  const plazaBannerTex = makeBannerTexture('SCOOTERLAB X', 'ONLINE TREFFPUNKT', '#a855f7');
  createdTextures.push(plazaBannerTex);
  const plazaBannerMat = new THREE.MeshBasicMaterial({ map: plazaBannerTex, side: THREE.DoubleSide });

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9.2, 0.9), trussMat);
    pillar.position.set(0, 4.6, side * 19.5);
    pillar.castShadow = true;
    group.add(pillar);
  }
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 40.2), trussMat);
  topBeam.position.set(0, 9.2, 0);
  group.add(topBeam);

  const plazaBanner = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.6), plazaBannerMat);
  plazaBanner.rotation.y = Math.PI / 2;
  plazaBanner.position.set(0.65, 9.2, 0);
  group.add(plazaBanner);
  const plazaBannerBack = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.6), plazaBannerMat);
  plazaBannerBack.rotation.y = -Math.PI / 2;
  plazaBannerBack.position.set(-0.65, 9.2, 0);
  group.add(plazaBannerBack);

  const plazaGlowLight = new THREE.PointLight('#a855f7', 5.0, 48, 1.4);
  plazaGlowLight.position.set(0, 8.2, 0);
  group.add(plazaGlowLight);

  // === EAST: DRAG RACE PORTAL ARCH AT OPEN_WORLD_DRAG_PORTAL (112, 0) ===
  const portalGroup = new THREE.Group();
  portalGroup.position.set(OPEN_WORLD_DRAG_PORTAL.x, 0, OPEN_WORLD_DRAG_PORTAL.z);

  const portalPadMat = new THREE.MeshStandardMaterial({
    color: '#c084fc',
    emissive: '#a855f7',
    emissiveIntensity: 1.8,
    roughness: 0.2,
    transparent: true,
    opacity: 0.72,
  });
  const portalRing = new THREE.Mesh(
    new THREE.RingGeometry(OPEN_WORLD_DRAG_PORTAL.triggerRadius - 1.1, OPEN_WORLD_DRAG_PORTAL.triggerRadius, 48),
    portalPadMat
  );
  portalRing.rotation.x = -Math.PI / 2;
  portalRing.position.y = 0.025;
  portalGroup.add(portalRing);

  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.4, 0.9), trussMat);
    p.position.set(0, 4.2, side * 9.2);
    portalGroup.add(p);

    const neon = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 7.8, 0.24),
      plazaRingMat
    );
    neon.position.set(0, 4.1, side * 8.68);
    portalGroup.add(neon);
  }
  const dragBeam = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.85, 19.6), trussMat);
  dragBeam.position.set(0, 8.4, 0);
  portalGroup.add(dragBeam);

  const dragBannerTex = makeBannerTexture('DRAG RACE', 'ONLINE 1 VS 1 START', '#22d3ee');
  createdTextures.push(dragBannerTex);
  const dragBannerMat = new THREE.MeshBasicMaterial({ map: dragBannerTex, side: THREE.DoubleSide });
  const dragSignF = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 3.1), dragBannerMat);
  dragSignF.rotation.y = -Math.PI / 2;
  dragSignF.position.set(-0.6, 8.4, 0);
  portalGroup.add(dragSignF);
  const dragSignB = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 3.1), dragBannerMat);
  dragSignB.rotation.y = Math.PI / 2;
  dragSignB.position.set(0.6, 8.4, 0);
  portalGroup.add(dragSignB);

  const dragPortalLight = new THREE.PointLight('#22d3ee', 6.5, 34, 1.5);
  dragPortalLight.position.set(0, 6.5, 0);
  portalGroup.add(dragPortalLight);

  group.add(portalGroup);

  // === DISTRICTS: RENDER ALL SOLID BUILDINGS FROM OPEN_WORLD_OBSTACLES ===
  const accentMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const bodyMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const getAccentMat = (hex: string) => {
    let m = accentMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.72,
        roughness: 0.3,
      });
      accentMatCache.set(hex, m);
    }
    return m;
  };
  const getBodyMat = (hex: string) => {
    let m = bodyMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.68,
        metalness: 0.22,
      });
      bodyMatCache.set(hex, m);
    }
    return m;
  };
  const doorMat = new THREE.MeshStandardMaterial({ color: '#0f131b', roughness: 0.55, metalness: 0.45 });

  for (const ob of OPEN_WORLD_OBSTACLES) {
    const obGroup = new THREE.Group();
    obGroup.position.set(ob.cx, 0, ob.cz);
    const w = ob.halfW * 2;
    const d = ob.halfD * 2;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.2, d + 0.6), sidewalkMat);
    plinth.position.y = 0.1;
    plinth.receiveShadow = true;
    obGroup.add(plinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, ob.height, d), getBodyMat(ob.bodyColor));
    body.position.y = ob.height / 2 + 0.15;
    body.castShadow = true;
    body.receiveShadow = true;
    obGroup.add(body);

    const accentMat = getAccentMat(ob.accentColor);
    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.26, 0.36, d + 0.26), accentMat);
    roofTrim.position.y = ob.height + 0.05;
    obGroup.add(roofTrim);

    if (ob.kind === 'workshop') {
      // Roller garage bays facing the main boulevard
      const bayCount = 3;
      const facingZ = ob.cz < 0 ? d / 2 + 0.06 : -d / 2 - 0.06;
      for (let b = 0; b < bayCount; b++) {
        const bx = (b - 1) * (w * 0.29);
        const bay = new THREE.Mesh(new THREE.BoxGeometry(w * 0.2, 4.4, 0.14), doorMat);
        bay.position.set(bx, 2.35, facingZ);
        obGroup.add(bay);
        const bayTop = new THREE.Mesh(new THREE.BoxGeometry(w * 0.21, 0.18, 0.18), accentMat);
        bayTop.position.set(bx, 4.6, facingZ);
        obGroup.add(bayTop);
      }
    } else if (ob.kind === 'tower') {
      // Glowing upper window stripe
      const winBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.75, d + 0.16), accentMat);
      winBand.position.y = ob.height * 0.65;
      obGroup.add(winBand);
    }

    group.add(obGroup);
  }

  // === STREETLAMPS (INSTANCED) ===
  const lampPositions: Array<[number, number]> = [];
  for (const x of [-112, -56, 56, 112]) {
    lampPositions.push([x, -10.5], [x, 10.5]);
  }
  for (const z of [-112, -56, 56, 112]) {
    lampPositions.push([-10.5, z], [10.5, z]);
  }
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.2, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.7, roughness: 0.4 });
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const bulbGeo = new THREE.SphereGeometry(0.28, 8, 8);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#e9d5ff' });
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);

  lampPositions.forEach(([lx, lz], idx) => {
    dummy.position.set(lx, 3.1, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lx, 6.3, lz);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(idx, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  group.add(poleInst, bulbInst);

  // === OUTER PERIMETER TREES & GUARDRAIL RIM ===
  const treeCount = 72;
  const treeGeo = new THREE.ConeGeometry(2.3, 8.2, 7);
  const treeMat = new THREE.MeshStandardMaterial({ color: '#152e23', roughness: 0.92 });
  const treeInst = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
  for (let i = 0; i < treeCount; i++) {
    const side = i % 4;
    const t = ((Math.floor(i / 4) + 0.5) / (treeCount / 4)) * 2 - 1;
    const span = OPEN_WORLD_LIMIT + 9;
    const tx = side === 0 ? span : side === 1 ? -span : t * span;
    const tz = side === 2 ? span : side === 3 ? -span : t * span;
    const s = 0.85 + (i % 5) * 0.16;
    dummy.position.set(tx, 4.0 * s, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    treeInst.setMatrixAt(i, dummy.matrix);
  }
  treeInst.instanceMatrix.needsUpdate = true;
  group.add(treeInst);

  // Subtle glowing outer boundary curb so world edges read clearly
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#3b0764',
    emissive: '#7e22ce',
    emissiveIntensity: 0.4,
    roughness: 0.6,
  });
  const rimLen = OPEN_WORLD_LIMIT * 2;
  for (const s of [-1, 1]) {
    const rNS = new THREE.Mesh(new THREE.BoxGeometry(rimLen, 0.7, 0.6), rimMat);
    rNS.position.set(0, 0.35, s * OPEN_WORLD_LIMIT);
    const rEW = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, rimLen), rimMat);
    rEW.position.set(s * OPEN_WORLD_LIMIT, 0.35, 0);
    group.add(rNS, rEW);
  }

  void textures;

  const update = (timeSec: number) => {
    const pulse = 0.55 + Math.sin(timeSec * 3.2) * 0.22;
    portalPadMat.opacity = pulse;
    portalPadMat.emissiveIntensity = 1.4 + Math.sin(timeSec * 3.2) * 0.55;
    dragPortalLight.intensity = 5.2 + Math.sin(timeSec * 2.5) * 1.4;
  };

  const dispose = () => {
    createdTextures.forEach((t) => t.dispose());
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  };

  return { group, update, dispose };
}
