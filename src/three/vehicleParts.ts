import * as THREE from 'three';
import { PlateConfig } from '../types/scooter';
import { ProceduralTextureSet } from './proceduralTextures';

export interface LoftStation {
  /** Longitudinal position along bike (X) or local axis */
  x: number;
  /** Vertical center of this cross-section */
  yCenter: number;
  /** Half-height vertically */
  halfH: number;
  /** Half-width laterally (Z) at mid-height */
  halfW: number;
  /** Optional upper-width ratio (0.4 = tapered ridge, 1.05 = broad shoulder) */
  topWidthRatio?: number;
  /** Optional bottom-width ratio (0.35 = sharp V-keel, 1.0 = flat belly) */
  bottomWidthRatio?: number;
  /** Lateral shoulder crease sharpness (0 = smooth ellipse, 1 = crisp chine) */
  crease?: number;
  /** Vertical offset of widest shoulder (-0.5..0.5 of halfH) */
  shoulderBias?: number;
}

/**
 * Generates a doubly-curved, watertight 3D lofted body shell from longitudinal stations.
 * Much more realistic than flat-sided ExtrudeGeometry slabs: produces tapered V-noses,
 * swept side shoulders, aerodynamic rear tails, and sculpted fuel tanks.
 */
export function createLoftedShell(
  stations: LoftStation[],
  radialSegs = 20,
  capEnds = true
): THREE.BufferGeometry {
  const nStations = stations.length;
  const ringVerts = radialSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < nStations; s++) {
    const st = stations[s];
    const topRatio = st.topWidthRatio ?? 0.82;
    const botRatio = st.bottomWidthRatio ?? 0.72;
    const crease = st.crease ?? 0.28;
    const bias = st.shoulderBias ?? 0.15;
    const u = s / Math.max(1, nStations - 1);

    for (let r = 0; r <= radialSegs; r++) {
      const v = r / radialSegs;
      // Angle around cross-section: 0 = top center, PI/2 = right side, PI = bottom, 3PI/2 = left
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Asymmetric top vs bottom width taper + subtle chine crease
      const verticalMix = cosT >= 0 ? THREE.MathUtils.lerp(1, topRatio, cosT) : THREE.MathUtils.lerp(1, botRatio, -cosT);
      const chineBoost = 1 + crease * 0.16 * Math.pow(Math.abs(sinT), 1.4) * (1 - Math.abs(cosT));
      const z = sinT * st.halfW * verticalMix * chineBoost;

      // Vertical profile with shoulder fullness
      const yNorm = cosT + bias * (1 - Math.abs(cosT)) * 0.5;
      const y = st.yCenter + yNorm * st.halfH;

      positions.push(st.x, y, z);
      uvs.push(u, v);
    }
  }

  for (let s = 0; s < nStations - 1; s++) {
    const rowA = s * ringVerts;
    const rowB = (s + 1) * ringVerts;
    for (let r = 0; r < radialSegs; r++) {
      const a = rowA + r;
      const b = rowB + r;
      const c = rowB + r + 1;
      const d = rowA + r + 1;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  if (capEnds && nStations >= 2) {
    // Start cap (s = 0)
    const startSt = stations[0];
    const startCenterIdx = positions.length / 3;
    positions.push(startSt.x, startSt.yCenter, 0);
    uvs.push(0, 0.5);
    for (let r = 0; r < radialSegs; r++) {
      indices.push(startCenterIdx, r + 1, r);
    }

    // End cap (s = nStations - 1)
    const endSt = stations[nStations - 1];
    const endRow = (nStations - 1) * ringVerts;
    const endCenterIdx = positions.length / 3;
    positions.push(endSt.x, endSt.yCenter, 0);
    uvs.push(1, 0.5);
    for (let r = 0; r < radialSegs; r++) {
      indices.push(endCenterIdx, endRow + r, endRow + r + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an arched curved strip/shield (for fenders, tire huggers, split tail flanks, seat shells).
 */
export function createArchedPanel(
  pts: Array<{ x: number; y: number; halfW: number; thickness: number; camber?: number }>,
  widthSegs = 6
): THREE.BufferGeometry {
  const n = pts.length;
  const cols = widthSegs + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Build top & bottom skin layers for clean solid thickness
  for (let layer = 0; layer < 2; layer++) {
    const sign = layer === 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const u = i / Math.max(1, n - 1);
      for (let j = 0; j <= widthSegs; j++) {
        const wFrac = (j / widthSegs) * 2 - 1; // -1..1
        const z = wFrac * p.halfW;
        const archDrop = -(p.camber ?? 0.018) * (wFrac * wFrac);
        const edgePinch = 1 - 0.55 * Math.pow(Math.abs(wFrac), 2.4);
        const y = p.y + archDrop + sign * (p.thickness * 0.5 * edgePinch);
        positions.push(p.x, y, z);
        uvs.push(u, j / widthSegs);
      }
    }
  }

  const topBase = 0;
  const botBase = n * cols;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < widthSegs; j++) {
      const a = topBase + i * cols + j;
      const b = topBase + (i + 1) * cols + j;
      const c = topBase + (i + 1) * cols + j + 1;
      const d = topBase + i * cols + j + 1;
      indices.push(a, d, b);
      indices.push(b, d, c);

      const ba = botBase + i * cols + j;
      const bb = botBase + (i + 1) * cols + j;
      const bc = botBase + (i + 1) * cols + j + 1;
      const bd = botBase + i * cols + j + 1;
      indices.push(ba, bb, bd);
      indices.push(bb, bc, bd);
    }
  }

  // Side edges stitching top & bottom layers
  for (let i = 0; i < n - 1; i++) {
    const tL0 = topBase + i * cols;
    const tL1 = topBase + (i + 1) * cols;
    const bL0 = botBase + i * cols;
    const bL1 = botBase + (i + 1) * cols;
    indices.push(tL0, tL1, bL0);
    indices.push(tL1, bL1, bL0);

    const tR0 = topBase + i * cols + widthSegs;
    const tR1 = topBase + (i + 1) * cols + widthSegs;
    const bR0 = botBase + i * cols + widthSegs;
    const bR1 = botBase + (i + 1) * cols + widthSegs;
    indices.push(tR0, bR0, tR1);
    indices.push(tR1, bR0, bR1);
  }

  // Front & back end caps
  for (let j = 0; j < widthSegs; j++) {
    indices.push(topBase + j, botBase + j, topBase + j + 1);
    indices.push(topBase + j + 1, botBase + j, botBase + j + 1);

    const te = topBase + (n - 1) * cols + j;
    const be = botBase + (n - 1) * cols + j;
    indices.push(te, te + 1, be);
    indices.push(te + 1, be + 1, be);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a continuous curved tube with per-sample varying radius (watertight hydro-formed pipe).
 */
export function createVariableRadiusTube(
  curve: THREE.Curve<THREE.Vector3>,
  radiusAt: (t: number) => number,
  tubularSegments = 38,
  radialSegments = 14
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const ringVerts = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);
    const r = radiusAt(t);

    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);
      const vx = P.x + r * (cos * N.x + sin * B.x);
      const vy = P.y + r * (cos * N.y + sin * B.y);
      const vz = P.z + r * (cos * N.z + sin * B.z);
      positions.push(vx, vy, vz);
      uvs.push(t, j / radialSegments);
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringVerts + j;
      const b = (i + 1) * ringVerts + j;
      const c = (i + 1) * ringVerts + j + 1;
      const d = i * ringVerts + j + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an extruded notched petal Wave brake disc with cooling slots.
 */
function createWaveRotorGeometry(outerR: number, innerR: number, thickness = 0.005): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const petals = 10;
  const steps = petals * 6;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wave = 1 - 0.055 * (0.5 - 0.5 * Math.cos(a * petals));
    const r = outerR * wave;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  // Cooling vent slots along swept ring
  const slotCount = 10;
  const midR = (outerR * 0.88 + innerR * 1.12) * 0.5;
  for (let i = 0; i < slotCount; i++) {
    const a = (i / slotCount) * Math.PI * 2;
    const slot = new THREE.Path();
    slot.absarc(Math.cos(a) * midR, Math.sin(a) * midR, (outerR - innerR) * 0.14, 0, Math.PI * 2, true);
    shape.holes.push(slot);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 12,
  });
  geo.translate(0, 0, -thickness / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Realistic multi-part wheel: contoured sport/enduro tire (LatheGeometry + tread bump),
 * stepped machined rim lip, split-Y or wire spokes, axle hub/nut, valve stem,
 * petal Wave brake rotor with anodized floating carrier & bolts, and radial caliper.
 */
export function buildDetailedWheel(
  radius: number,
  width: number,
  rimColor: string,
  rimSecondary: string | undefined,
  rimStyle: string,
  tireStyle: string,
  tireColor: string,
  tireRoughness: number,
  isRear: boolean,
  isWireSpoke: boolean,
  textures: ProceduralTextureSet
): THREE.Group {
  const group = new THREE.Group();
  const rimRadius = radius * (isWireSpoke ? 0.72 : 0.67);
  const halfW = width * 0.5;

  // Contoured realistic motorcycle tire cross-section via LatheGeometry (Y is axle -> rotateX(PI/2) -> Z is axle)
  const beadR = rimRadius * 0.96;
  const shoulderR = rimRadius + (radius - rimRadius) * 0.62;
  const crownR = radius;
  const crownHalf = width * (tireStyle === 'slick' ? 0.32 : 0.25);

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(beadR, -halfW * 0.76),
    new THREE.Vector2(rimRadius + (radius - rimRadius) * 0.28, -halfW * 0.96),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(crownR * 0.975, -crownHalf),
    new THREE.Vector2(crownR, 0),
    new THREE.Vector2(crownR * 0.975, crownHalf),
    new THREE.Vector2(shoulderR, halfW),
    new THREE.Vector2(rimRadius + (radius - rimRadius) * 0.28, halfW * 0.96),
    new THREE.Vector2(beadR, halfW * 0.76),
  ];

  const tireGeo = new THREE.LatheGeometry(profile, 36);
  tireGeo.rotateX(Math.PI / 2);
  tireGeo.computeVertexNormals();

  const tireMat = new THREE.MeshStandardMaterial({
    color: tireColor,
    roughness: tireRoughness,
    metalness: 0.05,
    bumpMap: tireStyle === 'slick' ? null : textures.tireBump,
    bumpScale: tireStyle === 'knobby' ? 0.011 : 0.006,
  });
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  group.add(tireMesh);

  // Enduro knobby tread blocks (alternating center & side shoulder lugs)
  if (tireStyle === 'knobby') {
    const knobGeo = new THREE.BoxGeometry(0.022, 0.016, width * 0.36);
    const knobMat = new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.95 });
    const count = 26;
    const inst = new THREE.InstancedMesh(knobGeo, knobMat, count * 2);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const sideShift = (i % 2 === 0 ? 1 : -1) * width * 0.22;
      dummy.position.set(Math.cos(a) * (radius - 0.003), Math.sin(a) * (radius - 0.003), sideShift * 0.45);
      dummy.rotation.set(0, 0, a + Math.PI / 2);
      dummy.updateMatrix();
      inst.setMatrixAt(i * 2, dummy.matrix);

      dummy.position.set(Math.cos(a + 0.09) * (radius - 0.011), Math.sin(a + 0.09) * (radius - 0.011), -sideShift);
      dummy.rotation.set(0.2 * Math.sign(sideShift), 0, a + Math.PI / 2 + 0.09);
      dummy.updateMatrix();
      inst.setMatrixAt(i * 2 + 1, dummy.matrix);
    }
    inst.computeBoundingSphere();
    group.add(inst);
  }

  // Semi-slick orange sidewall racing stripe
  if (tireStyle === 'slick') {
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.42, metalness: 0.12 });
    const stripeGeo = new THREE.TorusGeometry(rimRadius + (radius - rimRadius) * 0.46, 0.0045, 6, 36);
    for (const side of [-1, 1]) {
      const s = new THREE.Mesh(stripeGeo, stripeMat);
      s.position.z = side * (halfW * 0.94);
      group.add(s);
    }
  }

  // Stepped rim barrel & CNC outer bead lips
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    metalness: 0.86,
    roughness: 0.22,
  });
  const lipMat = new THREE.MeshStandardMaterial({
    color: rimSecondary ?? rimColor,
    metalness: 0.9,
    roughness: 0.16,
  });
  const hubMetalMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.92,
    roughness: 0.18,
  });

  const rimGeo = new THREE.CylinderGeometry(rimRadius * 0.98, rimRadius * 0.98, width * 0.72, 32, 1, true);
  rimGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(rimGeo, rimMat));

  // Inner drop-well ring
  const innerRimGeo = new THREE.CylinderGeometry(rimRadius * 0.9, rimRadius * 0.9, width * 0.42, 28, 1, true);
  innerRimGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(innerRimGeo, rimMat));

  // Rim pinstripe lips on both edges
  const lipGeo = new THREE.TorusGeometry(rimRadius * 0.97, 0.009, 8, 36);
  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, lipMat);
    lip.position.z = side * (width * 0.35);
    group.add(lip);
  }

  // Machined wheel hub + axle spacer + hex nut
  const hubGeo = new THREE.CylinderGeometry(rimRadius * 0.24, rimRadius * 0.24, width * 0.74, 20);
  hubGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(hubGeo, rimMat));

  const axleNutGeo = new THREE.CylinderGeometry(0.017, 0.017, width * 0.86, 6);
  axleNutGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(axleNutGeo, hubMetalMat));

  // Brass tire valve stem
  const valve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.004, 0.022, 6),
    new THREE.MeshStandardMaterial({ color: '#eab308', metalness: 0.9, roughness: 0.2 })
  );
  valve.position.set(0, rimRadius * 0.84, width * 0.09);
  group.add(valve);

  // Spokes: wire spokes for Enduro / Supermoto spoked wheels, or sculpted split-Y / 10-spoke cast alloys
  if (isWireSpoke) {
    const wireCount = 24;
    const spokeLen = rimRadius * 0.84;
    const wireGeo = new THREE.CylinderGeometry(0.0032, 0.0032, spokeLen, 6);
    for (let i = 0; i < wireCount; i++) {
      const a = (i / wireCount) * Math.PI * 2;
      const side = i % 2 === 0 ? 1 : -1;
      const sp = new THREE.Mesh(wireGeo, hubMetalMat);
      sp.position.set(Math.cos(a) * spokeLen * 0.52, Math.sin(a) * spokeLen * 0.52, side * width * 0.14);
      sp.rotation.z = a + Math.PI / 2 + (i % 4 < 2 ? 0.16 : -0.16);
      sp.rotation.x = side * 0.14;
      group.add(sp);
    }
  } else if (rimStyle === '10spoke') {
    const pairs = 5;
    const spokeLen = rimRadius * 0.82;
    const spokeGeo = new THREE.BoxGeometry(spokeLen, 0.013, 0.024);
    for (let i = 0; i < pairs; i++) {
      const baseA = (i / pairs) * Math.PI * 2;
      for (const sgn of [-1, 1]) {
        const a = baseA + sgn * 0.16;
        const sp = new THREE.Mesh(spokeGeo, sgn > 0 ? rimMat : lipMat);
        sp.position.set(Math.cos(a) * spokeLen * 0.54, Math.sin(a) * spokeLen * 0.54, 0);
        sp.rotation.z = a + sgn * 0.14;
        group.add(sp);
      }
    }
  } else {
    // Sculpted Split-5 Y-spoke alloy pattern (Aerox / Runner / NRG)
    const arms = 5;
    const spokeLen = rimRadius * 0.8;
    const mainGeo = new THREE.BoxGeometry(spokeLen * 0.58, 0.022, 0.028);
    const branchGeo = new THREE.BoxGeometry(spokeLen * 0.52, 0.014, 0.022);
    for (let i = 0; i < arms; i++) {
      const a = (i / arms) * Math.PI * 2;
      const rootSp = new THREE.Mesh(mainGeo, rimMat);
      rootSp.position.set(Math.cos(a) * spokeLen * 0.36, Math.sin(a) * spokeLen * 0.36, 0);
      rootSp.rotation.z = a;
      group.add(rootSp);

      for (const sgn of [-1, 1]) {
        const ba = a + sgn * 0.22;
        const br = new THREE.Mesh(branchGeo, i % 2 === 0 ? rimMat : lipMat);
        br.position.set(Math.cos(ba) * spokeLen * 0.72, Math.sin(ba) * spokeLen * 0.72, 0);
        br.rotation.z = ba + sgn * 0.16;
        group.add(br);
      }
    }
  }

  // Petal Wave Floating Brake Rotor + Anodized Carrier + 6 Bolts + Radial 4-Piston Caliper
  const rotorOuter = rimRadius * (isRear ? 0.58 : 0.72);
  const rotorInner = rotorOuter * 0.62;
  const rotorSideZ = isRear ? -width * 0.42 : width * 0.42;

  const rotorMat = new THREE.MeshStandardMaterial({
    color: '#d4dce6',
    metalness: 0.94,
    roughness: 0.2,
    emissive: new THREE.Color('#ff4500'),
    emissiveIntensity: 0.0,
  });
  rotorMat.name = isRear ? 'rearRotorMat' : 'frontRotorMat';
  const rotorMesh = new THREE.Mesh(createWaveRotorGeometry(rotorOuter, rotorInner, 0.005), rotorMat);
  rotorMesh.name = isRear ? 'rearRotorMesh' : 'frontRotorMesh';
  rotorMesh.position.z = rotorSideZ;
  group.add(rotorMesh);

  // Floating anodized inner rotor carrier + bolts
  const carrierMat = new THREE.MeshStandardMaterial({
    color: isRear ? '#334155' : '#f97316',
    metalness: 0.85,
    roughness: 0.22,
  });
  const carrier = new THREE.Mesh(
    new THREE.RingGeometry(rotorInner * 0.48, rotorInner * 1.05, 18),
    carrierMat
  );
  carrier.position.z = rotorSideZ + (isRear ? -0.003 : 0.003);
  if (isRear) carrier.rotation.y = Math.PI;
  group.add(carrier);

  const boltGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.008, 6);
  boltGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const b = new THREE.Mesh(boltGeo, hubMetalMat);
    b.position.set(Math.cos(a) * rotorInner * 0.92, Math.sin(a) * rotorInner * 0.92, rotorSideZ);
    group.add(b);
  }

  // 2-piece Radial Brake Caliper (anchored via wheel group, visually detailed Brembo/Stage6 style)
  const calGroup = new THREE.Group();
  const calBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.068, 0.034),
    new THREE.MeshStandardMaterial({ color: '#dc2626', metalness: 0.72, roughness: 0.25 })
  );
  const pistonCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.038, 12),
    hubMetalMat
  );
  pistonCap.rotation.x = Math.PI / 2;
  calGroup.add(calBody, pistonCap);
  calGroup.position.set(rotorOuter * 0.68, rotorOuter * 0.34, rotorSideZ);
  calGroup.rotation.z = -0.35;
  group.add(calGroup);

  return group;
}

