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
import { createOpenWorldEnvironment } from './openWorldEnv';
import { createProceduralTextures, ProceduralTextureSet } from './proceduralTextures';
import { buildVehicleRig, BuiltVehicleRig } from './vehicleBuilder';
import { createTuningWorkshopEnvironment } from './workshopEnv';

export type OnlineRaceCameraMode = 'behind' | 'side';

export interface OpenWorldPlayerSnapshot {
  uid: string;
  username: string;
  vehicleLabel: string;
  powerHp: number;
  setup: TuningSetup;
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
  wheelieRad: number;
  leanRad: number;
}

export interface OpenWorldVisualState {
  active: boolean;
  players: OpenWorldPlayerSnapshot[];
}

export interface OnlineRaceVisualState {
  active: boolean;
  opponentSetup: TuningSetup | null;
  ownDistanceM: number;
  opponentDistanceM: number;
  opponentSpeedMs: number;
  opponentWheelieRad: number;
  trackDistanceM: number;
  treeStage: 'wait' | 'red1' | 'red2' | 'yellow' | 'green';
  status: 'countdown' | 'racing' | 'finished';
  ownFalseStart: boolean;
  opponentFalseStart: boolean;
  cameraMode: OnlineRaceCameraMode;
}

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
  onlineRaceActive?: boolean;
  onlineRaceRef?: React.MutableRefObject<OnlineRaceVisualState | null>;
  openWorldActive?: boolean;
  openWorldRef?: React.MutableRefObject<OpenWorldVisualState | null>;
}

