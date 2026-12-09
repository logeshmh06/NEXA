import * as THREE from 'three';

export interface ProceduralTexturePack {
  irisMap: THREE.CanvasTexture;
  weaveBumpMap: THREE.CanvasTexture;
  ceramicRoughnessMap: THREE.CanvasTexture;
  panelBumpMap: THREE.CanvasTexture;
  visorPixelMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  stageFloorMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  // 1. Rich multi-layered eye iris with specular catchlights
  const irisCanvas = document.createElement('canvas');
  irisCanvas.width = 256;
  irisCanvas.height = 256;
  const ictx = irisCanvas.getContext('2d')!;
  ictx.fillStyle = '#0f172a';
  ictx.fillRect(0, 0, 256, 256);

  const grad = ictx.createRadialGradient(128, 128, 14, 128, 128, 118);
  grad.addColorStop(0, '#090d16');
  grad.addColorStop(0.27, '#090d16');
  grad.addColorStop(0.32, '#ffffff');
  grad.addColorStop(0.65, '#d6dde8');
  grad.addColorStop(0.92, '#475569');
  grad.addColorStop(1, '#090d16');
  ictx.fillStyle = grad;
  ictx.beginPath();
  ictx.arc(128, 128, 118, 0, Math.PI * 2);
  ictx.fill();

  ictx.save();
  ictx.translate(128, 128);
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2;
    ictx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.22)';
    ictx.lineWidth = 2;
    ictx.beginPath();
    ictx.moveTo(Math.cos(a) * 40, Math.sin(a) * 40);
    ictx.lineTo(Math.cos(a) * 108, Math.sin(a) * 108);
    ictx.stroke();
  }
  ictx.restore();

  ictx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ictx.beginPath();
  ictx.arc(92, 84, 21, 0, Math.PI * 2);
  ictx.fill();
  ictx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ictx.beginPath();
  ictx.arc(162, 162, 9, 0, Math.PI * 2);
  ictx.fill();

  const irisMap = new THREE.CanvasTexture(irisCanvas);
  irisMap.colorSpace = THREE.SRGBColorSpace;
  irisMap.anisotropy = maxAnisotropy;

  // 2. Subtle textile weave micro-bump for apparel & soft surfaces
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 128;
  bumpCanvas.height = 128;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const n = (x + y) % 4 === 0 ? 6 : -4;
      const v = 128 + n;
      bctx.fillStyle = `rgb(${v},${v},${v})`;
      bctx.fillRect(x, y, 2, 2);
    }
  }
  const weaveBumpMap = new THREE.CanvasTexture(bumpCanvas);
  weaveBumpMap.wrapS = THREE.RepeatWrapping;
  weaveBumpMap.wrapT = THREE.RepeatWrapping;
  weaveBumpMap.repeat.set(4, 4);

  // 3. Machined Ceramic / Polymer Micro-Roughness Map
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 128;
  roughCanvas.height = 128;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = 'rgb(208, 208, 208)';
  rctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 128; x += 4) {
      const jitter = ((x * 13 + y * 7) % 19) - 9;
      const v = 205 + jitter;
      rctx.fillStyle = `rgb(${v},${v},${v})`;
      rctx.fillRect(x, y, 4, 4);
    }
  }
  const ceramicRoughnessMap = new THREE.CanvasTexture(roughCanvas);
  ceramicRoughnessMap.wrapS = THREE.RepeatWrapping;
  ceramicRoughnessMap.wrapT = THREE.RepeatWrapping;
  ceramicRoughnessMap.repeat.set(2, 2);

  // 4. Precision Panel Seam Micro-Bump Map
  const panelCanvas = document.createElement('canvas');
  panelCanvas.width = 256;
  panelCanvas.height = 256;
  const pctx = panelCanvas.getContext('2d')!;
  pctx.fillStyle = 'rgb(132, 132, 132)';
  pctx.fillRect(0, 0, 256, 256);
  pctx.strokeStyle = 'rgb(108, 108, 108)';
  pctx.lineWidth = 2;
  pctx.beginPath();
  pctx.moveTo(0, 128);
  pctx.lineTo(256, 128);
  pctx.moveTo(128, 0);
  pctx.lineTo(128, 256);
  pctx.stroke();
  const panelBumpMap = new THREE.CanvasTexture(panelCanvas);
  panelBumpMap.wrapS = THREE.RepeatWrapping;
  panelBumpMap.wrapT = THREE.RepeatWrapping;
  panelBumpMap.anisotropy = maxAnisotropy;

  // 5. High-contrast Subtle OLED Visor Pixel Matrix
  const pixelCanvas = document.createElement('canvas');
  pixelCanvas.width = 128;
  pixelCanvas.height = 128;
  const vctx = pixelCanvas.getContext('2d')!;
  vctx.fillStyle = '#f8fafc';
  vctx.fillRect(0, 0, 128, 128);
  vctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  for (let y = 0; y < 128; y += 8) {
    vctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    vctx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 8) {
    vctx.fillStyle = 'rgba(15, 23, 42, 0.1)';
    vctx.fillRect(x, 0, 2, 128);
  }
  const visorPixelMap = new THREE.CanvasTexture(pixelCanvas);
  visorPixelMap.colorSpace = THREE.SRGBColorSpace;
  visorPixelMap.wrapS = THREE.RepeatWrapping;
  visorPixelMap.wrapT = THREE.RepeatWrapping;
  visorPixelMap.repeat.set(3, 3);

  // 6. Soft radial contact shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sctx = shadowCanvas.getContext('2d')!;
  const sgrad = sctx.createRadialGradient(128, 128, 10, 128, 128, 120);
  sgrad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  sgrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  sgrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = sgrad;
  sctx.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);

  // 7. Calm architectural gallery floor fade
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 512;
  floorCanvas.height = 512;
  const fctx = floorCanvas.getContext('2d')!;
  const fgrad = fctx.createRadialGradient(256, 256, 16, 256, 256, 248);
  fgrad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  fgrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)');
  fgrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  fctx.fillStyle = fgrad;
  fctx.fillRect(0, 0, 512, 512);
  const stageFloorMap = new THREE.CanvasTexture(floorCanvas);
  stageFloorMap.colorSpace = THREE.SRGBColorSpace;

  return {
    irisMap,
    weaveBumpMap,
    ceramicRoughnessMap,
    panelBumpMap,
    visorPixelMap,
    contactShadowMap,
    stageFloorMap,
    dispose: () => {
      irisMap.dispose();
      weaveBumpMap.dispose();
      ceramicRoughnessMap.dispose();
      panelBumpMap.dispose();
      visorPixelMap.dispose();
      contactShadowMap.dispose();
      stageFloorMap.dispose();
    },
  };
}
