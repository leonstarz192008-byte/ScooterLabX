import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraPreset,
  DriveMode,
  PlateConfig,
  SimState,
  TuningSetup,
  ViewMode,
  XrayMode,
} from '../types/scooter';
import { loadCustomModel, makeModelSlotKey } from '../storage/customModelStore';
import { createCityChaseEnvironment } from './chaseWorld';
import { parseGlbFromBytes } from './customModelLoader';
import { createProceduralTextures, ProceduralTextureSet } from './proceduralTextures';
import { buildVehicleRig, BuiltVehicleRig } from './vehicleBuilder';

interface ScooterViewportProps {
  setup: TuningSetup;
  viewMode: ViewMode;
  driveMode: DriveMode;
  xrayMode: XrayMode;
  cameraPreset: CameraPreset;
  plateConfig: PlateConfig;
  customModelsVersion: number;
  simStateRef: React.MutableRefObject<SimState>;
  dynoActive: boolean;
  dynoActiveRef: React.MutableRefObject<boolean>;
  dynoRpmRef: React.MutableRefObject<number>;
  dynoSpeedMsRef: React.MutableRefObject<number>;
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const ScooterViewport: React.FC<ScooterViewportProps> = ({
  setup,
  viewMode,
  driveMode,
  xrayMode,
  cameraPreset,
  plateConfig,
  customModelsVersion,
  simStateRef,
  dynoActive,
  dynoActiveRef,
  dynoRpmRef,
  dynoSpeedMsRef,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Refs so Three.js scene mounts ONCE and never resets on React state changes
  const setupRef = useRef(setup);
  const viewModeRef = useRef(viewMode);
  const driveModeRef = useRef(driveMode);
  const xrayModeRef = useRef(xrayMode);
  const cameraPresetRef = useRef(cameraPreset);
  const plateConfigRef = useRef(plateConfig);
  const loadedModelsRef = useRef<{ scooter: THREE.Group | null; exhaust: THREE.Group | null }>({
    scooter: null,
    exhaust: null,
  });
  const rebuildVehicleRef = useRef<(() => void) | null>(null);
  const triggerCameraPresetRef = useRef<((preset: CameraPreset) => void) | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  setupRef.current = setup;
  viewModeRef.current = viewMode;
  driveModeRef.current = driveMode;
  xrayModeRef.current = xrayMode;
  cameraPresetRef.current = cameraPreset;
  plateConfigRef.current = plateConfig;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#101319');
    scene.fog = new THREE.Fog('#101319', 14, 72);

    // Mandatory studio environment map for crisp metallic & anodized part reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 1280) / (container.clientHeight || 720),
      0.08,
      200
    );
    camera.position.set(2.55, 1.32, 3.25);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 1.05;
    controls.maxDistance = 6.8;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0.58, 0.28, 0);
    controls.update();