function makePlayerLabelTexture(username: string, powerHp: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 88;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 320, 88);
    ctx.fillStyle = 'rgba(9, 7, 15, 0.86)';
    ctx.beginPath();
    ctx.roundRect(10, 10, 300, 68, 18);
    ctx.fill();
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = username.length > 14 ? `${username.slice(0, 13)}…` : username;
    ctx.fillText(`@${label}`, 160, 34);

    ctx.fillStyle = '#c084fc';
    ctx.font = '700 18px sans-serif';
    ctx.fillText(`${powerHp.toFixed(1)} PS`, 160, 60);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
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
  onlineRaceActive = false,
  onlineRaceRef,
  openWorldActive = false,
  openWorldRef,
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
      280
    );
    camera.position.set(2.55, 1.32, 3.25);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 1.05;
    controls.maxDistance = 5.2;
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

    // ================= ENVIRONMENT 1: PRO TUNING WORKSHOP =================
    const workshopEnv = createTuningWorkshopEnvironment(
      textures,
      renderer.capabilities.getMaxAnisotropy()
    );
    scene.add(workshopEnv.group);

    // ================= ENVIRONMENT 2: DYNO BAY (PRÜFSTAND) =================
    const dynoGroup = new THREE.Group();
    const dynoDeck = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.014, 1.35),
      new THREE.MeshStandardMaterial({ color: '#222732', roughness: 0.55, metalness: 0.48 })
    );
    dynoDeck.position.set(0.65, 0.008, 0);
    dynoDeck.receiveShadow = true;
    dynoGroup.add(dynoDeck);

    // Dark recessed roller pit surround
    const rollerPit = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.008, 0.98),
      new THREE.MeshStandardMaterial({ color: '#0c0f15', roughness: 0.8, metalness: 0.3 })
    );
    rollerPit.position.set(0, 0.013, 0);
    dynoGroup.add(rollerPit);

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
    rollerFront.position.set(0.14, -0.125, 0);
    const rollerRear = new THREE.Mesh(rollerGeo, rollerMat);
    rollerRear.position.set(-0.14, -0.125, 0);
    dynoGroup.add(rollerFront, rollerRear);

    // Side safety rails & front wheel chock
    const railMat = new THREE.MeshStandardMaterial({ color: '#f97316', metalness: 0.5, roughness: 0.35 });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.04, 0.05), railMat);
      rail.position.set(0.65, 0.032, side * 0.65);
      dynoGroup.add(rail);
    }
    const chock = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.24, 0.28),
      new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.7, roughness: 0.4 })
    );
    chock.position.set(1.56, 0.13, 0);
    dynoGroup.add(chock);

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

    // ================= 3D ONLINE DRAG RACE PROPS (START TREE + FINISH ARCH + LANES) =================
    const makeBannerTexture = (
      label: string,
      accentColor: string,
      bgHex: string,
      checkered = false
    ): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 128;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, 512, 128);
        if (checkered) {
          const sq = 22;
          for (let y = 0; y < 128; y += sq) {
            for (let x = 0; x < 64; x += sq) {
              ctx.fillStyle = ((x / sq + y / sq) | 0) % 2 === 0 ? '#f8fafc' : '#0b0e14';
              ctx.fillRect(x, y, sq, sq);
              ctx.fillRect(512 - 64 + x, y, sq, sq);
            }
          }
        }
        ctx.fillStyle = accentColor;
        ctx.fillRect(0, 0, 512, 10);
        ctx.fillRect(0, 118, 512, 10);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 58px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 256, 66);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    const makeCheckerStripTexture = (cols: number, rows: number): THREE.CanvasTexture => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 512;
      const ctx = c.getContext('2d');
      if (ctx) {
        const cw = c.width / cols;
        const ch = c.height / rows;
        for (let r = 0; r < rows; r++) {
          for (let col = 0; col < cols; col++) {
            ctx.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#0b0e14';
            ctx.fillRect(col * cw, r * ch, cw, ch);
          }
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    const dragRacePropsGroup = new THREE.Group();
    const raceSteelMat = new THREE.MeshStandardMaterial({
      color: '#202634',
      metalness: 0.78,
      roughness: 0.34,
    });
    const raceLineMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.85,
      metalness: 0.05,
    });
    const raceNeonPurpleMat = new THREE.MeshStandardMaterial({
      color: '#a855f7',
      emissive: '#9333ea',
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });

    // Outer painted lane boundary lines
    for (const zEdge of [-3.15, 3.15]) {
      const edgeLine = new THREE.Mesh(new THREE.BoxGeometry(220, 0.008, 0.12), raceLineMat);
      edgeLine.position.set(80, 0.006, zEdge);
      dragRacePropsGroup.add(edgeLine);
    }

    // Center dashed lane divider (scrolls smoothly with ownDistanceM)
    const dashCount = 34;
    const dashGeo = new THREE.BoxGeometry(2.1, 0.008, 0.12);
    const dashInst = new THREE.InstancedMesh(dashGeo, raceLineMat, dashCount);
    dashInst.frustumCulled = false;
    dragRacePropsGroup.add(dashInst);
    const updateRaceLaneDashes = (distanceM: number) => {
      const span = dashCount * 6;
      for (let i = 0; i < dashCount; i++) {
        const base = ((i * 6) - distanceM) % span;
        const x = base < -18 ? base + span : base;
        dummy.position.set(x, 0.006, 0);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        dashInst.setMatrixAt(i, dummy.matrix);
      }
      dashInst.instanceMatrix.needsUpdate = true;
    };
    updateRaceLaneDashes(0);

    // 3D Start Gantry + Christmas Tree
    const startGantryGroup = new THREE.Group();
    const startLineStrip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.012, 6.3), raceLineMat);
    startLineStrip.position.set(-0.6, 0.009, 0);
    startGantryGroup.add(startLineStrip);

    // Subtle glowing lane boxes behind start line
    const lane1Accent = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.007, 0.08),
      new THREE.MeshBasicMaterial({ color: '#a855f7' })
    );
    lane1Accent.position.set(-1.6, 0.007, -2.5);
    const lane1AccentR = lane1Accent.clone();
    lane1AccentR.position.z = -0.8;
    const lane2Accent = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.007, 0.08),
      new THREE.MeshBasicMaterial({ color: '#22d3ee' })
    );
    lane2Accent.position.set(-1.6, 0.007, 0.8);
    const lane2AccentR = lane2Accent.clone();
    lane2AccentR.position.z = 2.5;
    startGantryGroup.add(lane1Accent, lane1AccentR, lane2Accent, lane2AccentR);

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.4, 0.32), raceSteelMat);
      col.position.set(0.9, 2.2, side * 4.15);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.2, 0.68), raceSteelMat);
      base.position.set(0.9, 0.1, side * 4.15);
      startGantryGroup.add(col, base);
    }
    const startBeam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.56, 8.8), raceSteelMat);
    startBeam.position.set(0.9, 4.3, 0);
    startGantryGroup.add(startBeam);

    const startBannerTex = makeBannerTexture('START', '#f97316', '#0f1219');
    const startBannerMat = new THREE.MeshBasicMaterial({ map: startBannerTex });
    const startBanner = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 1.1), startBannerMat);
    startBanner.position.set(0.68, 4.3, 0);
    startBanner.rotation.y = -Math.PI / 2;
    startGantryGroup.add(startBanner);

    // Overhead beam accent strips
    const startAccentTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 8.6), raceNeonPurpleMat);
    startAccentTop.position.set(0.69, 4.62, 0);
    startGantryGroup.add(startAccentTop);

    // Central 3D Christmas Tree standing between both lanes (z = 0)
    const treePost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.45, 0.14), raceSteelMat);
    treePost.position.set(2.25, 1.225, 0);
    const treeHousing = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 1.48, 0.42),
      new THREE.MeshStandardMaterial({ color: '#0f1117', metalness: 0.55, roughness: 0.4 })
    );
    treeHousing.position.set(2.25, 1.85, 0);
    startGantryGroup.add(treePost, treeHousing);

    const makeTreeLampMat = (hex: string) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.06,
        roughness: 0.2,
        metalness: 0.1,
      });

    const lampRed1Mat = makeTreeLampMat('#f43f5e');
    const lampRed2Mat = makeTreeLampMat('#f43f5e');
    const lampYellowMat = makeTreeLampMat('#fbbf24');
    const lampGreenMat = makeTreeLampMat('#34d399');
    const treeLampGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.34, 18);
    treeLampGeo.rotateZ(Math.PI / 2);

    const lampEntries: Array<{ y: number; mat: THREE.MeshStandardMaterial }> = [
      { y: 2.34, mat: lampRed1Mat },
      { y: 2.02, mat: lampRed2Mat },
      { y: 1.7, mat: lampYellowMat },
      { y: 1.38, mat: lampGreenMat },
    ];
    for (const entry of lampEntries) {
      const bulb = new THREE.Mesh(treeLampGeo, entry.mat);
      bulb.position.set(2.22, entry.y, 0);
      startGantryGroup.add(bulb);
    }

    const treeGlowLight = new THREE.PointLight('#f43f5e', 0, 12, 2);
    treeGlowLight.position.set(1.5, 1.85, 0);
    startGantryGroup.add(treeGlowLight);

    dragRacePropsGroup.add(startGantryGroup);

    // 3D Finish Line Arch & Checkered Strip
    const finishArchGroup = new THREE.Group();
    const checkerStripTex = makeCheckerStripTexture(3, 18);
    const finishStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 6.3),
      new THREE.MeshBasicMaterial({ map: checkerStripTex })
    );
    finishStrip.rotation.x = -Math.PI / 2;
    finishStrip.position.set(0, 0.011, 0);
    finishArchGroup.add(finishStrip);

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.36, 4.9, 0.36), raceSteelMat);
      col.position.set(0, 2.45, side * 4.3);
      const colTrim = new THREE.Mesh(new THREE.BoxGeometry(0.08, 4.8, 0.08), raceNeonPurpleMat);
      colTrim.position.set(-0.2, 2.4, side * 4.15);
      finishArchGroup.add(col, colTrim);
    }
    const finishBeam = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.72, 9.1), raceSteelMat);
    finishBeam.position.set(0, 4.75, 0);
    finishArchGroup.add(finishBeam);

    const finishBannerTex = makeBannerTexture('ZIEL', '#a855f7', '#0d0917', true);
    const finishBannerMat = new THREE.MeshBasicMaterial({ map: finishBannerTex });
    const finishBanner = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.32), finishBannerMat);
    finishBanner.position.set(-0.25, 4.75, 0);
    finishBanner.rotation.y = -Math.PI / 2;
    finishArchGroup.add(finishBanner);

    const finishAccent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 9.0), raceNeonPurpleMat);
    finishAccent.position.set(-0.24, 5.14, 0);
    finishArchGroup.add(finishAccent);

    dragRacePropsGroup.add(finishArchGroup);
    dragRacePropsGroup.visible = false;
    scene.add(dragRacePropsGroup);

    // ================= ENVIRONMENT 4: 3D CITY FREE-ROAM ARENA =================
    const cityEnv = createCityChaseEnvironment(textures);
    cityEnv.group.visible = false;
    scene.add(cityEnv.group);

    // ================= ENVIRONMENT 5: 3D ONLINE OPEN WORLD =================
    const openWorldEnv = createOpenWorldEnvironment(textures);
    openWorldEnv.group.visible = false;
    scene.add(openWorldEnv.group);

    interface RemoteRigEntry {
      rig: BuiltVehicleRig;
      shadow: THREE.Mesh;
      label: THREE.Sprite;
      labelTex: THREE.CanvasTexture;
      setupKey: string;
      labelKey: string;
      x: number;
      z: number;
      headingRad: number;
      wheelieRad: number;
      leanRad: number;
      wheelRad: number;
    }
    const remoteRigsMap = new Map<string, RemoteRigEntry>();
    const remoteShadowGeo = new THREE.PlaneGeometry(2.3, 1.05);
    const remoteShadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    });
    const disposeRemoteEntry = (entry: RemoteRigEntry) => {
      scene.remove(entry.rig.root);
      scene.remove(entry.shadow);
      scene.remove(entry.label);
      entry.rig.dispose();
      entry.labelTex.dispose();
      (entry.label.material as THREE.SpriteMaterial).dispose();
    };
    const clearAllRemoteRigs = () => {
      remoteRigsMap.forEach((entry) => disposeRemoteEntry(entry));
      remoteRigsMap.clear();
    };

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

    // Contact shadow plane directly under opponent scooter during 3D online drag race
    const opponentShadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 1.05),
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      })
    );
    opponentShadowDisc.rotation.x = -Math.PI / 2;
    opponentShadowDisc.position.set(0.62, 0.008, 1.65);
    opponentShadowDisc.visible = false;
    scene.add(opponentShadowDisc);

    // Opponent 3D vehicle rig (created lazily when online race starts)
    let opponentRig: BuiltVehicleRig | null = null;
    let opponentSetupKey = '';
    let opponentWheelRad = 0;

    const clearOpponentRig = () => {
      if (opponentRig) {
        scene.remove(opponentRig.root);
        opponentRig.dispose();
        opponentRig = null;
        opponentSetupKey = '';
      }
      opponentShadowDisc.visible = false;
    };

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
      if (
        viewModeRef.current !== 'drive' &&
        !onlineRaceRef?.current?.active &&
        !openWorldRef?.current?.active
      ) {
        requestRender();
      }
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
    let wasOnlineRace = false;
    let wasOpenWorld = false;
    let prevOnlineCamMode: OnlineRaceCameraMode = 'behind';
    let prevDriveMode: DriveMode = driveModeRef.current;
    let prevDriveLateralM = 0;
    let userOrbitingChaseUntil = 0;

    controls.addEventListener('start', () => {
      if ((viewModeRef.current === 'drive' && driveModeRef.current === 'chase') || openWorldRef?.current?.active) {
        userOrbitingChaseUntil = performance.now() + 2600;
      }
    });

    const _tipWorld = new THREE.Vector3();
    const _scrapeWorld = new THREE.Vector3();

    function updateScene(dt: number) {
      const mode = viewModeRef.current;
      const dMode = driveModeRef.current;
      const sim = simStateRef.current;
      const online = onlineRaceRef?.current ?? null;
      const isOnlineRace = Boolean(online?.active);
      const openWorld = openWorldRef?.current ?? null;
      const isOpenWorld = !isOnlineRace && Boolean(openWorld?.active);
      const isDrive = !isOnlineRace && !isOpenWorld && mode === 'drive';
      const isChaseDrive = isDrive && dMode === 'chase';
      const isDyno = !isOnlineRace && !isOpenWorld && mode === 'dyno';

      workshopEnv.group.visible = !isOnlineRace && !isOpenWorld && (mode === 'garage' || mode === 'tuning' || isDyno);
      workshopEnv.turntableGroup.visible = !isOnlineRace && !isOpenWorld && (mode === 'garage' || mode === 'tuning');
      dynoGroup.visible = isDyno;
      trackGroup.visible = isOnlineRace || (isDrive && !isChaseDrive);
      dragRacePropsGroup.visible = isOnlineRace;
      cityEnv.group.visible = isChaseDrive;
      openWorldEnv.group.visible = isOpenWorld;
      controls.enabled = true;

      if (isOpenWorld && openWorld) {
        if (wasOnlineRace) {
          wasOnlineRace = false;
          clearOpponentRig();
        }
        scene.background = new THREE.Color('#0c0a14');
        scene.fog = new THREE.Fog('#0c0a14', 42, 225);
        controls.maxDistance = 14;
        controls.minDistance = 1.6;
        openWorldEnv.update(performance.now() * 0.001);

        const isPortrait = camera.aspect < 0.85;
        if (!wasOpenWorld) {
          wasOpenWorld = true;
          wasDrive = false;
          const back = isPortrait ? 5.6 : 4.55;
          const fwdX = Math.cos(sim.worldHeadingRad);
          const fwdZ = -Math.sin(sim.worldHeadingRad);
          controls.target.set(sim.worldX + fwdX * 1.4, 0.72, sim.worldZ + fwdZ * 1.4);
          camera.position.set(sim.worldX - fwdX * back, isPortrait ? 2.3 : 1.9, sim.worldZ - fwdZ * back);
          camera.fov = isPortrait ? 52 : 48;
          camera.updateProjectionMatrix();
          controls.update();
          camTransitionActive = false;
        }

        // Dynamic suspension load transfer (fork dive / shock squat) & 2-stroke idle vibration
        const suspPitch = (sim.shockSquatM ?? 0) * 0.45 - (sim.forkCompressionM ?? 0) * 0.55;
        const effPitch = sim.wheelieAngleRad + (sim.wheelieAngleRad < 0.05 ? suspPitch : 0);
        const engineVibe =
          sim.rpm > 500
            ? Math.sin((sim.rpm / 60) * Math.PI * 2 * (sim.timeS || performance.now() * 0.001)) *
              (sim.speedMs < 0.5 ? 0.00085 : 0.00035)
            : 0;

        // Player scooter in Open World
        vehicleRig.root.position.set(sim.worldX, engineVibe, sim.worldZ);
        vehicleRig.root.rotation.y = sim.worldHeadingRad;
        vehicleRig.root.rotation.x = sim.leanAngleRad;
        vehicleRig.pitchPivot.rotation.z = effPitch;
        vehicleRig.steeringPivot.rotation.y = THREE.MathUtils.clamp(-sim.leanAngleRad * 0.65, -0.35, 0.35);
        vehicleRig.frontWheelSpin.rotation.z = -sim.wheelRotationRad;
        vehicleRig.rearWheelSpin.rotation.z = -sim.wheelRotationRad;

        if (vehicleRig.frontRotorMat) {
          const heat = sim.brakeRotorHeat ?? 0;
          vehicleRig.frontRotorMat.emissiveIntensity = heat > 0.05 ? (heat - 0.05) * 2.2 : 0;
        }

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

        // Reconcile & smoothly interpolate real remote players with their ACTUAL saved TuningSetups
        const seenUids = new Set<string>();
        const lerpK = 1 - Math.exp(-10 * dt);
        for (const p of openWorld.players) {
          seenUids.add(p.uid);
          const setupKey = JSON.stringify(p.setup);
          const labelKey = `${p.username}|${p.powerHp.toFixed(1)}`;
          let entry = remoteRigsMap.get(p.uid);
          if (!entry || entry.setupKey !== setupKey) {
            if (entry) {
              disposeRemoteEntry(entry);
              remoteRigsMap.delete(p.uid);
            }
            const rig = buildVehicleRig(p.setup, textures, 'solid');
            const shadow = new THREE.Mesh(remoteShadowGeo, remoteShadowMat);
            shadow.rotation.x = -Math.PI / 2;
            const labelTex = makePlayerLabelTexture(p.username, p.powerHp);
            const labelMat = new THREE.SpriteMaterial({
              map: labelTex,
              transparent: true,
              depthTest: false,
            });
            const label = new THREE.Sprite(labelMat);
            label.scale.set(1.65, 0.46, 1);
            scene.add(rig.root, shadow, label);
            entry = {
              rig,
              shadow,
              label,
              labelTex,
              setupKey,
              labelKey,
              x: p.x,
              z: p.z,
              headingRad: p.headingRad,
              wheelieRad: p.wheelieRad,
              leanRad: p.leanRad,
              wheelRad: 0,
            };
            remoteRigsMap.set(p.uid, entry);
          } else if (entry.labelKey !== labelKey) {
            entry.labelTex.dispose();
            const nextTex = makePlayerLabelTexture(p.username, p.powerHp);
            (entry.label.material as THREE.SpriteMaterial).map = nextTex;
            entry.labelTex = nextTex;
            entry.labelKey = labelKey;
          }

          // Smooth shortest-angle heading interpolation
          entry.x += (p.x - entry.x) * lerpK;
          entry.z += (p.z - entry.z) * lerpK;
          let dAngle = p.headingRad - entry.headingRad;
          while (dAngle > Math.PI) dAngle -= Math.PI * 2;
          while (dAngle < -Math.PI) dAngle += Math.PI * 2;
          entry.headingRad += dAngle * lerpK;
          entry.wheelieRad += (p.wheelieRad - entry.wheelieRad) * lerpK;
          entry.leanRad += (p.leanRad - entry.leanRad) * lerpK;
          entry.wheelRad += (p.speedMs / 0.255) * dt;

          entry.rig.root.position.set(entry.x, 0, entry.z);
          entry.rig.root.rotation.y = entry.headingRad;
          entry.rig.root.rotation.x = entry.leanRad;
          entry.rig.pitchPivot.rotation.z = entry.wheelieRad;
          entry.rig.frontWheelSpin.rotation.z = -entry.wheelRad;
          entry.rig.rearWheelSpin.rotation.z = -entry.wheelRad;
          if (entry.rig.crankSpin && Math.abs(p.speedMs) > 0.2) {
            entry.rig.crankSpin.rotation.z -= Math.abs(p.speedMs) * 1.3 * dt;
          }
          entry.shadow.position.set(
            entry.x + Math.cos(entry.headingRad) * 0.62,
            0.009,
            entry.z - Math.sin(entry.headingRad) * 0.62
          );
          entry.shadow.rotation.z = entry.headingRad;
          entry.label.position.set(entry.x, 1.95 + entry.wheelieRad * 0.25, entry.z);
        }

        // Remove players who left the world
        remoteRigsMap.forEach((entry, uid) => {
          if (!seenUids.has(uid)) {
            disposeRemoteEntry(entry);
            remoteRigsMap.delete(uid);
          }
        });

        const speedKmh = sim.speedMs * 3.6;
        const baseFov = isPortrait ? 52 : 48;
        const targetFov = baseFov + Math.min(18, speedKmh * 0.11);
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();

        if (performance.now() > userOrbitingChaseUntil) {
          const followDist = isPortrait ? 5.6 : 4.55;
          const followH = isPortrait ? 2.3 : 1.9;
          const fwdX = Math.cos(sim.worldHeadingRad);
          const fwdZ = -Math.sin(sim.worldHeadingRad);
          const camFollowK = 1 - Math.exp(-6.5 * dt);
          camera.position.x += (sim.worldX - fwdX * followDist - camera.position.x) * camFollowK;
          camera.position.y += (followH - camera.position.y) * camFollowK;
          camera.position.z += (sim.worldZ - fwdZ * followDist - camera.position.z) * camFollowK;
          controls.target.set(
            sim.worldX + fwdX * 1.4,
            0.72 + sim.wheelieAngleRad * 0.22,
            sim.worldZ + fwdZ * 1.4
          );
        }
        controls.update();
      } else {
        if (wasOpenWorld) {
          wasOpenWorld = false;
          clearAllRemoteRigs();
          if (!isDrive && !isOnlineRace) {
            const pose = getPresetPose(cameraPresetRef.current);
            desiredCamPos.copy(pose.pos);
            desiredTarget.copy(pose.target);
            camTransitionActive = true;
          }
        }
      }

      if (isOnlineRace && online) {
        scene.background = new THREE.Color('#131b26');
        scene.fog = new THREE.Fog('#131b26', 32, 165);
        controls.maxDistance = 14;
        controls.minDistance = 1.6;

        const isPortrait = camera.aspect < 0.85;
        if (!wasOnlineRace || prevOnlineCamMode !== online.cameraMode) {
          wasOnlineRace = true;
          wasDrive = false;
          prevOnlineCamMode = online.cameraMode;
          if (online.cameraMode === 'side') {
            controls.target.set(1.5, 0.62, 0.0);
            camera.position.set(1.5, isPortrait ? 2.2 : 1.75, isPortrait ? -8.6 : -6.6);
          } else {
            controls.target.set(3.2, 0.56, 0.0);
            camera.position.set(isPortrait ? -5.8 : -4.4, isPortrait ? 2.35 : 1.95, isPortrait ? 0.0 : -0.15);
          }
          camera.fov = isPortrait ? 52 : 46;
          camera.updateProjectionMatrix();
          controls.update();
          camTransitionActive = false;
        }

        // Scroll road, trackside props & lane center dashes with player's real race distance
        textures.asphaltMap.offset.y = -(online.ownDistanceM * 0.14);
        textures.asphaltBump.offset.y = -(online.ownDistanceM * 0.14);
        updateTrackProps(online.ownDistanceM);
        updateRaceLaneDashes(online.ownDistanceM);

        // Position 3D starting gantry & finish line arch relative to player scooter at x = 0
        startGantryGroup.position.set(1.6 - online.ownDistanceM, 0, 0);
        startGantryGroup.visible = online.ownDistanceM < 45;

        const finishX = online.trackDistanceM - online.ownDistanceM;
        finishArchGroup.position.set(finishX, 0, 0);
        finishArchGroup.visible = finishX > -60 && finishX < 210;

        // Drive 3D Christmas Tree lamp emissive intensities
        const stage = online.treeStage;
        const r1On = stage === 'red1' || stage === 'red2';
        const r2On = stage === 'red2';
        const yOn = stage === 'yellow';
        const gOn = stage === 'green';
        lampRed1Mat.emissiveIntensity = r1On ? 3.8 : 0.06;
        lampRed2Mat.emissiveIntensity = r2On ? 3.8 : 0.06;
        lampYellowMat.emissiveIntensity = yOn ? 3.8 : 0.06;
        lampGreenMat.emissiveIntensity = gOn ? 4.2 : 0.06;
        if (gOn) {
          treeGlowLight.color.set('#34d399');
          treeGlowLight.intensity = 4.2;
        } else if (yOn) {
          treeGlowLight.color.set('#fbbf24');
          treeGlowLight.intensity = 3.4;
        } else if (r1On || r2On) {
          treeGlowLight.color.set('#f43f5e');
          treeGlowLight.intensity = 3.2;
        } else {
          treeGlowLight.intensity = 0;
        }

        // Dynamic suspension load transfer & 2-stroke idle vibration
        const raceSuspPitch = (sim.shockSquatM ?? 0) * 0.45 - (sim.forkCompressionM ?? 0) * 0.55;
        const raceEffPitch = sim.wheelieAngleRad + (sim.wheelieAngleRad < 0.05 ? raceSuspPitch : 0);
        const raceEngineVibe =
          sim.rpm > 500
            ? Math.sin((sim.rpm / 60) * Math.PI * 2 * (sim.timeS || performance.now() * 0.001)) *
              (sim.speedMs < 0.5 ? 0.00085 : 0.00035)
            : 0;

        // Player scooter on Lane 1 (z = -1.65)
        vehicleRig.root.position.set(0, raceEngineVibe, -1.65);
        vehicleRig.root.rotation.y = 0;
        vehicleRig.root.rotation.x = 0;
        vehicleRig.pitchPivot.rotation.z = raceEffPitch;
        vehicleRig.steeringPivot.rotation.y = 0;
        vehicleRig.frontWheelSpin.rotation.z = -sim.wheelRotationRad;
        vehicleRig.rearWheelSpin.rotation.z = -sim.wheelRotationRad;

        if (vehicleRig.frontRotorMat) {
          const heat = sim.brakeRotorHeat ?? 0;
          vehicleRig.frontRotorMat.emissiveIntensity = heat > 0.05 ? (heat - 0.05) * 2.2 : 0;
        }

        const crankSpinStep = (sim.rpm / 60) * dt * 0.45;
        if (vehicleRig.crankSpin) vehicleRig.crankSpin.rotation.z -= crankSpinStep;
        if (vehicleRig.variatorSpin) vehicleRig.variatorSpin.rotation.z -= crankSpinStep;
        if (vehicleRig.clutchSpin) vehicleRig.clutchSpin.rotation.z -= sim.wheelRotationRad * 0.4;

        shadowDisc.position.set(0.62, 0.008, -1.65);
        shadowDisc.rotation.z = 0;
        shadowDisc.scale.set(1 - sim.wheelieAngleRad * 0.22, 1, 1);

        // Build/sync opponent's real 3D scooter rig on Lane 2 (z = +1.65)
        if (online.opponentSetup) {
          const nextKey = JSON.stringify(online.opponentSetup);
          if (nextKey !== opponentSetupKey) {
            clearOpponentRig();
            opponentRig = buildVehicleRig(online.opponentSetup, textures, 'solid');
            scene.add(opponentRig.root);
            opponentSetupKey = nextKey;
            opponentWheelRad = 0;
          }
          if (opponentRig) {
            const relX = THREE.MathUtils.clamp(online.opponentDistanceM - online.ownDistanceM, -55, 85);
            opponentWheelRad += (online.opponentSpeedMs / 0.255) * dt;
            opponentRig.root.visible = true;
            opponentRig.root.position.set(relX, 0, 1.65);
            opponentRig.root.rotation.y = 0;
            opponentRig.root.rotation.x = 0;
            opponentRig.pitchPivot.rotation.z = online.opponentWheelieRad;
            opponentRig.frontWheelSpin.rotation.z = -opponentWheelRad;
            opponentRig.rearWheelSpin.rotation.z = -opponentWheelRad;
            if (opponentRig.crankSpin && online.opponentSpeedMs > 0.2) {
              opponentRig.crankSpin.rotation.z -= (online.opponentSpeedMs * 1.4) * dt;
            }
            opponentShadowDisc.visible = true;
            opponentShadowDisc.position.set(relX + 0.62, 0.008, 1.65);
            opponentShadowDisc.scale.set(1 - online.opponentWheelieRad * 0.22, 1, 1);
          }
        } else {
          clearOpponentRig();
        }

        // Dynamic speed FOV sensation
        const speedKmh = sim.speedMs * 3.6;
        const baseFov = isPortrait ? 52 : 46;
        const targetFov = baseFov + Math.min(15, speedKmh * 0.1);
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();
        controls.update();
      } else if (!isOpenWorld) {
        if (wasOnlineRace) {
          wasOnlineRace = false;
          clearOpponentRig();
          if (!isDrive) {
            const pose = getPresetPose(cameraPresetRef.current);
            desiredCamPos.copy(pose.pos);
            desiredTarget.copy(pose.target);
            camTransitionActive = true;
          }
        }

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
          controls.maxDistance = 5.2;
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

        // Dynamic suspension load transfer & 2-stroke engine vibration
        const driveSuspPitch = (sim.shockSquatM ?? 0) * 0.45 - (sim.forkCompressionM ?? 0) * 0.55;
        const driveEffPitch = sim.wheelieAngleRad + (sim.wheelieAngleRad < 0.05 ? driveSuspPitch : 0);
        const driveEngineVibe =
          sim.rpm > 500
            ? Math.sin((sim.rpm / 60) * Math.PI * 2 * (sim.timeS || performance.now() * 0.001)) *
              (sim.speedMs < 0.5 ? 0.00085 : 0.00035)
            : 0;

        if (vehicleRig.frontRotorMat) {
          const heat = sim.brakeRotorHeat ?? 0;
          vehicleRig.frontRotorMat.emissiveIntensity = heat > 0.05 ? (heat - 0.05) * 2.2 : 0;
        }

        if (isChaseDrive) {
          vehicleRig.root.position.set(sim.worldX, sim.crashRollRad * 0.14 + driveEngineVibe, sim.worldZ);
          vehicleRig.root.rotation.y = sim.worldHeadingRad;
          vehicleRig.root.rotation.x = sim.crashRollRad + (sim.crashed ? 0 : sim.leanAngleRad);
          vehicleRig.pitchPivot.rotation.z = driveEffPitch;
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
          vehicleRig.root.position.set(0, sim.crashRollRad * 0.14 + driveEngineVibe, sim.lateralM);
          vehicleRig.root.rotation.y = sim.headingRad * 0.45;
          vehicleRig.root.rotation.x = sim.crashRollRad + (sim.crashed ? 0 : sim.leanAngleRad * 0.5);
          vehicleRig.pitchPivot.rotation.z = driveEffPitch;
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
      }

      // 2-stroke exhaust smoke puffs during driving, open world, online drag race, or dyno run
      const activeThrottle = isDrive || isOpenWorld || isOnlineRace ? sim.throttleSmooth : dynoActiveRef.current ? 1.0 : 0.0;
      const emitRate = activeThrottle > 0.15 ? 0.055 : 0.35;
      smokeSpawnTimer += dt;
      if ((isDrive || isOpenWorld || isDyno || isOnlineRace) && smokeSpawnTimer >= emitRate) {
        smokeSpawnTimer = 0;
        const slot = smokePool.find((p) => p.life <= 0);
        if (slot) {
          _tipWorld.copy(vehicleRig.exhaustTipWorldLocal);
          vehicleRig.pitchPivot.localToWorld(_tipWorld);
          slot.mesh.position.copy(_tipWorld);
          slot.mesh.scale.setScalar(0.55 + activeThrottle * 0.45);
          slot.life = 0.75;
          const h = isChaseDrive || isOpenWorld ? sim.worldHeadingRad : 0;
          slot.vx = -Math.cos(h) * (isDrive || isOpenWorld || isOnlineRace ? 2.2 + sim.speedMs * 0.14 : 1.2);
          slot.vy = 0.4 + activeThrottle * 0.3;
          slot.vz = Math.sin(h) * (isDrive || isOpenWorld || isOnlineRace ? 2.2 + sim.speedMs * 0.14 : 0) + (Math.random() - 0.5) * 0.25;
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
        (isDrive || isOpenWorld) &&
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
          const h = isChaseDrive || isOpenWorld ? sim.worldHeadingRad : 0;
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
          Boolean(onlineRaceRef?.current?.active) ||
          Boolean(openWorldRef?.current?.active) ||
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
      clearOpponentRig();
      clearAllRemoteRigs();
      remoteShadowGeo.dispose();
      remoteShadowMat.dispose();
      startBannerTex.dispose();
      finishBannerTex.dispose();
      checkerStripTex.dispose();
      dragRacePropsGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
      opponentShadowDisc.geometry.dispose();
      (opponentShadowDisc.material as THREE.Material).dispose();
      vehicleRig.dispose();
      workshopEnv.dispose();
      cityEnv.dispose();
      openWorldEnv.dispose();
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
  }, [viewMode, driveMode, cameraPreset, dynoActive, onlineRaceActive, openWorldActive]);

  return (
    <div
      ref={mountRef}
      data-testid="scooter-3d-viewport"
      className="fixed inset-0 w-full h-full z-0"
      aria-label="Interaktive 3D-Garage und Fahrsimulation"
    />
  );
};