/**
 * Welded-cone 2-stroke expansion chamber exhaust with flange springs, TIG weld rings,
 * billet hanger bracket, and riveted carbon/anodized silencer.
 */
export function buildDetailedExhaust(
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
  const weldMat = new THREE.MeshStandardMaterial({ color: '#b48a68', metalness: 0.9, roughness: 0.26 });
  const billetMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.18 });
  const silMat = new THREE.MeshStandardMaterial({
    color: isCarbon ? '#ffffff' : silencerColor,
    map: isCarbon ? carbonMap : null,
    metalness: isCarbon ? 0.32 : 0.85,
    roughness: isCarbon ? 0.26 : 0.2,
  });

  // Cylinder exhaust flange + dual tension springs
  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.014, 14), billetMat);
  flange.position.copy(mountStart);
  flange.rotation.z = isMoped ? -0.35 : -0.9;
  g.add(flange);

  if (shape === 'stock_box' && !isMoped) {
    const headerCurve = new THREE.CatmullRomCurve3([
      mountStart.clone(),
      new THREE.Vector3(mountStart.x - 0.14, mountStart.y - 0.085, mountStart.z + 0.08),
      new THREE.Vector3(mountStart.x - 0.26, rearAxleY - 0.035, 0.16),
    ]);
    const header = new THREE.Mesh(createVariableRadiusTube(headerCurve, () => 0.016, 18, 12), pipeMat);
    header.castShadow = true;
    g.add(header);

    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.41, 20), pipeMat);
    can.rotation.z = Math.PI / 2 - 0.14;
    can.position.set(-0.02, rearAxleY + 0.03, 0.175);
    can.castShadow = true;
    g.add(can);

    // Sculpted brushed stainless heat shield + 2 hex mounting bolts
    const shieldMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.9, roughness: 0.22 });
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.068, 0.014), shieldMat);
    shield.rotation.z = -0.14;
    shield.position.set(-0.03, rearAxleY + 0.038, 0.23);
    g.add(shield);

    for (const bx of [-0.11, 0.05]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.016, 6), billetMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(bx, rearAxleY + 0.038 - bx * 0.14, 0.236);
      g.add(bolt);
    }

    const tip = new THREE.Vector3(-0.24, rearAxleY + 0.068, 0.18);
    const tipMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.065, 12), billetMat);
    tipMesh.rotation.z = Math.PI / 2 - 0.18;
    tipMesh.position.copy(tip);
    g.add(tipMesh);

    return { group: g, tipLocal: tip.clone().add(new THREE.Vector3(-0.04, 0.01, 0)) };
  }

  const bellyRadius = shape === 'high_end_hydro' ? 0.068 : shape === 'racing_belly' ? 0.058 : 0.045;
  const curvePts = isMoped
    ? [
        mountStart.clone(),
        new THREE.Vector3(mountStart.x + 0.09, mountStart.y - 0.04, mountStart.z + 0.095),
        new THREE.Vector3(mountStart.x - 0.01, mountStart.y + 0.055, 0.17),
        new THREE.Vector3(0.33, rearAxleY + 0.35, 0.168),
        new THREE.Vector3(0.08, rearAxleY + 0.44, 0.168),
      ]
    : [
        mountStart.clone(),
        new THREE.Vector3(mountStart.x - 0.11, mountStart.y - 0.09, 0.11),
        new THREE.Vector3(mountStart.x - 0.24, rearAxleY - 0.06, 0.17),
        new THREE.Vector3(0.14, rearAxleY - 0.035, 0.185),
        new THREE.Vector3(0.02, rearAxleY + 0.05, 0.185),
        new THREE.Vector3(-0.09, rearAxleY + 0.155, 0.18),
      ];

  const curve = new THREE.CatmullRomCurve3(curvePts);
  const rAt = (t: number) => {
    if (t < 0.22) return 0.016 + (t / 0.22) * 0.008;
    if (t < 0.56) return 0.024 + ((t - 0.22) / 0.34) * (bellyRadius - 0.024);
    if (t < 0.87) return bellyRadius - ((t - 0.56) / 0.31) * (bellyRadius - 0.017);
    return 0.017;
  };

  // Continuous seamless lofted chamber
  const pipeMesh = new THREE.Mesh(createVariableRadiusTube(curve, rAt, 40, 16), pipeMat);
  pipeMesh.castShadow = true;
  g.add(pipeMesh);

  // Subtle TIG weld seam rings along the expansion cones
  const weldStops = shape === 'high_end_hydro' ? [0.18, 0.28, 0.38, 0.48, 0.58, 0.68, 0.78, 0.86] : [0.24, 0.44, 0.66, 0.84];
  for (const t of weldStops) {
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rAt(t) * 1.015, 0.0018, 6, 16), weldMat);
    ring.position.copy(p);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);
    g.add(ring);
  }

  // Dual tension springs near exhaust flange
  for (const zOff of [-0.018, 0.018]) {
    const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.055, 6), billetMat);
    spring.position.set(mountStart.x - 0.02, mountStart.y - 0.02, mountStart.z + zOff + 0.025);
    spring.rotation.z = isMoped ? -0.5 : -0.95;
    g.add(spring);
  }

  // Riveted carbon/anodized silencer canister + CNC billet endcaps + angled stinger
  const silStart = curve.getPointAt(1);
  const silLength = shape === 'high_end_hydro' ? 0.27 : 0.24;
  const silAngle = isMoped ? 0.14 : 0.34;

  const silGroup = new THREE.Group();
  silGroup.position.set(
    silStart.x - Math.cos(silAngle) * silLength * 0.46,
    silStart.y + Math.sin(silAngle) * silLength * 0.46,
    silStart.z
  );
  silGroup.rotation.z = -silAngle;

  const silCan = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, silLength, 20), silMat);
  silCan.rotation.z = Math.PI / 2;
  silCan.castShadow = true;
  silGroup.add(silCan);

  // Front & rear billet rivet bands
  for (const endX of [-silLength * 0.46, 0, silLength * 0.46]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0335, 0.0335, endX === 0 ? 0.024 : 0.016, 20),
      billetMat
    );
    band.rotation.z = Math.PI / 2;
    band.position.x = endX;
    silGroup.add(band);
  }

  // Billet exhaust hanger bracket connecting silencer clamp to subframe/swingarm
  const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.11, 0.012), billetMat);
  hanger.position.set(0.01, 0.055, -0.025);
  hanger.rotation.z = 0.24;
  silGroup.add(hanger);

  // Machined stinger tip
  const stinger = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.05, 12), billetMat);
  stinger.rotation.z = Math.PI / 2 + 0.14;
  stinger.position.set(-silLength * 0.54, -0.004, 0);
  silGroup.add(stinger);

  g.add(silGroup);

  const tipLocal = new THREE.Vector3(
    silGroup.position.x - Math.cos(silAngle) * silLength * 0.58,
    silGroup.position.y + Math.sin(silAngle) * silLength * 0.58,
    silStart.z
  );
  return { group: g, tipLocal };
}

