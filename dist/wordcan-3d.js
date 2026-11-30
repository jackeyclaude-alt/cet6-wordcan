import * as THREE from './vendor/three.module.min.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

export const CAN_THEMES = {
  dictation: {
    top: '#D85A3D',
    mid: '#A83B22',
    deep: '#4D160B',
    accent: '#FFE4D6',
    light: '#E86D4E'
  },
  meaning: {
    top: '#6159F0',
    mid: '#3E35C4',
    deep: '#18125E',
    accent: '#DFE4FF',
    light: '#746CFF'
  },
  recall: {
    top: '#218277',
    mid: '#14564F',
    deep: '#072421',
    accent: '#CEFAF0',
    light: '#2B9E91'
  },
  review: {
    top: '#DC863A',
    mid: '#AF6020',
    deep: '#522708',
    accent: '#FFE7CB',
    light: '#EB9647'
  },
  mistakes: {
    top: '#BF3E4C',
    mid: '#87222F',
    deep: '#380B12',
    accent: '#FFD9DD',
    light: '#D94F5E'
  },
  library: {
    top: '#666D7D',
    mid: '#3E434E',
    deep: '#1A1D24',
    accent: '#EEF1F7',
    light: '#8A94A6'
  },
  settings: {
    top: '#4E5159',
    mid: '#2E3036',
    deep: '#121317',
    accent: '#F3E0C6',
    light: '#C9A87D'
  }
};

function springStep(state, target, stiffness, damping, dt, snap = false) {
  if (snap) {
    state.v = target;
    state.vel = 0;
    return;
  }
  const force = (target - state.v) * stiffness;
  state.vel = (state.vel + force * dt) * Math.exp(-damping * dt);
  state.v += state.vel * dt;
}

// Signed shortest distance on the lineup; fractional positions follow the same arc as clicks.
function signedSlot(distance, count) {
  return THREE.MathUtils.euclideanModulo(distance + count / 2, count) - count / 2;
}

