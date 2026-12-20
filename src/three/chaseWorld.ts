import * as THREE from 'three';
import { CITY_ARENA_LIMIT, CITY_BLOCKS, CITY_ROAD_CENTERS, CITY_ROAD_HALF_WIDTH } from '../physics/chase';
import { ProceduralTextureSet } from './proceduralTextures';

export function createCityChaseEnvironment(textures: ProceduralTextureSet): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();

  // Continuous suburban asphalt ground extending well past horizon fog
  const groundGeo = new THREE.PlaneGeometry(380, 380);
  const groundMat = new THREE.MeshStandardMaterial({
    color: '#181d25',
    roughness: 0.92,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  group.add(ground);

  // Clean street grid strips along X and Z avenues
  const roadMat = new THREE.MeshStandardMaterial({
    color: '#252b36',
    roughness: 0.85,
    metalness: 0.05,
  });
  const dashMat = new THREE.MeshStandardMaterial({
    color: '#f97316',
    emissive: '#f97316',
    emissiveIntensity: 0.25,
    roughness: 0.5,
  });
  const roadLen = CITY_ARENA_LIMIT * 2 + 16;
  const roadWidth = CITY_ROAD_HALF_WIDTH * 2;

  for (const r of CITY_ROAD_CENTERS) {
    const roadX = new THREE.Mesh(new THREE.PlaneGeometry(roadLen, roadWidth), roadMat);
    roadX.rotation.x = -Math.PI / 2;
    roadX.position.set(0, 0.002, r);
    roadX.receiveShadow = true;
    group.add(roadX);

    const roadZ = new THREE.Mesh(new THREE.PlaneGeometry(roadWidth, roadLen), roadMat);
    roadZ.rotation.x = -Math.PI / 2;
    roadZ.position.set(r, 0.004, 0);
    roadZ.receiveShadow = true;
    group.add(roadZ);
  }

  // Dashed lane markings via InstancedMesh for fast GPU & SwiftShader rendering
  const dashGeo = new THREE.PlaneGeometry(2.6, 0.22);
  const dashesPerRoad = 26;
  const totalDashes = CITY_ROAD_CENTERS.length * 2 * dashesPerRoad;
  const dashInst = new THREE.InstancedMesh(dashGeo, dashMat, totalDashes);
  const dummy = new THREE.Object3D();
  let dIdx = 0;
  for (const r of CITY_ROAD_CENTERS) {
    for (let i = 0; i < dashesPerRoad; i++) {
      const pos = -CITY_ARENA_LIMIT + 6 + (i / (dashesPerRoad - 1)) * (CITY_ARENA_LIMIT * 2 - 12);
      // X road dash
      dummy.position.set(pos, 0.009, r);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      dashInst.setMatrixAt(dIdx++, dummy.matrix);

      // Z road dash
      dummy.position.set(r, 0.01, pos);
      dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      dummy.updateMatrix();
      dashInst.setMatrixAt(dIdx++, dummy.matrix);
    }
  }
  dashInst.instanceMatrix.needsUpdate = true;
  group.add(dashInst);

  // Multi-part city blocks (sidewalk plinth + ground floor + upper tower + glowing window band + roof unit)
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: '#333b48', roughness: 0.78, metalness: 0.08 });
  const facadeMats = [
    new THREE.MeshStandardMaterial({ color: '#1e2430', roughness: 0.65, metalness: 0.18 }),
    new THREE.MeshStandardMaterial({ color: '#272c38', roughness: 0.58, metalness: 0.22 }),
    new THREE.MeshStandardMaterial({ color: '#1a222d', roughness: 0.72, metalness: 0.14 }),
    new THREE.MeshStandardMaterial({ color: '#2b272c', roughness: 0.68, metalness: 0.16 }),
  ];
  const windowStripMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#fbbf24',
    emissiveIntensity: 0.55,
    roughness: 0.25,
  });
  const roofAccentMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.45, metalness: 0.55 });

  for (const blk of CITY_BLOCKS) {
    const blkGroup = new THREE.Group();
    blkGroup.position.set(blk.cx, 0, blk.cz);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(blk.halfW * 2, 0.22, blk.halfD * 2),
      sidewalkMat
    );
    plinth.position.y = 0.11;
    plinth.receiveShadow = true;
    blkGroup.add(plinth);

    const bW = blk.halfW * 1.78;
    const bD = blk.halfD * 1.78;
    const baseBody = new THREE.Mesh(
      new THREE.BoxGeometry(bW, 3.6, bD),
      facadeMats[(blk.styleIdx + 1) % facadeMats.length]
    );
    baseBody.position.y = 1.9;
    baseBody.castShadow = true;
    baseBody.receiveShadow = true;
    blkGroup.add(baseBody);

    const winBand = new THREE.Mesh(
      new THREE.BoxGeometry(bW + 0.12, 0.48, bD + 0.12),
      windowStripMat
    );
    winBand.position.y = 3.2;
    blkGroup.add(winBand);

    const upperH = Math.max(4, blk.height - 3.6);
    const upperTower = new THREE.Mesh(
      new THREE.BoxGeometry(bW * 0.9, upperH, bD * 0.9),
      facadeMats[blk.styleIdx]
    );
    upperTower.position.y = 3.7 + upperH / 2;
    upperTower.castShadow = true;
    blkGroup.add(upperTower);

    const roofUnit = new THREE.Mesh(
      new THREE.BoxGeometry(bW * 0.34, 1.4, bD * 0.34),
      roofAccentMat
    );
    roofUnit.position.set(2.5, 3.7 + upperH + 0.7, -2.0);
    blkGroup.add(roofUnit);

    group.add(blkGroup);
  }

  // Natural outer treeline perimeter + guardrail rim (no bare abrupt edge)
  const treeCount = 64;
  const treeGeo = new THREE.ConeGeometry(2.1, 7.5, 7);
  const treeMat = new THREE.MeshStandardMaterial({ color: '#1a3126', roughness: 0.9 });
  const treeInst = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
  for (let i = 0; i < treeCount; i++) {
    const side = i % 4;
    const t = ((Math.floor(i / 4) + 0.5) / (treeCount / 4)) * 2 - 1;
    const span = CITY_ARENA_LIMIT + 7;
    const tx = side === 0 ? span : side === 1 ? -span : t * span;
    const tz = side === 2 ? span : side === 3 ? -span : t * span;
    const s = 0.85 + (i % 5) * 0.14;
    dummy.position.set(tx, 3.7 * s, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    treeInst.setMatrixAt(i, dummy.matrix);
  }
  treeInst.instanceMatrix.needsUpdate = true;
  group.add(treeInst);

  // Subtle asphalt bump texture reference preserved cleanly
  void textures;

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  };

  return { group, dispose };
}
