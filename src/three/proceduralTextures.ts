import * as THREE from 'three';

export interface ProceduralTextureSet {
  concreteMap: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  rollerMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  tireBump: THREE.CanvasTexture;
  radiatorMap: THREE.CanvasTexture;
  dashMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Workshop concrete floor tile
  const [concC, concCtx] = makeCanvas(512, 512);
  concCtx.fillStyle = '#1b1f27';
  concCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 22 + Math.floor(Math.random() * 22);
    concCtx.fillStyle = `rgb(${v},${v + 3},${v + 9})`;
    concCtx.fillRect(x, y, 2, 2);
  }
  concCtx.strokeStyle = 'rgba(255,255,255,0.06)';
  concCtx.lineWidth = 2;
  concCtx.strokeRect(1, 1, 510, 510);
  concCtx.beginPath();
  concCtx.moveTo(256, 0);
  concCtx.lineTo(256, 512);
  concCtx.moveTo(0, 256);
  concCtx.lineTo(512, 256);
  concCtx.strokeStyle = 'rgba(255,255,255,0.035)';
  concCtx.stroke();

  const concreteMap = new THREE.CanvasTexture(concC);
  concreteMap.colorSpace = THREE.SRGBColorSpace;
  concreteMap.wrapS = concreteMap.wrapT = THREE.RepeatWrapping;
  concreteMap.repeat.set(8, 8);
  concreteMap.anisotropy = maxAnisotropy;

  const [cbC, cbCtx] = makeCanvas(256, 256);
  cbCtx.fillStyle = '#808080';
  cbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const v = 90 + Math.floor(Math.random() * 75);
    cbCtx.fillStyle = `rgb(${v},${v},${v})`;
    cbCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const concreteBump = new THREE.CanvasTexture(cbC);
  concreteBump.wrapS = concreteBump.wrapT = THREE.RepeatWrapping;
  concreteBump.repeat.set(8, 8);

  // 2. Test track asphalt road texture with center dashes and edge lines
  const [aspC, aspCtx] = makeCanvas(512, 512);
  aspCtx.fillStyle = '#1f232b';
  aspCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 24 + Math.floor(Math.random() * 28);
    aspCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    aspCtx.fillRect(x, y, 2, 2);
  }
  aspCtx.fillStyle = 'rgba(0,0,0,0.16)';
  aspCtx.fillRect(195, 0, 48, 512);
  aspCtx.fillRect(270, 0, 48, 512);
  aspCtx.fillStyle = 'rgba(241,245,249,0.72)';
  aspCtx.fillRect(24, 0, 10, 512);
  aspCtx.fillRect(478, 0, 10, 512);
  aspCtx.fillStyle = 'rgba(249,115,22,0.85)';
  aspCtx.fillRect(251, 32, 10, 180);
  aspCtx.fillRect(251, 288, 10, 180);

  const asphaltMap = new THREE.CanvasTexture(aspC);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.repeat.set(1, 28);
  asphaltMap.anisotropy = maxAnisotropy;

  const [abC, abCtx] = makeCanvas(256, 256);
  abCtx.fillStyle = '#808080';
  abCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5500; i++) {
    const v = 60 + Math.floor(Math.random() * 135);
    abCtx.fillStyle = `rgb(${v},${v},${v})`;
    abCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const asphaltBump = new THREE.CanvasTexture(abC);
  asphaltBump.wrapS = asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.repeat.set(2, 28);

  // 3. Knurled steel dyno roller texture
  const [rolC, rolCtx] = makeCanvas(256, 256);
  rolCtx.fillStyle = '#5a6270';
  rolCtx.fillRect(0, 0, 256, 256);
  rolCtx.strokeStyle = '#2c313a';
  rolCtx.lineWidth = 3;
  for (let i = -256; i < 512; i += 14) {
    rolCtx.beginPath();
    rolCtx.moveTo(i, 0);
    rolCtx.lineTo(i + 256, 256);
    rolCtx.stroke();
    rolCtx.beginPath();
    rolCtx.moveTo(i + 256, 0);
    rolCtx.lineTo(i, 256);
    rolCtx.stroke();
  }
  rolCtx.fillStyle = '#f97316';
  rolCtx.fillRect(0, 120, 256, 12);
  const rollerMap = new THREE.CanvasTexture(rolC);
  rollerMap.colorSpace = THREE.SRGBColorSpace;
  rollerMap.wrapS = rollerMap.wrapT = THREE.RepeatWrapping;
  rollerMap.repeat.set(2, 1);
  rollerMap.anisotropy = maxAnisotropy;

  // 4. Soft radial contact shadow
  const [shC, shCtx] = makeCanvas(256, 256);
  const grad = shCtx.createRadialGradient(128, 128, 18, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0.0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(shC);

  // 5. Carbon fiber 2x2 twill weave texture
  const [cfC, cfCtx] = makeCanvas(64, 64);
  cfCtx.fillStyle = '#181a1f';
  cfCtx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      cfCtx.fillStyle = alt ? '#343944' : '#111317';
      cfCtx.fillRect(x, y, 4, 8);
      cfCtx.fillStyle = alt ? '#111317' : '#343944';
      cfCtx.fillRect(x + 4, y, 4, 8);
    }
  }
  const carbonMap = new THREE.CanvasTexture(cfC);
  carbonMap.colorSpace = THREE.SRGBColorSpace;
  carbonMap.wrapS = carbonMap.wrapT = THREE.RepeatWrapping;
  carbonMap.repeat.set(6, 4);
  carbonMap.anisotropy = maxAnisotropy;

  // 6. Sport motorcycle tire tread bump map
  const [tbC, tbCtx] = makeCanvas(256, 256);
  tbCtx.fillStyle = '#929292';
  tbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const v = 132 + Math.floor(Math.random() * 24);
    tbCtx.fillStyle = `rgb(${v},${v},${v})`;
    tbCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  tbCtx.strokeStyle = '#181818';
  tbCtx.lineWidth = 5;
  tbCtx.lineCap = 'round';
  for (let x = 0; x < 256; x += 32) {
    // V-shaped directional water-sipe grooves around crown
    tbCtx.beginPath();
    tbCtx.moveTo(x + 4, 86);
    tbCtx.lineTo(x + 22, 122);
    tbCtx.moveTo(x + 4, 170);
    tbCtx.lineTo(x + 22, 134);
    tbCtx.stroke();
  }
  const tireBump = new THREE.CanvasTexture(tbC);
  tireBump.wrapS = tireBump.wrapT = THREE.RepeatWrapping;
  tireBump.repeat.set(6, 1);
  tireBump.anisotropy = maxAnisotropy;

  // 7. Aluminum radiator / front air grille fin texture
  const [radC, radCtx] = makeCanvas(128, 128);
  radCtx.fillStyle = '#181c24';
  radCtx.fillRect(0, 0, 128, 128);
  for (let y = 2; y < 128; y += 6) {
    radCtx.fillStyle = '#475569';
    radCtx.fillRect(0, y, 128, 2);
  }
  for (let x = 4; x < 128; x += 8) {
    radCtx.fillStyle = 'rgba(203,213,225,0.22)';
    radCtx.fillRect(x, 0, 2, 128);
  }
  const radiatorMap = new THREE.CanvasTexture(radC);
  radiatorMap.colorSpace = THREE.SRGBColorSpace;
  radiatorMap.wrapS = radiatorMap.wrapT = THREE.RepeatWrapping;
  radiatorMap.anisotropy = maxAnisotropy;

  // 8. Digital Koso / OEM Cockpit Tachometer Screen
  const [dashC, dashCtx] = makeCanvas(256, 128);
  dashCtx.fillStyle = '#070b14';
  dashCtx.fillRect(0, 0, 256, 128);
  dashCtx.strokeStyle = '#1e293b';
  dashCtx.lineWidth = 4;
  dashCtx.strokeRect(4, 4, 248, 120);
  // Swept RPM bar
  for (let i = 0; i < 16; i++) {
    dashCtx.fillStyle = i < 11 ? '#38bdf8' : i < 14 ? '#f97316' : '#ef4444';
    dashCtx.fillRect(18 + i * 13.5, 18, 9, i < 11 ? 14 : 18);
  }
  dashCtx.fillStyle = '#f8fafc';
  dashCtx.font = 'bold 46px monospace';
  dashCtx.textAlign = 'center';
  dashCtx.fillText('00', 112, 92);
  dashCtx.fillStyle = '#64748b';
  dashCtx.font = 'bold 16px sans-serif';
  dashCtx.fillText('KM/H', 180, 90);
  dashCtx.fillStyle = '#22c55e';
  dashCtx.fillRect(20, 104, 80, 6);
  dashCtx.fillStyle = '#f97316';
  dashCtx.fillRect(156, 104, 80, 6);

  const dashMap = new THREE.CanvasTexture(dashC);
  dashMap.colorSpace = THREE.SRGBColorSpace;
  dashMap.anisotropy = maxAnisotropy;

  return {
    concreteMap,
    concreteBump,
    asphaltMap,
    asphaltBump,
    rollerMap,
    contactShadow,
    carbonMap,
    tireBump,
    radiatorMap,
    dashMap,
    dispose: () => {
      concreteMap.dispose();
      concreteBump.dispose();
      asphaltMap.dispose();
      asphaltBump.dispose();
      rollerMap.dispose();
      contactShadow.dispose();
      carbonMap.dispose();
      tireBump.dispose();
      radiatorMap.dispose();
      dashMap.dispose();
    },
  };
}