/**
 * Detailed handlebar cockpit: sculpted cowl + Koso/OEM LCD gauge (or CNC downhill fatbar + crossbar pad),
 * master cylinders with fluid cups, curved levers, switchgear cubes, textured grips, bar ends & F1/stealth mirrors.
 */
export function buildDetailedCockpit(params: {
  steeringPivot: THREE.Group;
  barIsDownhill: boolean;
  isMoped: boolean;
  primaryMat: THREE.Material;
  secondaryMat: THREE.Material;
  darkPlasticMat: THREE.Material;
  frameMat: THREE.Material;
  barMat: THREE.Material;
  gripMat: THREE.Material;
  textures: ProceduralTextureSet;
}): void {
  const {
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
  } = params;
  const barY = 0.165;
  const leverMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.18 });
  const mirrorGlassMat = new THREE.MeshStandardMaterial({ color: '#dbeafe', metalness: 0.96, roughness: 0.05 });

  if (barIsDownhill) {
    // Machined CNC riser clamp
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.095, 0.085), frameMat);
    riser.position.set(-0.038, barY - 0.042, 0);
    steeringPivot.add(riser);

    // Swept fatbar handlebar (curved slightly back on left/right)
    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.08, barY + 0.015, -0.36),
      new THREE.Vector3(-0.048, barY + 0.012, -0.15),
      new THREE.Vector3(-0.038, barY, 0),
      new THREE.Vector3(-0.048, barY + 0.012, 0.15),
      new THREE.Vector3(-0.08, barY + 0.015, 0.36),
    ]);
    const barMesh = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 24, 0.013, 12, false), barMat);
    barMesh.castShadow = true;
    steeringPivot.add(barMesh);

    if (isMoped) {
      // Crossbar + foam Renthal/Stage6 pad
      const crossPad = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 14), secondaryMat);
      crossPad.rotation.x = Math.PI / 2;
      crossPad.position.set(-0.045, barY + 0.024, 0);
      steeringPivot.add(crossPad);
    }

    // Compact CNC digital Koso-style stage dash mounted ahead of riser
    const dashBezel = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.052, 0.105), darkPlasticMat);
    dashBezel.position.set(0.005, barY + 0.04, 0);
    dashBezel.rotation.z = -0.45;
    steeringPivot.add(dashBezel);

    const dashScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.092, 0.042),
      new THREE.MeshStandardMaterial({
        map: textures.dashMap,
        emissiveMap: textures.dashMap,
        emissive: '#ffffff',
        emissiveIntensity: 0.72,
        roughness: 0.15,
      })
    );
    dashScreen.rotation.y = -Math.PI / 2;
    dashScreen.rotation.x = 0.45;
    dashScreen.position.set(-0.012, barY + 0.046, 0);
    steeringPivot.add(dashScreen);
  } else {
    // Doubly-curved aerodynamic scooter handlebar cowl
    const cowlGeo = createLoftedShell(
      [
        { x: -0.14, yCenter: barY - 0.01, halfH: 0.048, halfW: 0.135, topWidthRatio: 0.78, bottomWidthRatio: 0.7 },
        { x: -0.06, yCenter: barY + 0.005, halfH: 0.068, halfW: 0.225, topWidthRatio: 0.85, bottomWidthRatio: 0.8, crease: 0.45 },
        { x: 0.04, yCenter: barY - 0.005, halfH: 0.06, halfW: 0.195, topWidthRatio: 0.8, bottomWidthRatio: 0.75, crease: 0.5 },
        { x: 0.115, yCenter: barY - 0.018, halfH: 0.038, halfW: 0.11, topWidthRatio: 0.7, bottomWidthRatio: 0.65 },
      ],
      18,
      true
    );
    const cowl = new THREE.Mesh(cowlGeo, primaryMat);
    cowl.castShadow = true;
    steeringPivot.add(cowl);

    // Inner handlebar steel tube protruding out to grips
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, barY + 0.005, -0.31),
      new THREE.Vector3(-0.05, barY, -0.18),
      new THREE.Vector3(-0.045, barY, 0.18),
      new THREE.Vector3(-0.075, barY + 0.005, 0.31),
    ]);
    steeringPivot.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 18, 0.014, 10, false), darkPlasticMat));

    // Recessed glossy digital LCD instrument cluster facing rider
    const dashFrame = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.068, 0.155), darkPlasticMat);
    dashFrame.position.set(-0.132, barY + 0.015, 0);
    dashFrame.rotation.z = -0.4;
    steeringPivot.add(dashFrame);

    const dashScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.138, 0.056),
      new THREE.MeshStandardMaterial({
        map: textures.dashMap,
        emissiveMap: textures.dashMap,
        emissive: '#ffffff',
        emissiveIntensity: 0.78,
        roughness: 0.12,
      })
    );
    dashScreen.rotation.y = -Math.PI / 2;
    dashScreen.rotation.x = 0.4;
    dashScreen.position.set(-0.146, barY + 0.021, 0);
    steeringPivot.add(dashScreen);
  }

  // Grips, CNC bar ends, switchgear cubes, brake master cylinders, curved levers & stealth F1 mirrors
  for (const side of [-1, 1]) {
    const zBase = side * (barIsDownhill ? 0.295 : 0.255);
    const xBase = barIsDownhill ? -0.07 : -0.066;

    // Grips
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.122, 14), gripMat);
    grip.rotation.x = Math.PI / 2;
    grip.rotation.z = side * -0.14;
    grip.position.set(xBase, barY + 0.01, zBase);
    steeringPivot.add(grip);

    // CNC Bar-End Weight
    const barEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.022, 12), leverMat);
    barEnd.rotation.x = Math.PI / 2;
    barEnd.rotation.z = side * -0.14;
    barEnd.position.set(xBase - 0.01, barY + 0.01, zBase + side * 0.07);
    steeringPivot.add(barEnd);

    // Switchgear cube + brake master cylinder reservoir
    const swCube = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.042, 0.036), darkPlasticMat);
    swCube.position.set(xBase + 0.012, barY + 0.008, zBase - side * 0.076);
    steeringPivot.add(swCube);

    const fluidCup = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.026, 0.048), darkPlasticMat);
    fluidCup.position.set(xBase + 0.025, barY + 0.034, zBase - side * 0.088);
    steeringPivot.add(fluidCup);

    // Curved ergonomic brake / clutch lever
    const leverCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(xBase + 0.03, barY + 0.005, zBase - side * 0.078),
      new THREE.Vector3(xBase + 0.045, barY + 0.004, zBase - side * 0.035),
      new THREE.Vector3(xBase + 0.034, barY + 0.004, zBase + side * 0.022),
    ]);
    steeringPivot.add(new THREE.Mesh(new THREE.TubeGeometry(leverCurve, 8, 0.0055, 6, false), leverMat));

    // Angled sport mirror stalk + faceted stealth mirror housing + reflective glass
    const stalkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(xBase + 0.025, barY + 0.03, zBase - side * 0.08),
      new THREE.Vector3(xBase + 0.02, barY + 0.115, zBase - side * 0.04),
      new THREE.Vector3(xBase + 0.01, barY + 0.145, zBase + side * 0.015),
    ]);
    steeringPivot.add(new THREE.Mesh(new THREE.TubeGeometry(stalkCurve, 8, 0.005, 6, false), frameMat));

    const mirGroup = new THREE.Group();
    mirGroup.position.set(xBase + 0.01, barY + 0.148, zBase + side * 0.03);
    mirGroup.rotation.y = side * -0.22;
    const mirShell = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.052, 0.098), darkPlasticMat);
    const mirGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.042), mirrorGlassMat);
    mirGlass.rotation.y = -Math.PI / 2;
    mirGlass.position.x = -0.011;
    mirGroup.add(mirShell, mirGlass);
    steeringPivot.add(mirGroup);
  }
}

export function buildDetailedLicensePlate(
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

  const holderMat = new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.72, roughness: 0.32 });
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(isSchleifer ? 0.14 : 0.08, 0.016, 0.036),
    holderMat
  );
  arm.position.set(isSchleifer ? 0.045 : 0.03, 0.055, 0);
  arm.rotation.z = isSchleifer ? -0.35 : 0.25;
  g.add(arm);

  const backing = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.142, 0.12), holderMat);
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
    g.position.set(-0.355, isMoped ? seatHeight - 0.12 : rearWheelRadius + 0.135, 0);
    g.rotation.z = 0.56;
  } else {
    g.position.set(-0.33, isMoped ? seatHeight - 0.08 + tailRise * 0.1 : rearWheelRadius + 0.25, 0);
    g.rotation.z = -0.34;
  }

  const scrapeTipLocal = new THREE.Vector3(g.position.x - 0.06, g.position.y - 0.065, 0);
  return { group: g, scrapeTipLocal };
}