    // Lighting Rig: Warm key + cool sky/ground Hemisphere + crisp rim light
    const hemiLight = new THREE.HemisphereLight('#c4d9f5', '#232730', 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff4e3', 2.1);
    keyLight.position.set(4.5, 6.2, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.left = -3.2;
    keyLight.shadow.camera.right = 3.2;
    keyLight.shadow.camera.top = 3.2;
    keyLight.shadow.camera.bottom = -3.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#7dd3fc', 0.95);
    rimLight.position.set(-4.5, 3.0, -3.5);
    scene.add(rimLight);

    const fillPoint = new THREE.PointLight('#fb923c', 1.4, 12, 2);
    fillPoint.position.set(1.2, 0.85, -2.2);
    scene.add(fillPoint);

    // Procedural texture library (zero 404s)
    const textures: ProceduralTextureSet = createProceduralTextures(
      renderer.capabilities.getMaxAnisotropy()
    );

    // ================= ENVIRONMENT 1: GARAGE / TUNING STUDIO =================
    const garageGroup = new THREE.Group();
    const garageFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.concreteMap,
        bumpMap: textures.concreteBump,
        bumpScale: 0.015,
        roughness: 0.72,
        metalness: 0.08,
      })
    );
    garageFloor.rotation.x = -Math.PI / 2;
    garageFloor.receiveShadow = true;
    garageGroup.add(garageFloor);

    // Raised turntable platform
    const turntableBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.95, 2.02, 0.04, 48),
      new THREE.MeshStandardMaterial({ color: '#1a1f28', roughness: 0.42, metalness: 0.35 })
    );
    turntableBase.position.set(0.58, -0.02, 0);
    turntableBase.receiveShadow = true;
    garageGroup.add(turntableBase);

    // Crisp orange turntable edge accent ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.97, 0.012, 8, 64),
      new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#f97316', emissiveIntensity: 0.7 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0.58, 0.005, 0);
    garageGroup.add(ring);

    // Studio overhead light halo (clean visual framing)
    const lightHalo = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.032, 8, 64),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', emissive: '#e2e8f0', emissiveIntensity: 1.4 })
    );
    lightHalo.rotation.x = Math.PI / 2;
    lightHalo.position.set(0.58, 3.1, 0);
    garageGroup.add(lightHalo);

    // Subtle workshop back wall arc
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(9.5, 9.5, 6, 36, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#131720',
        roughness: 0.85,
        metalness: 0.1,
        side: THREE.BackSide,
      })
    );
    wall.position.set(0.58, 3, 0);
    garageGroup.add(wall);
    scene.add(garageGroup);

    // ================= ENVIRONMENT 2: DYNO BAY (PRÜFSTAND) =================
    const dynoGroup = new THREE.Group();
    const dynoDeck = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.16, 1.35),
      new THREE.MeshStandardMaterial({ color: '#222732', roughness: 0.55, metalness: 0.48 })
    );
    dynoDeck.position.set(0.65, -0.08, 0);
    dynoDeck.receiveShadow = true;
    dynoGroup.add(dynoDeck);

    // Dual knurled steel spinning rollers under rear wheel (x = 0)
    const rollerMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: textures.rollerMap,
      metalness: 0.82,
      roughness: 0.34,
    });
    const rollerGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.92, 24);
    rollerGeo.rotateX(Math.PI / 2);
    const rollerFront = new THREE.Mesh(rollerGeo, rollerMat);
    rollerFront.position.set(0.14, -0.14, 0);
    const rollerRear = new THREE.Mesh(rollerGeo, rollerMat);
    rollerRear.position.set(-0.14, -0.14, 0);
    dynoGroup.add(rollerFront, rollerRear);

    // Side safety rails & front wheel chock
    const railMat = new THREE.MeshStandardMaterial({ color: '#f97316', metalness: 0.5, roughness: 0.35 });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.04, 0.05), railMat);
      rail.position.set(0.65, 0.02, side * 0.65);
      dynoGroup.add(rail);
    }
    const chock = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.24, 0.28),
      new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.7, roughness: 0.4 })
    );
    chock.position.set(1.56, 0.12, 0);
    dynoGroup.add(chock);

    // Rear wheel dyno floor pad
    const dynoFloor = garageFloor.clone();
    dynoFloor.position.y = -0.16;
    dynoGroup.add(dynoFloor);
    dynoGroup.visible = false;
    scene.add(dynoGroup);

    // ================= ENVIRONMENT 3: TEST TRACK (TESTFAHRT) =================
    const trackGroup = new THREE.Group();
    const roadMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(11.5, 220),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.asphaltMap,
        bumpMap: textures.asphaltBump,
        bumpScale: 0.018,
        roughness: 0.86,
        metalness: 0.04,
      })
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.rotation.z = Math.PI / 2;
    roadMesh.position.set(80, 0.0, 0);
    roadMesh.receiveShadow = true;
    trackGroup.add(roadMesh);

    // Side grassy shoulder grounds extending far beyond horizon fog
    const groundMat = new THREE.MeshStandardMaterial({ color: '#1d2722', roughness: 0.94, metalness: 0 });
    const groundLeft = new THREE.Mesh(new THREE.PlaneGeometry(240, 80), groundMat);
    groundLeft.rotation.x = -Math.PI / 2;
    groundLeft.position.set(80, -0.025, -45.7);
    const groundRight = groundLeft.clone();
    groundRight.position.z = 45.7;
    trackGroup.add(groundLeft, groundRight);

    // Guardrail strips
    const guardMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.7, roughness: 0.35 });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(220, 0.24, 0.08), guardMat);
      rail.position.set(80, 0.56, side * 6.0);
      trackGroup.add(rail);
    }

    // Trackside lamp posts & trees using InstancedMesh (scrolling seamlessly relative to bike speed!)
    const poleCount = 24;
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 4.6, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.65, roughness: 0.4 });
    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleCount);
    const coneGeo = new THREE.ConeGeometry(0.14, 0.36, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.5 });
    const coneInst = new THREE.InstancedMesh(coneGeo, coneMat, 28);
    const treeGeo = new THREE.ConeGeometry(1.15, 3.6, 7);
    const treeMat = new THREE.MeshStandardMaterial({ color: '#1f3629', roughness: 0.9 });
    const treeInst = new THREE.InstancedMesh(treeGeo, treeMat, 40);
    const dummy = new THREE.Object3D();

    const updateTrackProps = (distanceM: number) => {
      const span = 192;
      for (let i = 0; i < poleCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const base = ((i * (span / poleCount)) - distanceM) % span;
        const x = base < -24 ? base + span : base;
        dummy.position.set(x, 2.3, side * 6.6);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);
      }
      poleInst.instanceMatrix.needsUpdate = true;

      const cSpan = 140;
      for (let i = 0; i < 28; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const base = ((i * (cSpan / 28)) - distanceM) % cSpan;
        const x = base < -18 ? base + cSpan : base;
        dummy.position.set(x, 0.18, side * 5.1);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        coneInst.setMatrixAt(i, dummy.matrix);
      }
      coneInst.instanceMatrix.needsUpdate = true;

      const tSpan = 200;
      for (let i = 0; i < 40; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const base = ((i * (tSpan / 40)) - distanceM) % tSpan;
        const x = base < -20 ? base + tSpan : base;
        const zJitter = side * (9.5 + (i % 5) * 3.4);
        const sc = 0.85 + (i % 4) * 0.22;
        dummy.position.set(x, 1.8 * sc, zJitter);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        treeInst.setMatrixAt(i, dummy.matrix);
      }
      treeInst.instanceMatrix.needsUpdate = true;
    };
    poleInst.frustumCulled = false;
    coneInst.frustumCulled = false;
    treeInst.frustumCulled = false;
    trackGroup.add(poleInst, coneInst, treeInst);
    updateTrackProps(0);
    trackGroup.visible = false;
    scene.add(trackGroup);

    // ================= ENVIRONMENT 4: 3D CITY FREE-ROAM ARENA =================
    const cityEnv = createCityChaseEnvironment(textures);
    cityEnv.group.visible = false;
    scene.add(cityEnv.group);

    // Contact shadow plane directly under hero vehicle
    const shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 1.05),
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.set(0.62, 0.008, 0);
    scene.add(shadowDisc);

    // Soft wispy 2-stroke exhaust smoke puffs (using radial gradient texture)
    const smokeCount = 18;
    const smokeGeo = new THREE.PlaneGeometry(0.18, 0.18);
    const smokePool: Array<{ mesh: THREE.Mesh; life: number; vx: number; vy: number; vz: number }> = [];
    const smokeGroup = new THREE.Group();
    for (let i = 0; i < smokeCount; i++) {
      const m = new THREE.Mesh(
        smokeGeo,
        new THREE.MeshBasicMaterial({
          color: '#e2e8f0',
          map: textures.contactShadow,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      m.visible = false;
      smokeGroup.add(m);
      smokePool.push({ mesh: m, life: 0, vx: 0, vy: 0, vz: 0 });
    }
    scene.add(smokeGroup);
    let smokeSpawnTimer = 0;

    // Metal scrape sparks for Kennzeichen-Schleifer during steep wheelies
    const sparkCount = 22;
    const sparkGeo = new THREE.BoxGeometry(0.06, 0.018, 0.018);
    const sparkPool: Array<{ mesh: THREE.Mesh; life: number; vx: number; vy: number; vz: number }> = [];
    const sparkGroup = new THREE.Group();
    for (let i = 0; i < sparkCount; i++) {
      const m = new THREE.Mesh(
        sparkGeo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#fde047' : '#fb923c',
          transparent: true,
          opacity: 0,
        })
      );
      m.visible = false;
      sparkGroup.add(m);
      sparkPool.push({ mesh: m, life: 0, vx: 0, vy: 0, vz: 0 });
    }
    scene.add(sparkGroup);
    let sparkSpawnTimer = 0;

    // Build initial hero vehicle
    let vehicleRig: BuiltVehicleRig = buildVehicleRig(
      setupRef.current,
      textures,
      xrayModeRef.current,
      plateConfigRef.current,
      loadedModelsRef.current.scooter,
      loadedModelsRef.current.exhaust
    );
    scene.add(vehicleRig.root);

    const rebuildVehicle = () => {
      scene.remove(vehicleRig.root);
      vehicleRig.dispose();
      vehicleRig = buildVehicleRig(
        setupRef.current,
        textures,
        xrayModeRef.current,
        plateConfigRef.current,
        loadedModelsRef.current.scooter,
        loadedModelsRef.current.exhaust
      );
      scene.add(vehicleRig.root);
      requestRender();
    };
    rebuildVehicleRef.current = rebuildVehicle;

    // Camera transition state
    const desiredCamPos = new THREE.Vector3(2.55, 1.32, 3.25);
    const desiredTarget = new THREE.Vector3(0.58, 0.28, 0);
    let camTransitionActive = false;

    const getPresetPose = (preset: CameraPreset): { pos: THREE.Vector3; target: THREE.Vector3 } => {
      switch (preset) {
        case 'engine':
          return { pos: new THREE.Vector3(0.75, 0.92, 2.35), target: new THREE.Vector3(0.42, 0.28, 0) };
        case 'exhaust':
          return { pos: new THREE.Vector3(-0.95, 0.65, 2.15), target: new THREE.Vector3(0.12, 0.26, 0.14) };
        case 'rear':
          return { pos: new THREE.Vector3(-2.35, 1.05, 1.05), target: new THREE.Vector3(0.35, 0.34, 0) };
        case 'cockpit':
          return { pos: new THREE.Vector3(0.1, 1.32, 0), target: new THREE.Vector3(1.85, 0.78, 0) };
        case 'chase':
          return { pos: new THREE.Vector3(-2.9, 1.38, 0.85), target: new THREE.Vector3(1.65, 0.58, 0) };
        case 'hero':
        default:
          return { pos: new THREE.Vector3(2.55, 1.32, 3.25), target: new THREE.Vector3(0.58, 0.28, 0) };
      }
    };

    const triggerCameraPreset = (preset: CameraPreset) => {
      const p = getPresetPose(preset);
      desiredCamPos.copy(p.pos);
      desiredTarget.copy(p.target);
      camTransitionActive = true;
      requestRender();
    };
    triggerCameraPresetRef.current = triggerCameraPreset;

    controls.addEventListener('start', () => {
      camTransitionActive = false;
    });
    controls.addEventListener('change', () => {
      if (viewModeRef.current !== 'drive') requestRender();
    });

    // Resize observer
    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    // Dual rendering loop strategy: smooth rAF on GPUs, afterDraw()-paced on software WebGL
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      let polls = 0;
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        polls += 1;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED && polls < 8) {
          frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 45);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    let wasDrive = false;
    let prevDriveMode: DriveMode = driveModeRef.current;
    let prevDriveLateralM = 0;
    let userOrbitingChaseUntil = 0;

    controls.addEventListener('start', () => {
      if (viewModeRef.current === 'drive' && driveModeRef.current === 'chase') {
        userOrbitingChaseUntil = performance.now() + 2600;
      }
    });

    const _tipWorld = new THREE.Vector3();
    const _scrapeWorld = new THREE.Vector3();

    function updateScene(dt: number) {
      const mode = viewModeRef.current;
      const dMode = driveModeRef.current;
      const sim = simStateRef.current;
      const isDrive = mode === 'drive';
      const isChaseDrive = isDrive && dMode === 'chase';
      const isDyno = mode === 'dyno';

      garageGroup.visible = mode === 'garage' || mode === 'tuning';
      dynoGroup.visible = isDyno;
      trackGroup.visible = isDrive && !isChaseDrive;
      cityEnv.group.visible = isChaseDrive;
      controls.enabled = true;

      if (isDrive) {
        scene.background = new THREE.Color('#131b26');
        scene.fog = new THREE.Fog('#131b26', isChaseDrive ? 32 : 24, isChaseDrive ? 155 : 120);
        controls.maxDistance = isChaseDrive ? 13 : 9.5;
        controls.minDistance = 1.15;
        if (!wasDrive || prevDriveMode !== dMode) {
          wasDrive = true;
          prevDriveMode = dMode;
          prevDriveLateralM = sim.lateralM;
          const isPortrait = camera.aspect < 0.85;
          if (isChaseDrive) {
            const back = isPortrait ? 5.2 : 4.2;
            const fwd = new THREE.Vector3(Math.cos(sim.worldHeadingRad), 0, -Math.sin(sim.worldHeadingRad));
            controls.target.set(
              sim.worldX + fwd.x * 1.4,
              0.68,
              sim.worldZ + fwd.z * 1.4
            );
            camera.position.set(
              sim.worldX - fwd.x * back,
              isPortrait ? 2.15 : 1.78,
              sim.worldZ - fwd.z * back
            );
          } else {
            const backDist = isPortrait ? 4.5 : 3.35;
            const sideOffset = isPortrait ? 0.3 : 0.72;
            controls.target.set(0.85, 0.52, sim.lateralM);
            camera.position.set(-backDist, isPortrait ? 1.62 : 1.48, sim.lateralM + sideOffset);
          }
          camera.fov = isChaseDrive ? 48 : 44;
          camera.updateProjectionMatrix();
          controls.update();
          camTransitionActive = false;
        }
      } else {
        scene.background = new THREE.Color('#101319');
        scene.fog = new THREE.Fog('#101319', 14, 72);
        controls.maxDistance = 6.8;
        controls.minDistance = 1.05;
        if (wasDrive) {
          wasDrive = false;
          const pose = getPresetPose(cameraPresetRef.current);
          desiredCamPos.copy(pose.pos);
          desiredTarget.copy(pose.target);
          camTransitionActive = true;
        }
      }

      // Smooth camera transition (Garage / Tuning / Dyno presets)
      if (camTransitionActive && !isDrive) {
        const k = 1 - Math.exp(-7 * dt);
        camera.position.lerp(desiredCamPos, k);
        controls.target.lerp(desiredTarget, k);
        if (camera.position.distanceTo(desiredCamPos) < 0.015) {
          camTransitionActive = false;
        }
      }

      if (isChaseDrive) {
        vehicleRig.root.position.set(sim.worldX, sim.crashRollRad * 0.14, sim.worldZ);
        vehicleRig.root.rotation.y = sim.worldHeadingRad;
        vehicleRig.root.rotation.x = sim.crashRollRad + (sim.crashed ? 0 : sim.leanAngleRad);
        vehicleRig.pitchPivot.rotation.z = sim.wheelieAngleRad;
        vehicleRig.steeringPivot.rotation.y = THREE.MathUtils.clamp(-sim.leanAngleRad * 0.65, -0.35, 0.35);
        vehicleRig.frontWheelSpin.rotation.z = -sim.wheelRotationRad;
        vehicleRig.rearWheelSpin.rotation.z = -sim.wheelRotationRad;

        const crankSpinStep = (sim.rpm / 60) * dt * 0.45;
        if (vehicleRig.crankSpin) vehicleRig.crankSpin.rotation.z -= crankSpinStep;
        if (vehicleRig.variatorSpin) vehicleRig.variatorSpin.rotation.z -= crankSpinStep;
        if (vehicleRig.clutchSpin) vehicleRig.clutchSpin.rotation.z -= sim.wheelRotationRad * 0.4;

        shadowDisc.position.set(
          sim.worldX + Math.cos(sim.worldHeadingRad) * 0.62,
          0.008,
          sim.worldZ - Math.sin(sim.worldHeadingRad) * 0.62
        );
        shadowDisc.rotation.z = sim.worldHeadingRad;
        shadowDisc.scale.set(1 - sim.wheelieAngleRad * 0.22, 1, 1);

        const speedKmh = sim.speedMs * 3.6;
        const targetFov = 48 + Math.min(18, speedKmh * 0.11);
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();

        // Smooth behind-the-bike chase camera unless user is dragging camera freely
        if (performance.now() > userOrbitingChaseUntil) {
          const isPortrait = camera.aspect < 0.85;
          const followDist = isPortrait ? 5.2 : 4.25;
          const followH = isPortrait ? 2.15 : 1.76;
          const fwdX = Math.cos(sim.worldHeadingRad);
          const fwdZ = -Math.sin(sim.worldHeadingRad);
          const desiredCamX = sim.worldX - fwdX * followDist;
          const desiredCamZ = sim.worldZ - fwdZ * followDist;
          const camFollowK = 1 - Math.exp(-6.5 * dt);
          camera.position.x += (desiredCamX - camera.position.x) * camFollowK;
          camera.position.y += (followH - camera.position.y) * camFollowK;
          camera.position.z += (desiredCamZ - camera.position.z) * camFollowK;
          controls.target.set(
            sim.worldX + fwdX * 1.4,
            0.68 + sim.wheelieAngleRad * 0.22,
            sim.worldZ + fwdZ * 1.4
          );
        }
        controls.update();
      } else if (isDrive) {
        // Dynamic road texture scrolling tied directly to exact vehicle distance!
        textures.asphaltMap.offset.y = -(sim.distanceM * 0.14);
        textures.asphaltBump.offset.y = -(sim.distanceM * 0.14);
        updateTrackProps(sim.distanceM);

        // Lateral steering & wheelie pitch directly around rear tire contact patch!
        vehicleRig.root.position.set(0, sim.crashRollRad * 0.14, sim.lateralM);
        vehicleRig.root.rotation.y = sim.headingRad * 0.45;
        vehicleRig.root.rotation.x = sim.crashRollRad + (sim.crashed ? 0 : sim.leanAngleRad * 0.5);
        vehicleRig.pitchPivot.rotation.z = sim.wheelieAngleRad;
        vehicleRig.steeringPivot.rotation.y = 0;
        vehicleRig.frontWheelSpin.rotation.z = -sim.wheelRotationRad;
        vehicleRig.rearWheelSpin.rotation.z = -sim.wheelRotationRad;

        // Spin crank/variator/clutch visually with RPM
        const crankSpinStep = (sim.rpm / 60) * dt * 0.45;
        if (vehicleRig.crankSpin) vehicleRig.crankSpin.rotation.z -= crankSpinStep;
        if (vehicleRig.variatorSpin) vehicleRig.variatorSpin.rotation.z -= crankSpinStep;
        if (vehicleRig.clutchSpin) vehicleRig.clutchSpin.rotation.z -= sim.wheelRotationRad * 0.4;

        shadowDisc.position.set(0.62, 0.008, sim.lateralM);
        shadowDisc.rotation.z = 0;
        shadowDisc.scale.set(1 - sim.wheelieAngleRad * 0.22, 1, 1);

        // Subtle speed FOV sensation without hijacking the user's free camera angle
        const speedKmh = sim.speedMs * 3.6;
        const targetFov = 44 + Math.min(16, speedKmh * 0.1);
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();

        // Shift camera & orbit target by exact same lateral delta so orbiting never fights back
        const dz = sim.lateralM - prevDriveLateralM;
        prevDriveLateralM = sim.lateralM;
        if (Math.abs(dz) > 0.0001) {
          camera.position.z += dz;
          controls.target.z += dz;
        }
        // Gentle vertical target tracking during wheelies
        const desiredY = 0.52 + sim.wheelieAngleRad * 0.22;
        controls.target.y += (desiredY - controls.target.y) * (1 - Math.exp(-6 * dt));
        controls.update();
      } else if (isDyno) {
        vehicleRig.root.position.set(0, 0, 0);
        vehicleRig.root.rotation.y = 0;
        vehicleRig.root.rotation.x = 0;
        vehicleRig.pitchPivot.rotation.z = 0;
        vehicleRig.steeringPivot.rotation.y = 0;
        shadowDisc.position.set(0.62, 0.008, 0);
        shadowDisc.rotation.z = 0;
        shadowDisc.scale.set(1, 1, 1);

        const dynoSpeed = dynoActiveRef.current ? dynoSpeedMsRef.current : 0;
        const dynoRpm = dynoActiveRef.current ? dynoRpmRef.current : 1700;
        const rollDelta = (dynoSpeed / 0.145) * dt;
        rollerFront.rotation.z += rollDelta;
        rollerRear.rotation.z += rollDelta;
        vehicleRig.rearWheelSpin.rotation.z -= (dynoSpeed / 0.255) * dt;
        vehicleRig.frontWheelSpin.rotation.z = 0;
        if (vehicleRig.crankSpin) vehicleRig.crankSpin.rotation.z -= (dynoRpm / 60) * dt * 0.35;
        if (vehicleRig.variatorSpin) vehicleRig.variatorSpin.rotation.z -= (dynoRpm / 60) * dt * 0.35;
        if (vehicleRig.clutchSpin) vehicleRig.clutchSpin.rotation.z -= (dynoSpeed / 0.255) * dt * 0.3;

        if (camera.fov !== 40) {
          camera.fov += (40 - camera.fov) * (1 - Math.exp(-6 * dt));
          camera.updateProjectionMatrix();
        }
        controls.update();
      } else {
        // Garage / Tuning studio idle state
        vehicleRig.root.position.set(0, 0, 0);
        vehicleRig.root.rotation.y = 0;
        vehicleRig.root.rotation.x = 0;
        vehicleRig.pitchPivot.rotation.z = 0;
        vehicleRig.steeringPivot.rotation.y = 0;
        vehicleRig.frontWheelSpin.rotation.z = 0;
        vehicleRig.rearWheelSpin.rotation.z = 0;
        shadowDisc.position.set(0.62, 0.008, 0);
        shadowDisc.rotation.z = 0;
        shadowDisc.scale.set(1, 1, 1);

        if (camera.fov !== 40) {
          camera.fov += (40 - camera.fov) * (1 - Math.exp(-6 * dt));
          camera.updateProjectionMatrix();
        }
        controls.update();
      }

      // 2-stroke exhaust smoke puffs during driving or dyno run
      const activeThrottle = isDrive ? sim.throttleSmooth : dynoActiveRef.current ? 1.0 : 0.0;
      const emitRate = activeThrottle > 0.15 ? 0.055 : 0.35;
      smokeSpawnTimer += dt;
      if ((isDrive || isDyno) && smokeSpawnTimer >= emitRate) {
        smokeSpawnTimer = 0;
        const slot = smokePool.find((p) => p.life <= 0);
        if (slot) {
          _tipWorld.copy(vehicleRig.exhaustTipWorldLocal);
          vehicleRig.pitchPivot.localToWorld(_tipWorld);
          slot.mesh.position.copy(_tipWorld);
          slot.mesh.scale.setScalar(0.55 + activeThrottle * 0.45);
          slot.life = 0.75;
          const h = isChaseDrive ? sim.worldHeadingRad : 0;
          slot.vx = -Math.cos(h) * (isDrive ? 2.2 + sim.speedMs * 0.14 : 1.2);
          slot.vy = 0.4 + activeThrottle * 0.3;
          slot.vz = Math.sin(h) * (isDrive ? 2.2 + sim.speedMs * 0.14 : 0) + (Math.random() - 0.5) * 0.25;
          slot.mesh.visible = true;
        }
      }
      for (const p of smokePool) {
        if (p.life > 0) {
          p.life -= dt;
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          p.mesh.quaternion.copy(camera.quaternion);
          p.mesh.scale.addScalar(dt * 1.6);
          const mat = p.mesh.material as THREE.MeshBasicMaterial;
          mat.opacity = Math.max(0, p.life * 0.26);
          if (p.life <= 0) p.mesh.visible = false;
        }
      }

      // Kennzeichen-Schleifer wheelie grind sparks when rear plate grazes road
      sparkSpawnTimer += dt;
      const scraping =
        isDrive &&
        !sim.crashed &&
        vehicleRig.plateTipLocal !== null &&
        sim.wheelieAngleRad >= 0.42 &&
        sim.speedMs > 2.5;
      if (scraping && sparkSpawnTimer >= 0.032) {
        sparkSpawnTimer = 0;
        const slot = sparkPool.find((sp) => sp.life <= 0);
        if (slot && vehicleRig.plateTipLocal) {
          _scrapeWorld.copy(vehicleRig.plateTipLocal);
          vehicleRig.pitchPivot.localToWorld(_scrapeWorld);
          slot.mesh.position.set(_scrapeWorld.x, Math.max(0.03, _scrapeWorld.y), _scrapeWorld.z);
          slot.life = 0.36;
          const h = isChaseDrive ? sim.worldHeadingRad : 0;
          const backSpeed = 3.5 + sim.speedMs * 0.35;
          slot.vx = -Math.cos(h) * backSpeed + (Math.random() - 0.5) * 1.5;
          slot.vy = 1.4 + Math.random() * 1.6;
          slot.vz = Math.sin(h) * backSpeed + (Math.random() - 0.5) * 1.5;
          slot.mesh.visible = true;
        }
      }
      for (const sp of sparkPool) {
        if (sp.life > 0) {
          sp.life -= dt;
          sp.vy -= 9.8 * dt;
          sp.mesh.position.x += sp.vx * dt;
          sp.mesh.position.y = Math.max(0.015, sp.mesh.position.y + sp.vy * dt);
          sp.mesh.position.z += sp.vz * dt;
          sp.mesh.rotation.y += dt * 12;
          const mat = sp.mesh.material as THREE.MeshBasicMaterial;
          mat.opacity = Math.max(0, sp.life * 2.8);
          if (sp.life <= 0) sp.mesh.visible = false;
        }
      }
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        renderDirty = false;
        updateScene(dt);
        renderer.render(scene, camera);

        const continuous =
          viewModeRef.current === 'drive' ||
          (viewModeRef.current === 'dyno' && dynoActiveRef.current) ||
          camTransitionActive;

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || continuous)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }
    requestRenderRef.current = requestRender;

    // Initial render
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();
      vehicleRig.dispose();
      cityEnv.dispose();
      textures.dispose();
      envTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Load any saved custom 3D GLB scooter/exhaust models whenever selection or version changes
  useEffect(() => {
    let cancelled = false;
    const loadModels = async () => {
      const [scooterStored, exhaustStored] = await Promise.all([
        loadCustomModel(makeModelSlotKey('scooter', setup.vehicleId)),
        loadCustomModel(makeModelSlotKey('exhaust', setup.parts.exhaust)),
      ]);
      const [scooterGroup, exhaustGroup] = await Promise.all([
        scooterStored ? parseGlbFromBytes(scooterStored.bytes).catch(() => null) : Promise.resolve(null),
        exhaustStored ? parseGlbFromBytes(exhaustStored.bytes).catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      loadedModelsRef.current = { scooter: scooterGroup, exhaust: exhaustGroup };
      rebuildVehicleRef.current?.();
    };
    void loadModels();
    return () => {
      cancelled = true;
    };
  }, [setup.vehicleId, setup.parts.exhaust, customModelsVersion]);

  // Rebuild 3D vehicle whenever setup, plateConfig, or X-Ray mode changes (without tearing down WebGL!)
  useEffect(() => {
    rebuildVehicleRef.current?.();
  }, [setup, xrayMode, plateConfig]);

  // Smooth camera transition when switching view mode or camera preset
  useEffect(() => {
    if (viewMode === 'dyno') {
      triggerCameraPresetRef.current?.('hero');
    } else if (viewMode === 'garage' || viewMode === 'tuning') {
      triggerCameraPresetRef.current?.(cameraPreset);
    }
    requestRenderRef.current?.();
  }, [viewMode, driveMode, cameraPreset, dynoActive]);

  return (
    <div
      ref={mountRef}
      data-testid="scooter-3d-viewport"
      className="fixed inset-0 w-full h-full z-0"
      aria-label="Interaktive 3D-Garage und Fahrsimulation"
    />
  );
};