function createProceduralMaps() {
  // 1. Multi-frequency anisotropic spun-aluminum brush texture (circumferential grain)
  const brush = document.createElement('canvas');
  brush.width = 1024;
  brush.height = 512;
  const bctx = brush.getContext('2d');
  bctx.fillStyle = '#484848';
  bctx.fillRect(0, 0, 1024, 512);
  let bSeed = 4242;
  const bRand = () => {
    bSeed = (bSeed * 16807) % 2147483647;
    return (bSeed - 1) / 2147483646;
  };
  for (let y = 0; y < 512; y++) {
    const wave = (Math.sin(y * 1.45) + Math.cos(y * 0.52) * 0.7 + Math.sin(y * 3.1) * 0.35) * 0.25 + 0.5;
    const base = Math.round(52 + wave * 42 + (bRand() - 0.5) * 26);
    bctx.fillStyle = `rgb(${base},${base},${base})`;
    bctx.fillRect(0, y, 1024, 1);
  }
  // Fine short hairline scratches along wrap circumference
  for (let i = 0; i < 420; i++) {
    const x = bRand() * 1024;
    const y = bRand() * 512;
    const len = 36 + bRand() * 140;
    const alpha = 0.06 + bRand() * 0.14;
    bctx.fillStyle = bRand() > 0.45 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 0.8})`;
    bctx.fillRect(x, y, len, 1);
  }
  const brushTex = new THREE.CanvasTexture(brush);
  brushTex.wrapS = THREE.RepeatWrapping;
  brushTex.wrapT = THREE.RepeatWrapping;
  brushTex.repeat.set(3, 4);

  // 2. Crisp normal map for chilled studio micro-condensation droplets on the lacquer clearcoat
  const DW = 512;
  const DH = 512;
  const heightField = new Float32Array(DW * DH);
  let seed = 2026;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const fadeMask = y => {
    const ny = y / (DH - 1);
    if (ny < 0.08 || ny > 0.92) return 0;
    const top = Math.min(1, (ny - 0.08) / 0.14);
    const bot = Math.min(1, (0.92 - ny) / 0.14);
    return Math.min(top, bot);
  };
  for (let i = 0; i < 920; i++) {
    const cx = rand() * DW;
    const cy = 42 + rand() * (DH - 84);
    const large = rand() > 0.88;
    const r = large ? 2.6 + rand() * 2.1 : 0.85 + rand() * 1.45;
    const amp = r * (large ? 0.56 : 0.36) * fadeMask(cy);
    const rCeil = Math.ceil(r);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      const py = Math.floor(cy + dy);
      if (py < 0 || py >= DH) continue;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const px = ((Math.floor(cx + dx) % DW) + DW) % DW;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        const h = Math.sqrt(1 - d2 / (r * r)) * amp;
        const idx = py * DW + px;
        if (h > heightField[idx]) heightField[idx] = h;
      }
    }
  }
  const normalBytes = new Uint8Array(DW * DH * 4);
  const strength = 1.95;
  for (let y = 0; y < DH; y++) {
    const yUp = Math.max(0, y - 1);
    const yDn = Math.min(DH - 1, y + 1);
    for (let x = 0; x < DW; x++) {
      const xL = (x - 1 + DW) % DW;
      const xR = (x + 1) % DW;
      const dx = (heightField[y * DW + xR] - heightField[y * DW + xL]) * strength;
      const dy = (heightField[yDn * DW + x] - heightField[yUp * DW + x]) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const off = (y * DW + x) * 4;
      normalBytes[off] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      normalBytes[off + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      normalBytes[off + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      normalBytes[off + 3] = 255;
    }
  }
  const dropletNormalTex = new THREE.DataTexture(normalBytes, DW, DH, THREE.RGBAFormat);
  dropletNormalTex.wrapS = THREE.RepeatWrapping;
  dropletNormalTex.wrapT = THREE.ClampToEdgeWrapping;
  dropletNormalTex.minFilter = THREE.LinearFilter;
  dropletNormalTex.magFilter = THREE.LinearFilter;
  dropletNormalTex.needsUpdate = true;

  // 3. Concentric floor contact ambient-occlusion shadow
  const shadow = document.createElement('canvas');
  shadow.width = 256;
  shadow.height = 256;
  const sctx = shadow.getContext('2d');
  const sgrad = sctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  sgrad.addColorStop(0, 'rgba(0,0,0,0.88)');
  sgrad.addColorStop(0.32, 'rgba(0,0,0,0.62)');
  sgrad.addColorStop(0.62, 'rgba(0,0,0,0.22)');
  sgrad.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = sgrad;
  sctx.fillRect(0, 0, 256, 256);
  const shadowTex = new THREE.CanvasTexture(shadow);

  return { brushTex, dropletNormalTex, shadowTex };
}

function createSharedCanGeometries() {
  // Refined 330ml aluminum lathe profile with crisp die-crimp shoulder, rolled bead & base curl
  const pts = [
    new THREE.Vector2(0.0, -1.462),
    new THREE.Vector2(0.50, -1.504),
    new THREE.Vector2(0.64, -1.552),
    new THREE.Vector2(0.715, -1.558),
    new THREE.Vector2(0.764, -1.522),
    new THREE.Vector2(0.842, -1.402),
    new THREE.Vector2(0.88, -1.24),
    new THREE.Vector2(0.88, 1.155),
    new THREE.Vector2(0.872, 1.235),
    new THREE.Vector2(0.832, 1.352),
    new THREE.Vector2(0.806, 1.405),
    new THREE.Vector2(0.782, 1.45),
    new THREE.Vector2(0.766, 1.504),
    new THREE.Vector2(0.802, 1.548),
    new THREE.Vector2(0.784, 1.576),
    new THREE.Vector2(0.744, 1.568),
    new THREE.Vector2(0.724, 1.484),
    new THREE.Vector2(0.675, 1.470),
    new THREE.Vector2(0.48, 1.464),
    new THREE.Vector2(0.0, 1.460)
  ];
  const shellGeo = new THREE.LatheGeometry(pts, 96);
  shellGeo.computeVertexNormals();

  // Follow the heel and shoulder so that rolled aluminum seams gleam cleanly top and bottom
  const paintedProfile = pts.filter(point => point.y >= -1.522 && point.y <= 1.45 && point.x >= 0.762)
    .map(point => new THREE.Vector2(point.x + 0.0035, point.y));
  const sleeveGeo = new THREE.LatheGeometry(paintedProfile, 96);
  const sleeveUV = sleeveGeo.attributes.uv;
  const lower = paintedProfile[0].y;
  const upper = paintedProfile.at(-1).y;
  for (let i = 0; i < sleeveUV.count; i++) {
    sleeveUV.setY(i, (sleeveGeo.attributes.position.getY(i) - lower) / (upper - lower));
  }

  // Pull-tab geometry extruded in XZ plane with subtle bevelled thumb grip
  const tabShape = new THREE.Shape();
  tabShape.moveTo(-0.145, -0.255);
  tabShape.lineTo(0.145, -0.255);
  tabShape.quadraticCurveTo(0.195, -0.255, 0.195, -0.18);
  tabShape.lineTo(0.162, 0.222);
  tabShape.quadraticCurveTo(0.15, 0.305, 0.0, 0.305);
  tabShape.quadraticCurveTo(-0.15, 0.305, -0.162, 0.222);
  tabShape.lineTo(-0.195, -0.18);
  tabShape.quadraticCurveTo(-0.195, -0.255, -0.145, -0.255);

  const hole = new THREE.Path();
  hole.absellipse(0, 0.112, 0.084, 0.106, 0, Math.PI * 2, true, 0);
  tabShape.holes.push(hole);

  const tabGeo = new THREE.ExtrudeGeometry(tabShape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.0065,
    bevelThickness: 0.0065
  });
  tabGeo.rotateX(-Math.PI / 2);

  const rivetGeo = new THREE.CylinderGeometry(0.044, 0.054, 0.038, 24);
  const mouthGeo = new THREE.CylinderGeometry(0.172, 0.172, 0.012, 28);
  const scoreRingGeo = new THREE.RingGeometry(0.66, 0.682, 64);
  scoreRingGeo.rotateX(-Math.PI / 2);
  const shadowGeo = new THREE.PlaneGeometry(2.55, 2.55);

  return { shellGeo, sleeveGeo, tabGeo, rivetGeo, mouthGeo, scoreRingGeo, shadowGeo };
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function wrapCjkText(ctx, text, maxWidth) {
  const chars = [...String(text || '')];
  const lines = [];
  let current = '';
  for (const ch of chars) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawTrackedText(ctx, text, centerX, y, spacing = 3, maxWidth = Infinity) {
  const chars = [...String(text || '')];
  if (!chars.length) return;
  const widths = chars.map(ch => ctx.measureText(ch).width);
  const rawTotal = widths.reduce((sum, w) => sum + w, 0) + spacing * Math.max(0, chars.length - 1);
  const scale = rawTotal > maxWidth && maxWidth > 0 ? maxWidth / rawTotal : 1;
  ctx.save();
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  let x = centerX - (rawTotal * scale) / 2;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], x, y);
    x += (widths[i] + spacing) * scale;
  }
  ctx.textAlign = prevAlign;
  ctx.restore();
}

// Foil emblem printed cleanly in metallic ink with dual stroke hierarchy
function drawPrintedMark(ctx, key, x, y, ink, fctx = null, fScale = 0.5) {
  const drawOn = (target, scale, stroke, lineWidth, alpha = 1) => {
    target.save();
    target.scale(scale, scale);
    target.translate(x, y);
    target.strokeStyle = stroke;
    target.globalAlpha = alpha;
    target.lineWidth = lineWidth;
    target.lineCap = 'round';
    for (let i = 0; i < 17; i++) {
      const t = i / 16;
      target.beginPath();
      if (key === 'dictation') {
        const h = 24 + 98 * Math.pow(Math.sin(Math.PI * t), 1.5);
        target.ellipse((t - 0.5) * 408, 14 * Math.cos(t * Math.PI), 13 + t * 5, h, -0.23, 0, 2 * Math.PI);
      } else if (key === 'meaning') {
        const px = (t - 0.5) * 185;
        target.moveTo(px - 116, 92 - t * 36);
        target.lineTo(px + 28, -116 + t * 45);
        target.lineTo(px + 115, 94 - t * 34);
      } else if (key === 'recall') {
        target.ellipse((t - 0.5) * 68, 0, 84 + t * 104, 118 - t * 60, -0.56, 0, Math.PI * 2);
      } else if (key === 'review') {
        target.ellipse(0, 0, 38 + t * 156, 25 + t * 92, -0.26, 0.42 + t * 0.48, Math.PI * 2 + 0.12);
      } else if (key === 'mistakes') {
        // Intersecting precision repair arcs + diagonal stitch lines
        const angle = (t - 0.5) * 0.92;
        target.save();
        target.rotate(angle);
        target.ellipse(0, 0, 178 - t * 46, 36 + t * 62, 0, 0.15, Math.PI * 1.85);
        target.restore();
      } else if (key === 'settings') {
        // Precision acoustic aperture / stepped dial ring (cleanly spaced arcs)
        if (i >= 10) continue;
        const r = 42 + i * 13.5;
        target.arc(0, 0, r, i * 0.42, Math.PI * 1.48 + i * 0.42);
      } else {
        const py = (t - 0.5) * 125;
        target.moveTo(-170, py);
        target.quadraticCurveTo(-80, py - 62, 0, py + 29);
        target.quadraticCurveTo(83, py - 62, 170, py);
      }
      target.stroke();
    }
    target.restore();
  };

  drawOn(ctx, 1, ink, 3.2, 0.92);
  drawOn(ctx, 1, '#FFFFFF', 1.15, 0.35);
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 152, 0.25, Math.PI - 0.25);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 152, Math.PI + 0.25, Math.PI * 2 - 0.25);
  ctx.stroke();
  ctx.restore();
  if (fctx) {
    // Shiny bare-foil finish mask: low roughness (G~34), high metalness (B~250)
    drawOn(fctx, fScale, 'rgb(0, 34, 250)', 4.2, 1);
  }
}

function paintCanCanvas(canvas, finishCanvas, can, interactiveState = {}) {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d');
  const fctx = finishCanvas.getContext('2d');
  const fScale = finishCanvas.width / W;
  const theme = CAN_THEMES[can.key] ?? CAN_THEMES.dictation;
  const entry = can.entry;
  const faceW = W / 3;

  // Base anodized lacquer coat + radial studio luminosity + finish map (G: ~98 roughness, B: ~202 metalness)
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, theme.top);
  bg.addColorStop(0.45, theme.mid);
  bg.addColorStop(0.84, theme.deep);
  bg.addColorStop(1, '#08090D');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Delicate center-facet anodized pearl illumination halo behind Hero word
  const centerGlow = ctx.createRadialGradient(faceW * 0.5, H * 0.44, 20, faceW * 0.5, H * 0.44, faceW * 0.72);
  centerGlow.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  centerGlow.addColorStop(0.55, 'rgba(255, 255, 255, 0.03)');
  centerGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, faceW, H);

  fctx.fillStyle = 'rgb(0, 98, 202)';
  fctx.fillRect(0, 0, finishCanvas.width, finishCanvas.height);

  // Subtle horizontal anodized micro-band luminosity + ambient occlusion seam shadows
  const topAO = ctx.createLinearGradient(0, 0, 0, 44);
  topAO.addColorStop(0, 'rgba(4, 6, 10, 0.48)');
  topAO.addColorStop(1, 'rgba(4, 6, 10, 0)');
  ctx.fillStyle = topAO;
  ctx.fillRect(0, 0, W, 44);

  const botAO = ctx.createLinearGradient(0, H - 46, 0, H);
  botAO.addColorStop(0, 'rgba(4, 6, 10, 0)');
  botAO.addColorStop(1, 'rgba(4, 6, 10, 0.56)');
  ctx.fillStyle = botAO;
  ctx.fillRect(0, H - 46, W, 46);

  // Machined metallic foil trim bands near top shoulder & bottom heel
  const topTrim = ctx.createLinearGradient(0, 0, W, 0);
  topTrim.addColorStop(0, 'rgba(255,255,255,0.28)');
  topTrim.addColorStop(0.5, 'rgba(255,255,255,0.72)');
  topTrim.addColorStop(1, 'rgba(255,255,255,0.28)');
  ctx.fillStyle = topTrim;
  ctx.fillRect(0, 26, W, 3.5);
  ctx.fillRect(0, H - 30, W, 3.5);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(0, 34, W, 1.5);
  ctx.fillRect(0, H - 36, W, 1.5);

  fctx.save();
  fctx.scale(fScale, fScale);
  fctx.fillStyle = 'rgb(0, 28, 252)';
  fctx.fillRect(0, 24, W, 8);
  fctx.fillRect(0, H - 33, W, 8);

  // Architectural vertical grid rules dividing the 3 cylinder facets (chrome foil gleam)
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  fctx.strokeStyle = 'rgb(0, 42, 244)';
  fctx.lineWidth = 3;
  for (let i = 0; i <= 3; i++) {
    const x = i * faceW;
    ctx.beginPath();
    ctx.moveTo(x, 42);
    ctx.lineTo(x, H - 42);
    ctx.stroke();
    fctx.beginPath();
    fctx.moveTo(x, 42);
    fctx.lineTo(x, H - 42);
    fctx.stroke();
  }
  fctx.restore();

  // ---- FACET 0: HERO WORD FRONT ----
  const center = faceW / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = theme.accent;
  ctx.font = '500 24px "JetBrains Mono", monospace';
  drawTrackedText(ctx, `CET-6 · #${String(entry.id).padStart(3, '0')}`, center, 118, 2.6, faceW * 0.78);

  // Fine registration dots flanking top code
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.arc(108, 109, 4, 0, Math.PI * 2);
  ctx.arc(faceW - 108, 109, 4, 0, Math.PI * 2);
  ctx.fill();

  drawPrintedMark(ctx, can.key, center, 344, theme.accent, fctx, fScale);

  // Hero Word in luminescent matte silkscreen pearl ink with fine shadow depth
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#FFFDF7';
  ctx.font = '600 144px "Cormorant Garamond", Georgia, serif';
  const titleWidth = faceW * 0.87;
  const titleSize = Math.min(144, Math.floor(144 * titleWidth / Math.max(1, ctx.measureText(entry.word).width)));
  ctx.font = '600 ' + titleSize + 'px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(entry.word, center, 594, titleWidth);
  ctx.restore();

  fctx.save();
  fctx.scale(fScale, fScale);
  fctx.textAlign = 'center';
  fctx.fillStyle = 'rgb(0, 152, 62)';
  fctx.font = '600 ' + titleSize + 'px "Cormorant Garamond", Georgia, serif';
  fctx.fillText(entry.word, center, 594, titleWidth);
  fctx.fillStyle = 'rgb(0, 32, 252)';
  fctx.fillRect(center - 54, 742, 108, 4);
  fctx.restore();

  ctx.fillStyle = theme.accent;
  ctx.font = '500 30px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(entry.phonetic, center, 668, titleWidth);

  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  ctx.fillRect(center - 132, 743, 58, 1.5);
  ctx.fillRect(center + 74, 743, 58, 1.5);
  ctx.fillStyle = theme.accent;
  ctx.fillRect(center - 54, 742, 108, 3.5);

  ctx.font = '700 44px "Barlow Condensed", sans-serif';
  drawTrackedText(ctx, can.mark, center, 818, 7.5, faceW * 0.82);
  ctx.fillStyle = '#FFFBF2';
  ctx.font = '600 32px "Noto Serif SC", "Noto Sans SC", serif';
  drawTrackedText(ctx, can.label, center, 876, 4.5, faceW * 0.82);

  // Tiny collector edition stamp near base of Facet 0
  ctx.fillStyle = 'rgba(255,255,255,0.56)';
  ctx.font = '400 17px "JetBrains Mono", monospace';
  drawTrackedText(ctx, 'WORDCAN STUDIO · 330ML', center, H - 64, 2.2, faceW * 0.82);

  // ---- FACET 1: NUTRITION / WORD FACTS SPEC TABLE ----
  const f1 = faceW;
  const pad = 48;
  const boxX = f1 + pad;
  const boxW = faceW - pad * 2;
  ctx.fillStyle = 'rgba(7, 9, 13, 0.38)';
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(boxX, 90, boxW, H - 180, 24);
  ctx.fill();
  ctx.stroke();

  // Silkscreen matte dark card interior with bright foil outline
  fctx.save();
  fctx.scale(fScale, fScale);
  fctx.fillStyle = 'rgb(0, 136, 68)';
  fctx.strokeStyle = 'rgb(0, 34, 248)';
  fctx.lineWidth = 5;
  fctx.beginPath();
  fctx.roundRect(boxX, 90, boxW, H - 180, 24);
  fctx.fill();
  fctx.stroke();
  fctx.restore();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.font = '800 52px "Barlow Condensed", "Plus Jakarta Sans", sans-serif';
  ctx.fillText('WORD FACTS', boxX + 36, 172);
  ctx.fillStyle = theme.accent;
  ctx.font = '700 27px "Noto Sans SC", sans-serif';
  ctx.fillText('词汇配方与板块参数', boxX + 36, 214);

  ctx.textAlign = 'right';
  ctx.font = '500 21px "JetBrains Mono", monospace';
  ctx.fillText(can.mark, boxX + boxW - 36, 170);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(boxX + 32, 238, boxW - 64, 8);

  const drawSpecRow = (y, left, right) => {
    ctx.fillStyle = 'rgba(255,255,255,0.74)';
    ctx.textAlign = 'left';
    ctx.font = '400 25px "JetBrains Mono", monospace';
    ctx.fillText(left, boxX + 36, y);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'right';
    ctx.font = '500 27px "JetBrains Mono", monospace';
    ctx.fillText(right, boxX + boxW - 36, y);
    ctx.fillStyle = 'rgba(255,255,255,0.26)';
    ctx.fillRect(boxX + 36, y + 22, boxW - 72, 2);
  };

  drawSpecRow(300, '原表序号', `#${entry.id}`);
  drawSpecRow(376, '真题考频', `${entry.frequency} 次`);
  drawSpecRow(452, '国际音标', entry.phonetic);

  // Interactive Mode Centerpiece inside Nutrition Box
  const panelY = 516;
  const panelH = 282;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(boxX + 32, panelY, boxW - 64, panelH, 16);
  ctx.fill();
  ctx.stroke();

  const pcx = boxX + boxW / 2;
  ctx.textAlign = 'center';
  if (can.key === 'dictation') {
    const playing = interactiveState.audioState === 'playing';
    const heights = playing ? [92, 46, 118, 64, 126, 54, 96] : [40, 62, 48, 76, 48, 62, 40];
    ctx.fillStyle = playing ? '#C9F2E8' : '#FFFFFF';
    heights.forEach((h, i) => {
      const rx = pcx - 102 + i * 32;
      ctx.beginPath();
      ctx.roundRect(rx, panelY + 120 - h / 2, 14, h, 7);
      ctx.fill();
    });
    ctx.font = '500 25px "JetBrains Mono", monospace';
    ctx.fillStyle = theme.accent;
    ctx.fillText(playing ? 'PLAYING AUDIO STREAM' : 'DUAL SOURCE MP3 / TTS', pcx, panelY + 236);
  } else if (can.key === 'meaning') {
    const letters = [...entry.word];
    const missIdx = Math.min(3, letters.length - 1);
    const showDiff = interactiveState.diffShown === true;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillStyle = theme.accent;
    ctx.fillText(showDiff ? '字母级漏字自动纠错' : '原始误拼输入预览', pcx, panelY + 58);

    const tileW = 44;
    const gap = 8;
    const shown = showDiff ? letters : letters.filter((_, i) => i !== missIdx);
    const totalW = shown.length * tileW + (shown.length - 1) * gap;
    let sx = pcx - totalW / 2;
    shown.forEach((ch, idx) => {
      const isMissing = showDiff && idx === missIdx;
      ctx.fillStyle = isMissing ? '#C8F7D9' : 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.roundRect(sx, panelY + 104, tileW, 74, 10);
      ctx.fill();
      ctx.fillStyle = isMissing ? '#0E3B25' : '#FFFFFF';
      ctx.font = '700 38px "JetBrains Mono", monospace';
      ctx.fillText(ch, sx + tileW / 2, panelY + 154);
      sx += tileW + gap;
    });
    ctx.font = '500 22px "Noto Sans SC", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fillText(entry.meaning, pcx, panelY + 238, boxW - 96);
  } else if (can.key === 'recall') {
    const revealed = interactiveState.revealed === true;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillStyle = theme.accent;
    ctx.fillText(revealed ? 'REFERENCE SENSE REVEALED' : 'RECALL BEFORE REVEAL', pcx, panelY + 56);
    if (revealed) {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 36px "Noto Sans SC", sans-serif';
      const lines = wrapCjkText(ctx, entry.meaning, boxW - 110).slice(0, 2);
      lines.forEach((ln, idx) => ctx.fillText(ln, pcx, panelY + 144 + idx * 54));
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.roundRect(boxX + 68, panelY + 96, boxW - 136, 98, 12);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.font = '500 27px "Noto Sans SC", sans-serif';
      ctx.fillText('已遮蔽释义 · 点击揭示', pcx, panelY + 156);
    }
  } else if (can.key === 'review') {
    const steps = ['10m', '1d', '3d', '7d', '14d'];
    const sw = 88;
    const sgap = 12;
    const total = steps.length * sw + (steps.length - 1) * sgap;
    let sx = pcx - total / 2;
    steps.forEach((st, i) => {
      ctx.fillStyle = i === 0 ? '#FFFFFF' : 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.roundRect(sx, panelY + 70, sw, 82, 12);
      ctx.fill();
      ctx.fillStyle = i === 0 ? '#18181A' : '#FFFFFF';
      ctx.font = '600 28px "JetBrains Mono", monospace';
      ctx.fillText(st, sx + sw / 2, panelY + 122);
      sx += sw + sgap;
    });
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '500 25px "Noto Sans SC", sans-serif';
    ctx.fillText(can.note || '', pcx, panelY + 224, boxW - 96);
  } else if (can.key === 'mistakes') {
    const wrongCount = can.meta?.wrongCount ?? 0;
    ctx.fillStyle = theme.accent;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText(wrongCount ? 'WRONG WORDS ARCHIVE' : 'CLEAN RECORD STATUS', pcx, panelY + 56);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 66px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(wrongCount ? `${wrongCount} 词待巩固` : '0 错误', pcx, panelY + 154);
    ctx.fillStyle = 'rgba(255,255,255,0.84)';
    ctx.font = '500 25px "Noto Sans SC", sans-serif';
    ctx.fillText(can.note || '记录历史拼错与遗忘词条', pcx, panelY + 228, boxW - 96);
  } else if (can.key === 'settings') {
    const pills = can.meta?.pills ?? ['每日 40 词', '语速 0.85×', '上限 20 词'];
    ctx.fillStyle = theme.accent;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText('RHYTHM · VOICE · BACKUP', pcx, panelY + 56);
    const pw = 154;
    const pgap = 12;
    const total = pills.length * pw + (pills.length - 1) * pgap;
    let px = pcx - total / 2;
    pills.forEach((pill, idx) => {
      ctx.fillStyle = idx === 0 ? '#F3E0C6' : 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.roundRect(px, panelY + 94, pw, 72, 12);
      ctx.fill();
      ctx.fillStyle = idx === 0 ? '#18181A' : '#FFFFFF';
      ctx.font = '600 22px "Noto Sans SC", sans-serif';
      ctx.fillText(pill, px + pw / 2, panelY + 139, pw - 12);
      px += pw + pgap;
    });
    ctx.fillStyle = 'rgba(255,255,255,0.84)';
    ctx.font = '500 24px "Noto Sans SC", sans-serif';
    ctx.fillText(can.note || '个性化节奏与 JSON 备份', pcx, panelY + 230, boxW - 96);
  } else {
    ctx.fillStyle = theme.accent;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText(`ACTIVE SPECIMEN · #${entry.id}`, pcx, panelY + 60);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 58px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(entry.word, pcx, panelY + 146, boxW - 96);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = '500 27px "Noto Sans SC", sans-serif';
    const lines = wrapCjkText(ctx, entry.meaning, boxW - 110).slice(0, 2);
    lines.forEach((ln, idx) => ctx.fillText(ln, pcx, panelY + 210 + idx * 42));
  }

  // Micro barcode strip inside Facet 1 footer
  const bxStart = pcx - 135;
  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  for (let b = 0; b < 38; b++) {
    const bw = (b % 5 === 0) ? 5 : (b % 3 === 0 ? 3 : 1.5);
    ctx.fillRect(bxStart + b * 7.2, H - 156, bw, 22);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.font = '400 20px "JetBrains Mono", monospace';
  ctx.fillText(`CET-6 WORDSPACE · LOT ${can.mark}`, pcx, H - 110);

  // ---- FACET 2: CONTEXT & PORTAL BACK ----
  const f2 = faceW * 2;
  const c2 = f2 + faceW / 2;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.font = 'italic 600 240px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText('“', f2 + 34, 240);

  ctx.fillStyle = theme.accent;
  ctx.font = '500 25px "JetBrains Mono", monospace';
  ctx.fillText('03 / CONTEXT EXAMPLE', f2 + 54, 96);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 39px "Plus Jakarta Sans", sans-serif';
  const exLines = wrapText(ctx, entry.example, faceW - 108).slice(0, 5);
  exLines.forEach((line, idx) => {
    ctx.fillText(line, f2 + 54, 304 + idx * 58);
  });

  const trStartY = 304 + exLines.length * 58 + 38;
  ctx.fillStyle = theme.accent;
  ctx.font = '600 31px "Noto Serif SC", "Noto Sans SC", serif';
  const trLines = wrapCjkText(ctx, entry.translation || '暂无配套例句', faceW - 108).slice(0, 4);
  trLines.forEach((line, idx) => {
    ctx.fillText(line, f2 + 54, trStartY + idx * 48);
  });

  // Bottom editorial signature + Foil Divider
  ctx.strokeStyle = 'rgba(255,255,255,0.36)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(f2 + 54, H - 154);
  ctx.lineTo(f2 + faceW - 54, H - 154);
  ctx.stroke();

  fctx.save();
  fctx.scale(fScale, fScale);
  fctx.fillStyle = 'rgb(0, 146, 60)';
  fctx.fillRect(f2 + 38, 250, faceW - 76, 520);
  fctx.fillStyle = 'rgb(0, 32, 248)';
  fctx.fillRect(f2 + 54, H - 156, faceW - 108, 4);
  fctx.restore();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 34px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${entry.word}  ·  ${can.label}`, c2, H - 98);
}

function createStarSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.12, 'rgba(255, 252, 245, 0.96)');
  g.addColorStop(0.30, 'rgba(220, 232, 255, 0.42)');
  g.addColorStop(0.62, 'rgba(148, 178, 255, 0.10)');
  g.addColorStop(1, 'rgba(148, 178, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  // Fine 4-point optical diffraction rays so luminous stars shimmer crisply
  ctx.save();
  ctx.translate(64, 64);
  for (let rot = 0; rot < 2; rot++) {
    ctx.rotate(Math.PI / 2);
    const ray = ctx.createLinearGradient(-56, 0, 56, 0);
    ray.addColorStop(0, 'rgba(255,255,255,0)');
    ray.addColorStop(0.44, 'rgba(255,252,240,0.28)');
    ray.addColorStop(0.5, 'rgba(255,255,255,0.85)');
    ray.addColorStop(0.56, 'rgba(255,252,240,0.28)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = ray;
    ctx.fillRect(-56, -1.6, 112, 3.2);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNebulaGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.84)');
  g.addColorStop(0.32, 'rgba(225, 234, 255, 0.34)');
  g.addColorStop(0.68, 'rgba(136, 166, 248, 0.10)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGalaxyField(scene) {
  const starTex = createStarSpriteTexture();
  const nebulaTex = createNebulaGlowTexture();
  const root = new THREE.Group();
  root.position.set(0, 0.35, -8.8);
  scene.add(root);

  let seed = 918273;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const gauss = () => ((rand() + rand() + rand()) / 3 - 0.5) * 2;

  // 1. Deep Celestial Star Dome (640 stars spanning wide & portrait angles)
  const deepCount = 640;
  const deepPos = new Float32Array(deepCount * 3);
  const deepCol = new Float32Array(deepCount * 3);
  const palette = [
    new THREE.Color('#FFFDF6'),
    new THREE.Color('#DCE7FF'),
    new THREE.Color('#F5D7A2'),
    new THREE.Color('#AFC5FF'),
    new THREE.Color('#B5EFE3')
  ];
  for (let i = 0; i < deepCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const radius = 14 + rand() * 24;
    deepPos[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    deepPos[i * 3 + 1] = radius * Math.cos(phi) * 0.66;
    deepPos[i * 3 + 2] = -Math.abs(radius * Math.sin(phi) * Math.sin(theta)) * 0.85 - 2;
    const c = palette[Math.floor(rand() * palette.length)];
    const lum = 0.6 + rand() * 0.4;
    deepCol[i * 3] = c.r * lum;
    deepCol[i * 3 + 1] = c.g * lum;
    deepCol[i * 3 + 2] = c.b * lum;
  }
  const deepGeo = new THREE.BufferGeometry();
  deepGeo.setAttribute('position', new THREE.BufferAttribute(deepPos, 3));
  deepGeo.setAttribute('color', new THREE.BufferAttribute(deepCol, 3));
  const deepMat = new THREE.PointsMaterial({
    map: starTex,
    size: 0.28,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  const deepStars = new THREE.Points(deepGeo, deepMat);
  root.add(deepStars);

  // 2. Swirling Milky-Way River Streams + Hero Central Celestial Band (visible on Desktop & Mobile)
  function buildStream({ count, size, radiusX, radiusZ, tiltZ, tiltX, spread, opacity, colA, colB }) {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const cA = new THREE.Color(colA);
    const cB = new THREE.Color(colB);
    const tmp = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const arm = (i % 2) * Math.PI;
      const angle = u * Math.PI * 3.6 + arm;
      const rScale = 0.22 + Math.pow(u, 0.78) * 0.94;
      const band = gauss() * spread * (0.45 + u * 0.85);
      const lift = Math.sin(angle * 1.45) * 1.85 + gauss() * (spread * 0.44);
      pos[i * 3] = Math.cos(angle) * radiusX * rScale + band;
      pos[i * 3 + 1] = lift;
      pos[i * 3 + 2] = Math.sin(angle) * radiusZ * rScale + gauss() * (spread * 0.65);

      const mix = rand();
      tmp.copy(cA).lerp(cB, mix);
      const br = 0.68 + rand() * 0.32;
      col[i * 3] = tmp.r * br;
      col[i * 3 + 1] = tmp.g * br;
      col[i * 3 + 2] = tmp.b * br;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      map: starTex,
      size,
      vertexColors: true,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true
    });
    const points = new THREE.Points(geo, mat);
    points.rotation.set(tiltX, 0, tiltZ);
    root.add(points);
    return { geo, mat, points };
  }

  const primaryRiver = buildStream({
    count: 720,
    size: 0.34,
    radiusX: 16.5,
    radiusZ: 9.2,
    tiltX: 0.36,
    tiltZ: 0.30,
    spread: 1.5,
    opacity: 0.94,
    colA: '#FFF9ED',
    colB: '#F2C98A'
  });

  const secondaryRiver = buildStream({
    count: 520,
    size: 0.46,
    radiusX: 18.2,
    radiusZ: 10.4,
    tiltX: 0.44,
    tiltZ: -0.24,
    spread: 2.25,
    opacity: 0.68,
    colA: '#B5CEFF',
    colB: '#7CECE0'
  });

  // Compact inner orbital stardust crown passing directly behind the central can across portrait & wide viewports
  const centralCrown = buildStream({
    count: 340,
    size: 0.36,
    radiusX: 8.6,
    radiusZ: 6.2,
    tiltX: 0.56,
    tiltZ: 0.42,
    spread: 0.95,
    opacity: 0.92,
    colA: '#FFFDF7',
    colB: '#E7C284'
  });

  // 3. Soft Volumetric Cosmic Halo Planes reacting subtly to active can theme
  const haloGeo = new THREE.PlaneGeometry(30, 17);
  const haloMatA = new THREE.MeshBasicMaterial({
    map: nebulaTex,
    color: new THREE.Color('#6F8CFF'),
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const haloA = new THREE.Mesh(haloGeo, haloMatA);
  haloA.position.set(0, 0.25, -4.8);
  haloA.rotation.z = 0.28;
  root.add(haloA);

  const haloMatB = new THREE.MeshBasicMaterial({
    map: nebulaTex,
    color: new THREE.Color('#E5B472'),
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const haloB = new THREE.Mesh(haloGeo, haloMatB);
  haloB.position.set(-1.8, -0.35, -6.5);
  haloB.rotation.z = -0.32;
  root.add(haloB);

  const nebulaTarget = new THREE.Color();

  return {
    update({ t, dt, snap, pointerShift, pBlend, activeTheme }) {
      const flowSpeed = snap ? 0 : (1 + pBlend * 4.8);
      if (!snap) {
        deepStars.rotation.y = t * 0.014 + pointerShift * 0.045;
        deepStars.rotation.x = Math.sin(t * 0.15) * 0.028;
        primaryRiver.points.rotation.y += dt * 0.062 * flowSpeed;
        primaryRiver.points.rotation.z = 0.30 + Math.sin(t * 0.22) * 0.045 + pointerShift * 0.032;
        secondaryRiver.points.rotation.y -= dt * 0.042 * flowSpeed;
        secondaryRiver.points.rotation.z = -0.24 + Math.cos(t * 0.18) * 0.038 - pointerShift * 0.025;
        centralCrown.points.rotation.y += dt * 0.095 * flowSpeed;
        centralCrown.points.rotation.z = 0.42 + Math.sin(t * 0.28) * 0.05;
      }

      root.position.z = -8.8 + pBlend * 6.4;
      const stretch = 1 + pBlend * 0.24;
      root.scale.set(stretch, stretch, 1 + pBlend * 0.36);

      deepMat.opacity = 0.82 + (snap ? 0 : Math.sin(t * 1.15) * 0.08);
      primaryRiver.mat.opacity = 0.90 + (snap ? 0 : Math.cos(t * 0.95) * 0.07);
      centralCrown.mat.opacity = 0.86 + (snap ? 0 : Math.sin(t * 1.35) * 0.1);

      nebulaTarget.set(activeTheme.light);
      haloMatA.color.lerp(nebulaTarget, snap ? 1 : Math.min(1, dt * 3.8));
      haloMatA.opacity = 0.26 + pBlend * 0.2;
      haloA.position.x = pointerShift * 0.78;
      haloB.position.x = -1.8 - pointerShift * 0.58;
    },
    dispose() {
      deepGeo.dispose();
      deepMat.dispose();
      primaryRiver.geo.dispose();
      primaryRiver.mat.dispose();
      secondaryRiver.geo.dispose();
      secondaryRiver.mat.dispose();
      centralCrown.geo.dispose();
      centralCrown.mat.dispose();
      haloGeo.dispose();
      haloMatA.dispose();
      haloMatB.dispose();
      starTex.dispose();
      nebulaTex.dispose();
    }
  };
}

export function createWordCan3D({ container, cans, initialActive = 0, onCanClick, onFacetSettled }) {
  if (typeof window === 'undefined' || !container) return null;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
  } catch {
    return null;
  }
  if (!renderer.getContext()) return null;

  const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const prefersReduced = () => motionPreference?.matches === true;

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'wordcan-webgl-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 95);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envTarget = pmrem.fromScene(envScene, 0.032);
  scene.environment = envTarget.texture;
  envScene.traverse(obj => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });

  // Sculpted starlight celestial + architectural studio lighting
  const skyFill = new THREE.HemisphereLight(0xa4baff, 0x07080f, 0.56);
  scene.add(skyFill);

  const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.9);
  keyLight.position.set(-4.5, 6.4, 7.6);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xd8e8ff, 2.65);
  rimLight.position.set(5.6, 4.2, -5.2);
  scene.add(rimLight);

  const crownLight = new THREE.PointLight(0xfff9ee, 2.35, 13, 1.5);
  crownLight.position.set(0.2, 4.2, 1.8);
  scene.add(crownLight);

  const accentLight = new THREE.PointLight(0xe86d4e, 3.6, 18, 1.4);
  accentLight.position.set(2.4, -2.0, 4.8);
  scene.add(accentLight);

  const galaxy = createGalaxyField(scene);

  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 512;
  floorCanvas.height = 256;
  const fctx = floorCanvas.getContext('2d');
  const fgrad = fctx.createRadialGradient(256, 128, 10, 256, 128, 224);
  fgrad.addColorStop(0, 'rgba(255,255,255,0.22)');
  fgrad.addColorStop(0.48, 'rgba(255,255,255,0.06)');
  fgrad.addColorStop(1, 'rgba(255,255,255,0)');
  fctx.fillStyle = fgrad;
  fctx.fillRect(0, 0, 512, 256);
  const floorTex = new THREE.CanvasTexture(floorCanvas);
  const floorGeo = new THREE.PlaneGeometry(12.4, 5.4);
  const floorMat = new THREE.MeshBasicMaterial({
    map: floorTex,
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    opacity: 0.44
  });
  const floorDisc = new THREE.Mesh(floorGeo, floorMat);
  floorDisc.rotation.x = -Math.PI / 2;
  floorDisc.position.y = -1.62;
  scene.add(floorDisc);

  const sharedGeos = createSharedCanGeometries();
  const maps = createProceduralMaps();

  const metalMaterial = new THREE.MeshStandardMaterial({
    color: 0xeef2f7,
    metalness: 0.98,
    roughness: 0.17,
    roughnessMap: maps.brushTex,
    bumpMap: maps.brushTex,
    bumpScale: 0.0028,
    envMapIntensity: 1.65
  });

  const mouthMaterial = new THREE.MeshStandardMaterial({
    color: 0x16181d,
    metalness: 0.52,
    roughness: 0.56
  });

  const scoreRingMaterial = new THREE.MeshStandardMaterial({
    color: 0x3b4048,
    metalness: 0.85,
    roughness: 0.28
  });

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);

  const canRigs = cans.map((can, idx) => {
    const rootGroup = new THREE.Group();
    const tiltGroup = new THREE.Group();
    const spinGroup = new THREE.Group();
    rootGroup.add(tiltGroup);
    tiltGroup.add(spinGroup);

    const shell = new THREE.Mesh(sharedGeos.shellGeo, metalMaterial);
    spinGroup.add(shell);

    // Lid score ring, recessed opening, stay-on pull-tab & central rivet
    const scoreRing = new THREE.Mesh(sharedGeos.scoreRingGeo, scoreRingMaterial);
    scoreRing.position.set(0, 1.466, 0);
    spinGroup.add(scoreRing);

    const mouth = new THREE.Mesh(sharedGeos.mouthGeo, mouthMaterial);
    mouth.position.set(0, 1.466, 0.25);
    mouth.scale.set(0.74, 1, 1.05);
    spinGroup.add(mouth);

    const tab = new THREE.Mesh(sharedGeos.tabGeo, metalMaterial);
    tab.position.set(0, 1.474, -0.02);
    tab.rotation.x = -0.04;
    spinGroup.add(tab);

    const rivet = new THREE.Mesh(sharedGeos.rivetGeo, metalMaterial);
    rivet.position.set(0, 1.482, -0.08);
    spinGroup.add(rivet);

    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;

    const finishCanvas = document.createElement('canvas');
    finishCanvas.width = 1024;
    finishCanvas.height = 512;
    const finishTex = new THREE.CanvasTexture(finishCanvas);
    finishTex.anisotropy = Math.min(4, maxAnisotropy);

    const sleeveMat = new THREE.MeshPhysicalMaterial({
      map: texture,
      metalness: 0.94,
      roughness: 1.0,
      roughnessMap: finishTex,
      metalnessMap: finishTex,
      clearcoat: 0.62,
      clearcoatRoughness: 0.16,
      clearcoatNormalMap: maps.dropletNormalTex,
      clearcoatNormalScale: new THREE.Vector2(0.15, 0.15),
      bumpMap: maps.brushTex,
      bumpScale: 0.0018,
      envMapIntensity: 1.38
    });

    const sleeve = new THREE.Mesh(sharedGeos.sleeveGeo, sleeveMat);
    spinGroup.add(sleeve);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: maps.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9
    });
    const shadow = new THREE.Mesh(sharedGeos.shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -1.60;
    rootGroup.add(shadow);

    // Hit proxy mesh for crisp raycast selection
    sleeve.userData.canIndex = idx;
    shell.userData.canIndex = idx;

    scene.add(rootGroup);

    const interactiveState = { audioState: 'idle', diffShown: false, revealed: false };
    paintCanCanvas(canvas, finishCanvas, can, interactiveState);
    texture.needsUpdate = true;
    finishTex.needsUpdate = true;

    return {
      can,
      index: idx,
      shell,
      sleeve,
      rootGroup,
      tiltGroup,
      spinGroup,
      sleeveMat,
      shadowMat,
      canvas,
      finishCanvas,
      texture,
      finishTex,
      interactiveState,
      springs: {
        y: { v: 0, vel: 0 },
        tiltX: { v: 0, vel: 0 },
        tiltZ: { v: 0, vel: 0 },
        spinY: { v: -Math.PI / 3, vel: 0 }
      },
      spinOffset: 0
    };
  });

  // Animation & camera targets
  let active = initialActive;
  let lineupTarget = initialActive;
  let dragOrigin = initialActive;
  let lineupOffset = 0;
  const lineup = { v: initialActive, vel: 0 };
  const focusBlend = { v: 0, vel: 0 };
  const portalBlend = { v: 0, vel: 0 };
  let portalActive = false;
  let portalTarget = initialActive;
  let focused = false;
  let facet = 0;
  let hoverCan = -1;
  let pointerShift = 0;
  let width = 1200;
  let height = 560;
  let destroyed = false;
  let inViewport = true;
  let rafId = 0;
  let lastTime = performance.now();

  const camSprings = {
    y: { v: 0.72, vel: 0 },
    z: { v: 10.6, vel: 0 },
    lookY: { v: -0.04, vel: 0 }
  };

  function repaintCan(index) {
    const rig = canRigs[index];
    if (!rig) return;
    paintCanCanvas(rig.canvas, rig.finishCanvas, rig.can, rig.interactiveState);
    rig.texture.needsUpdate = true;
    rig.finishTex.needsUpdate = true;
    requestFrame();
  }

  function repaintAll() {
    canRigs.forEach((_, idx) => repaintCan(idx));
  }

  // Repaint cleanly once self-hosted fonts finish loading
  document.fonts?.ready?.then(() => {
    if (!destroyed) repaintAll();
  });

  function updateSize() {
    if (destroyed) return;
    const rect = container.getBoundingClientRect();
    width = Math.max(1, rect.width || container.clientWidth || 900);
    height = Math.max(1, rect.height || container.clientHeight || 520);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestFrame();
  }

  const ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(updateSize)
    : null;
  ro?.observe(container);
  window.addEventListener('resize', updateSize, { passive: true });
  updateSize();

  // Drag-to-spin & Raycast clicking
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const hitMeshes = canRigs.flatMap(r => [r.sleeve, r.shell]);

  let isDragging = false;
  let dragPointerId = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragMoved = false;
  let dragStartSpinOffset = 0;
  let lastDragX = 0;
  let dragVelocity = 0;

  function pickCanAt(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    for (const hit of hits) {
      const idx = hit.object.userData.canIndex ?? -1;
      if (idx === -1) continue;
      if (focused && idx !== active) continue;
      if (!canRigs[idx]?.rootGroup.visible) continue;
      return idx;
    }
    return -1;
  }

  function onPointerDown(ev) {
    if (portalActive || !ev.isPrimary || ev.button !== 0 || dragPointerId !== null) return;
    dragPointerId = ev.pointerId;
    isDragging = true;
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    lastDragX = ev.clientX;
    dragMoved = false;
    dragVelocity = 0;

    if (focused) {
      const rig = canRigs[active];
      const base = -Math.PI / 3 - facet * (2 * Math.PI / 3);
      dragStartSpinOffset = rig.spinOffset = rig.spinGroup.rotation.y - base;
      renderer.domElement.setPointerCapture?.(ev.pointerId);
      container.classList.add('is-dragging');
    }
  }

  function onPointerMove(ev) {
    if (portalActive || !ev.isPrimary || (isDragging && ev.pointerId !== dragPointerId)) return;
    if (!isDragging) {
      if (ev.pointerType === 'touch' || ev.target !== renderer.domElement) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerShift = THREE.MathUtils.clamp(((ev.clientX - rect.left) / rect.width - 0.5) * 2, -1, 1);
      const hit = pickCanAt(ev.clientX, ev.clientY);
      if (hit !== hoverCan) {
        hoverCan = hit;
        container.classList.toggle('is-can-hover', focused ? hit === active : hit !== -1);
      }
      return;
    }

    const dx = ev.clientX - dragStartX;
    const dy = ev.clientY - dragStartY;
    if (Math.hypot(dx, dy) > 6) dragMoved = true;

    if (focused && Math.abs(dx) > 2) {
      const rig = canRigs[active];
      const deltaStep = ev.clientX - lastDragX;
      dragVelocity = (deltaStep / width) * 9.5;
      rig.spinOffset = dragStartSpinOffset + (dx / Math.min(width, 640)) * Math.PI * 2.2;
      lastDragX = ev.clientX;
      requestFrame();
    }
  }

  function onPointerUp(ev) {
    if (!isDragging || ev.pointerId !== dragPointerId) return;
    isDragging = false;
    dragPointerId = null;
    if (renderer.domElement.hasPointerCapture(ev.pointerId)) renderer.domElement.releasePointerCapture(ev.pointerId);
    container.classList.remove('is-dragging');
    if (ev.type === 'pointercancel') {
      canRigs[active].spinOffset = 0;
      requestFrame();
      return;
    }
    dragMoved ||= Math.hypot(ev.clientX - dragStartX, ev.clientY - dragStartY) > 6;

    if (focused && dragMoved) {
      const rig = canRigs[active];
      const baseAngle = -(Math.PI / 3) - facet * (2 * Math.PI / 3);
      const total = baseAngle + rig.spinOffset + dragVelocity * 0.16;
      const step = (2 * Math.PI) / 3;
      const rawFacet = Math.round((-(Math.PI / 3) - total) / step);
      const nextFacet = ((rawFacet % 3) + 3) % 3;
      rig.spinOffset = 0;
      if (nextFacet !== facet) {
        facet = nextFacet;
        onFacetSettled?.(facet);
      }
      requestFrame();
      return;
    }

    if (!dragMoved) {
      if (focused) canRigs[active].spinOffset = 0;
      const hit = pickCanAt(ev.clientX, ev.clientY);
      if (hit !== -1) onCanClick?.(hit, { x: ev.clientX, y: ev.clientY });
    }
  }

  function onPointerLeave() {
    pointerShift = 0;
    hoverCan = -1;
    container.classList.remove('is-can-hover', 'is-dragging');
  }

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  renderer.domElement.addEventListener('pointerleave', onPointerLeave);

  function requestFrame() {
    if (!rafId && !destroyed && !document.hidden && inViewport) {
      rafId = requestAnimationFrame(animate);
    }
  }

  function resumeVisible() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    lastTime = performance.now();
    requestFrame();
  }
  const visibilityObserver = typeof IntersectionObserver === 'undefined' ? null :
    new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      resumeVisible();
    });
  visibilityObserver?.observe(container);
  document.addEventListener('visibilitychange', resumeVisible);
  motionPreference?.addEventListener('change', resumeVisible);
  const themeColor = new THREE.Color();

  function animate(now) {
    rafId = 0;
    if (destroyed) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const snap = prefersReduced();
    const t = now * 0.001;
    if (!snap) requestFrame();
    if (lineupOffset === 0) springStep(lineup, lineupTarget, 175, 22, dt, snap);
    springStep(focusBlend, focused ? 1 : 0, 108, 17.5, dt, snap);
    springStep(portalBlend, portalActive ? 1 : 0, 118, 15, dt, snap);
    const blend = THREE.MathUtils.clamp(focusBlend.v, 0, 1);
    const pBlend = THREE.MathUtils.clamp(portalBlend.v, 0, 1.15);

    const narrow = width < 680;
    const baseCamY = focused ? (narrow ? 0.36 : 0.48) : (narrow ? 0.50 : 0.72);
    const baseCamZ = focused ? (narrow ? 5.6 : 7.35) : (narrow ? 6.9 : 10.1);
    const baseLookY = focused ? 0.04 : -0.10;
    const targetCamY = THREE.MathUtils.lerp(baseCamY, 0.22, pBlend);
    const targetCamZ = THREE.MathUtils.lerp(baseCamZ, 4.15, pBlend);
    const targetLookY = THREE.MathUtils.lerp(baseLookY, 0.06, pBlend);

    springStep(camSprings.y, targetCamY, 74, 13, dt, snap);
    springStep(camSprings.z, targetCamZ, 74, 13, dt, snap);
    springStep(camSprings.lookY, targetLookY, 74, 13, dt, snap);

    camera.position.set(focused || snap || portalActive ? 0 : pointerShift * 0.24, camSprings.y.v, camSprings.z.v);
    camera.lookAt(0, camSprings.lookY.v, 0);

    const activeRig = canRigs[portalActive ? portalTarget : active] ?? canRigs[0];
    const activeTheme = CAN_THEMES[activeRig.can.key] ?? CAN_THEMES.dictation;
    themeColor.set(activeTheme.light);
    accentLight.color.lerp(themeColor, snap ? 1 : Math.min(1, dt * 6));
    accentLight.intensity = THREE.MathUtils.lerp(3.6, 9.2, pBlend);
    floorMat.color.lerp(themeColor, snap ? 1 : Math.min(1, dt * 4));
    galaxy.update({ t, dt, snap, pointerShift: focused || portalActive ? 0 : pointerShift, pBlend, activeTheme });

    const arcSpacing = narrow ? 1.88 : 2.12;
    const count = canRigs.length;
    const half = count / 2;

    for (const rig of canRigs) {
      const slot = signedSlot(rig.index - lineup.v, count);
      const distance = Math.abs(slot);
      const isSelected = rig.index === active;
      const isPortalCan = portalActive && rig.index === portalTarget;
      const hovered = !focused && !portalActive && hoverCan === rig.index;
      const side = THREE.MathUtils.smoothstep(distance, 0, 1);
      // Hide outer rear cans cleanly (distance >= 2.75) behind the 5-can front arc
      const rearStart = count <= 5 ? half - 0.5 : 2.05;
      const rearEnd = count <= 5 ? half - 0.025 : 2.75;
      const rear = THREE.MathUtils.smoothstep(distance, rearStart, rearEnd);

      const portalSidePush = portalActive && !isPortalCan ? Math.sign(slot || 1) * 5.2 * pBlend : 0;
      const rearTuck = count > 5 ? -Math.sign(slot) * rear * 1.45 * (1 - blend) : 0;
      const tx = (isPortalCan ? 0 : slot * THREE.MathUtils.lerp(arcSpacing, 11.5, blend) + rearTuck) + portalSidePush;
      const baseTz = THREE.MathUtils.lerp(-distance * 0.88 - rear * 2.2, 0.25 - side * 9.25, blend);
      const tz = isPortalCan
        ? THREE.MathUtils.lerp(baseTz, 2.35, pBlend)
        : baseTz - pBlend * 6.5;

      const lineupY = 0.14 * (1 - side) - distance * 0.095 + (hovered ? 0.16 : 0);
      const baseTy = THREE.MathUtils.lerp(lineupY, (narrow ? 0.06 : 0.16) - side * 0.5, blend)
        + (snap || portalActive ? 0 : Math.sin(t * 1.35 + rig.index * 1.1) * 0.038);
      const ty = isPortalCan ? THREE.MathUtils.lerp(baseTy, 0.06, pBlend) : baseTy;

      const lineupScale = 1.04 - 0.19 * Math.min(1, distance) - 0.14 * Math.max(0, distance - 1);
      const baseScale = (1 - rear) * THREE.MathUtils.lerp(lineupScale, (narrow ? 0.9 : 0.95) * (1 - side), blend);
      const ts = isPortalCan
        ? Math.max(baseScale, 0.95) * THREE.MathUtils.lerp(1, 1.38, pBlend)
        : baseScale * Math.max(0, 1 - pBlend * 1.35);

      const tTiltZ = isPortalCan
        ? 0
        : -slot * THREE.MathUtils.lerp(0.072, 0.16, blend);
      const tTiltX = isPortalCan
        ? -0.09 * pBlend
        : THREE.MathUtils.lerp(0.03 + 0.03 * side, isDragging ? 0.03 : 0.045, blend);

      const baseSpin = focused && isSelected
        ? -(Math.PI / 3) - facet * (2 * Math.PI / 3) + rig.spinOffset + (snap || isDragging ? 0 : pointerShift * 0.11)
        : -(Math.PI / 3) - slot * 0.18 + (snap ? 0 : pointerShift * (0.14 - 0.06 * side));
      const targetSpin = isPortalCan ? baseSpin + pBlend * 3.1 : baseSpin;
      const shadowAlpha = isPortalCan
        ? 0.92 * (1 - pBlend)
        : THREE.MathUtils.lerp(0.92 - 0.28 * distance, 0.95 * (1 - side), blend) * Math.max(0, 1 - pBlend);

      springStep(rig.springs.y, ty, 82, 13.5, dt, snap);
      springStep(rig.springs.tiltX, tTiltX, 90, 14, dt, snap);
      springStep(rig.springs.tiltZ, tTiltZ, 90, 14, dt, snap);

      if (isDragging && focused && isSelected) {
        rig.springs.spinY.v = targetSpin;
        rig.springs.spinY.vel = 0;
      } else {
        let d = (targetSpin - rig.springs.spinY.v) % (Math.PI * 2);
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        const unwrappedTarget = isPortalCan ? rig.springs.spinY.v + pBlend * 0.26 : rig.springs.spinY.v + d;
        springStep(rig.springs.spinY, unwrappedTarget, isPortalCan ? 110 : 78, 12.2, dt, snap);
      }

      rig.rootGroup.position.set(tx, rig.springs.y.v, tz);
      rig.rootGroup.scale.setScalar(Math.max(0.001, ts));
      rig.tiltGroup.rotation.set(rig.springs.tiltX.v, 0, rig.springs.tiltZ.v);
      rig.spinGroup.rotation.y = rig.springs.spinY.v;
      rig.shadowMat.opacity += (shadowAlpha - rig.shadowMat.opacity) * Math.min(1, dt * 8);
      rig.rootGroup.visible = ts > 0.025;
    }

    renderer.render(scene, camera);
  }

  requestFrame();

  return {
    setState({ active: nextActive, focused: nextFocused, facet: nextFacet }) {
      const canChanged = nextActive !== active;
      if (canChanged) lineupTarget += signedSlot(nextActive - active, canRigs.length);
      active = nextActive;
      focused = nextFocused;
      facet = nextFacet;
      if (canChanged) {
        canRigs.forEach(r => { r.spinOffset = 0; });
      }
      requestFrame();
    },
    setLineupOffset(offset) {
      const next = THREE.MathUtils.clamp(offset, -1, 1);
      if (focused || portalActive || prefersReduced() || !next) {
        lineupOffset = 0;
      } else {
        if (!lineupOffset) dragOrigin = lineup.v;
        lineupOffset = next;
        lineup.v = dragOrigin + next;
        lineup.vel = 0;
      }
      requestFrame();
    },
    pulseSpin(index) {
      const rig = canRigs[index];
      if (!rig || prefersReduced()) return;
      rig.springs.spinY.vel = -3.4;
      requestFrame();
    },
    enterPortal(index = active) {
      portalActive = true;
      portalTarget = THREE.MathUtils.clamp(index, 0, canRigs.length - 1);
      const rig = canRigs[portalTarget];
      if (rig && !prefersReduced()) {
        rig.springs.spinY.vel = 5.4;
      }
      requestFrame();
    },
    resetPortal() {
      portalActive = false;
      portalBlend.v = 0;
      portalBlend.vel = 0;
      requestFrame();
    },
    updateCanData(index, updatedCan, interactiveState) {
      const rig = canRigs[index];
      if (!rig) return;
      if (rig.can === updatedCan && (!interactiveState ||
        Object.keys(interactiveState).every(key => interactiveState[key] === rig.interactiveState[key]))) return;
      rig.can = updatedCan;
      if (interactiveState) {
        rig.interactiveState = { ...rig.interactiveState, ...interactiveState };
      }
      repaintCan(index);
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      visibilityObserver?.disconnect();
      document.removeEventListener('visibilitychange', resumeVisible);
      motionPreference?.removeEventListener('change', resumeVisible);
      window.removeEventListener('resize', updateSize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      Object.values(sharedGeos).forEach(g => g.dispose());
      Object.values(maps).forEach(t => t.dispose());
      galaxy.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      floorTex.dispose();
      metalMaterial.dispose();
      mouthMaterial.dispose();
      scoreRingMaterial.dispose();
      canRigs.forEach(r => {
        r.texture.dispose();
        r.finishTex.dispose();
        r.sleeveMat.dispose();
        r.shadowMat.dispose();
      });
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    }
  };
}
