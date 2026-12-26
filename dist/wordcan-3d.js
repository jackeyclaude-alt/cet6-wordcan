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

const TAU = Math.PI * 2;
const FACET = TAU / 3;
const FRONT = -Math.PI / 3; // spin that turns the main label towards the viewer
const COMPACT_WIDTH = 680;
const faceAngle = facet => FRONT - facet * FACET;

// Exact solution of a damped spring, so the feel is the same at 60 Hz, 120 Hz or after a dropped frame.
function springStep(state, target, stiffness, damping, dt, snap = false) {
  if (snap) {
    state.v = target;
    state.vel = 0;
    return;
  }
  const omega = Math.sqrt(stiffness);
  const ratio = damping / (2 * omega);
  const offset = state.v - target;
  if (ratio < 0.999) {
    const sigma = ratio * omega;
    const wave = omega * Math.sqrt(1 - ratio * ratio);
    const decay = Math.exp(-sigma * dt);
    const cos = Math.cos(wave * dt);
    const sin = Math.sin(wave * dt);
    const push = (state.vel + sigma * offset) / wave;
    state.v = target + decay * (offset * cos + push * sin);
    state.vel = decay * (state.vel * cos - (sigma * push + offset * wave) * sin);
    return;
  }
  // Critically damped: the fastest approach that never swings past the target.
  const decay = Math.exp(-omega * dt);
  const push = state.vel + omega * offset;
  state.v = target + (offset + push * dt) * decay;
  state.vel = (state.vel - omega * push * dt) * decay;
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

  // 2. Normal map for the chilled condensation on the lacquer: round beads in three sizes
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
  // Drops that touch would merge, so every bead keeps a gap to its neighbours (measured across the wrap seam too).
  const beads = [];
  const isClear = (x, y, r) => beads.every(bead => {
    const across = Math.abs(bead.x - x);
    return Math.hypot(Math.min(across, DW - across), bead.y - y) > bead.r + r + 1.6;
  });
  for (let tries = 0; tries < 2400 && beads.length < 230; tries++) {
    const kind = rand();
    const r = kind > 0.94 ? 7 + rand() * 3.4 : kind > 0.64 ? 4 + rand() * 2.4 : 2 + rand() * 1.6;
    const x = rand() * DW;
    const y = 42 + rand() * (DH - 84);
    if (isClear(x, y, r)) beads.push({ x, y, r });
  }
  for (const { x: cx, y: cy, r } of beads) {
    const amp = r * 0.44 * fadeMask(cy);
    const rCeil = Math.ceil(r);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      const py = Math.floor(cy + dy);
      if (py < 0 || py >= DH) continue;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const px = ((Math.floor(cx + dx) % DW) + DW) % DW;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        // A parabola meets the wall at a fixed angle, like a real drop; a half sphere would leave a black rim.
        const h = (1 - d2 / (r * r)) * amp;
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
  // The wall is about twice as long as it is tall: two tiles keep the drops round, mipmaps keep far cans from sparkling.
  dropletNormalTex.repeat.set(2, 1);
  dropletNormalTex.minFilter = THREE.LinearMipmapLinearFilter;
  dropletNormalTex.magFilter = THREE.LinearFilter;
  dropletNormalTex.generateMipmaps = true;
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

  // 4. Fade for the mirrored can under the glass stage: gone before the mirrored lettering would start to read
  const fade = document.createElement('canvas');
  fade.width = 4;
  fade.height = 128;
  const mctx = fade.getContext('2d');
  const mgrad = mctx.createLinearGradient(0, 128, 0, 109);
  mgrad.addColorStop(0, '#fff');
  mgrad.addColorStop(0.3, '#8a8a8a');
  mgrad.addColorStop(0.65, '#262626');
  mgrad.addColorStop(1, '#000');
  mctx.fillStyle = mgrad;
  mctx.fillRect(0, 0, 4, 128);
  const mirrorTex = new THREE.CanvasTexture(fade);

  return { brushTex, dropletNormalTex, shadowTex, mirrorTex };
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
  // Pointer picking tests this plain tube instead of the detailed walls
  const proxyGeo = new THREE.CylinderGeometry(0.9, 0.9, 3.14, 20);

  return { shellGeo, sleeveGeo, tabGeo, rivetGeo, mouthGeo, scoreRingGeo, shadowGeo, proxyGeo };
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
  // The artwork is laid out on a 2048 x 1024 sheet; phones print the same sheet at a lower resolution.
  const W = 2048;
  const H = 1024;
  const ctx = canvas.getContext('2d');
  const fctx = finishCanvas.getContext('2d');
  const fScale = finishCanvas.width / W;
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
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

// Every star breathes at its own pace: the phase is an attribute, the clock one shared uniform.
function twinkle(material, clock) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aPhase;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        float glint = 0.5 + 0.5 * sin(uTime * (0.45 + fract(aPhase * 13.7) * 1.9) + aPhase * 6.2831853);
        vColor *= 0.62 + 0.8 * glint * glint;`);
  };
  return material;
}

// Two faint ribbons of dust that drift across the stage behind the cans.
function createStardustRibbons(starTex, clock, pointScale) {
  const perRibbon = 74;
  const seeds = new Float32Array(perRibbon * 2 * 3);
  for (let i = 0; i < perRibbon * 2; i++) {
    seeds[i * 3] = (i % perRibbon) / perRibbon;
    seeds[i * 3 + 1] = i < perRibbon ? 0 : 1;
    seeds[i * 3 + 2] = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uMap: { value: starTex }, uTime: clock, uScale: pointScale, uColor: { value: new THREE.Color('#F2C98A') } },
    vertexShader: `
      uniform float uTime; uniform float uScale;
      varying float vGlow; varying float vWarm;
      void main() {
        float ribbon = position.y, seed = position.z;
        float along = fract(position.x + uTime * mix(0.011, -0.008, ribbon));
        float loose = (seed - 0.5) * (0.5 + 1.5 * along);
        vec3 p = vec3(mix(-9.5, 9.5, along), 0.0, mix(1.6, -1.2, ribbon));
        p.y = mix(1.5, -0.9, ribbon) + sin(along * 5.4 + uTime * 0.13 + ribbon * 2.4) * 1.05 + loose;
        p.z += cos(along * 4.1 + ribbon) * 1.3;
        vWarm = 1.0 - ribbon;
        vGlow = sin(along * 3.14159) * (0.4 + 0.6 * sin(uTime * (0.6 + seed) + seed * 40.0) * sin(seed * 9.0 + uTime * 0.31));
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = (0.07 + 0.12 * seed) * uScale / -view.z;
      }`,
    fragmentShader: `
      uniform sampler2D uMap; uniform vec3 uColor;
      varying float vGlow; varying float vWarm;
      void main() {
        vec4 mote = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(mix(vec3(0.78, 0.88, 1.0), uColor, vWarm) * mote.rgb, mote.a * max(vGlow, 0.0) * 0.6);
        #include <colorspace_fragment>
      }`
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; // positions only exist in the shader
  return { points, material, geometry };
}

function createGalaxyField(scene, clock, pointScale) {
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
  const phases = count => new THREE.BufferAttribute(Float32Array.from({ length: count }, rand), 1);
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
  deepGeo.setAttribute('aPhase', phases(deepCount));
  const deepMat = twinkle(new THREE.PointsMaterial({
    map: starTex,
    size: 0.28,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  }), clock);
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
      // Stored in strides of 7, so drawing only the first part still shows the whole spiral, just thinner.
      const place = (i * 7) % count;
      const u = place / count;
      const arm = (place % 2) * Math.PI;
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
    geo.setAttribute('aPhase', phases(count));
    const mat = twinkle(new THREE.PointsMaterial({
      map: starTex,
      size,
      vertexColors: true,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true
    }), clock);
    const points = new THREE.Points(geo, mat);
    points.rotation.set(tiltX, 0, tiltZ);
    root.add(points);
    return { geo, mat, points, count };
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

  const ribbons = createStardustRibbons(starTex, clock, pointScale);
  root.add(ribbons.points);
  const streams = [primaryRiver, secondaryRiver, centralCrown];

  return {
    starTex,
    glowTex: nebulaTex,
    // Phones draw a thinner sky: same spread, fewer points
    setDensity(share) {
      deepGeo.setDrawRange(0, Math.round(deepCount * share));
      streams.forEach(({ geo, count }) => geo.setDrawRange(0, Math.round(count * share)));
    },
    update({ t, dt, snap, pointerShift, pBlend, stageColor }) {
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

      haloMatA.color.copy(stageColor);
      haloMatA.opacity = 0.26 + pBlend * 0.2 + (snap ? 0 : Math.sin(t * 0.55) * 0.03);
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
      ribbons.geometry.dispose();
      ribbons.material.dispose();
      starTex.dispose();
      nebulaTex.dispose();
    }
  };
}

function createSoftboxTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  const across = ctx.createLinearGradient(0, 0, 64, 0);
  [[0, 0], [0.22, 1], [0.78, 1], [1, 0]].forEach(([at, lit]) => across.addColorStop(at, `rgba(255,255,255,${lit})`));
  ctx.fillStyle = across;
  ctx.fillRect(0, 0, 64, 256);
  ctx.globalCompositeOperation = 'destination-in';
  const along = ctx.createLinearGradient(0, 0, 0, 256);
  [[0, 0], [0.16, 1], [0.84, 1], [1, 0]].forEach(([at, lit]) => along.addColorStop(at, `rgba(0,0,0,${lit})`));
  ctx.fillStyle = along;
  ctx.fillRect(0, 0, 64, 256);
  return new THREE.CanvasTexture(c);
}

/* Studio reflections: the neutral room plus tall softboxes that draw the liquid highlights on the cans.
   A wall that turns by an angle mirrors the room at twice that angle, so a light at -112 degrees shows up
   56 degrees left of the label's centre. Printed words reach about 43 degrees, so the lights frame them. */
function bakeStudio(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = new RoomEnvironment();
  // Lacquer this smooth would show the room's furniture as hard-edged blocks, so only the empty room is kept.
  studio.traverse(node => {
    if (node.material?.isMeshStandardMaterial && node.material.side !== THREE.BackSide) node.visible = false;
  });
  const falloff = createSoftboxTexture();
  const panel = new THREE.PlaneGeometry(1, 1);
  const distance = 3;
  const softbox = (azimuth, spread, reach, intensity, tint) => {
    const material = new THREE.MeshBasicMaterial({
      map: falloff,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    material.color.set(tint).multiplyScalar(intensity);
    const mesh = new THREE.Mesh(panel, material);
    const angle = THREE.MathUtils.degToRad(azimuth);
    const extent = degrees => 2 * distance * Math.tan(THREE.MathUtils.degToRad(degrees));
    mesh.position.set(Math.sin(angle) * distance, 0.12, Math.cos(angle) * distance);
    mesh.scale.set(extent(spread), extent(reach), 1);
    mesh.lookAt(0, 0.12, 0);
    studio.add(mesh);
  };
  softbox(-112, 6.5, 30, 12, '#FFF5E8');
  softbox(-132, 1.6, 26, 13, '#FFFFFF');
  softbox(117, 3, 30, 15, '#DDEAFF');
  const target = pmrem.fromScene(studio, 0.018);
  studio.dispose();
  falloff.dispose();
  pmrem.dispose();
  return target;
}

/* Glass stage: a pool of light in the colour of the current can and a few etched rings.
   Ring width comes from fwidth(), so lines stay about a pixel wide even at this grazing angle. */
function createGlassStage(clock) {
  const geometry = new THREE.CircleGeometry(4.8, 80);
  geometry.rotateX(-Math.PI / 2);
  const uniforms = { uTime: clock, uColor: { value: new THREE.Color() }, uLevel: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: `
      varying vec2 vFloor;
      void main() {
        vFloor = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uLevel; uniform vec3 uColor;
      varying vec2 vFloor;
      float etched(float r, float at) { return 1.0 - smoothstep(0.0, fwidth(r) * 1.6, abs(r - at)); }
      void main() {
        float r = length(vFloor);
        float edge = 1.0 - smoothstep(3.2, 4.8, r);
        float pool = exp(-r * r * 0.3) * (0.3 + 0.07 * sin(uTime * 0.9));
        float around = atan(vFloor.x, vFloor.y);
        float lit = 0.2 + 0.8 * pow(0.5 + 0.5 * cos(around + 0.85), 4.0) + 0.45 * pow(0.5 + 0.5 * cos(around - 1.9), 9.0);
        float rings = etched(r, 1.2) + etched(r, 1.29) * 0.4 + etched(r, 1.95) * 0.55 + etched(r, 2.8) * 0.34 + etched(r, 3.8) * 0.2;
        float front = r - mod(uTime * 0.45, 6.0);
        float wave = exp(-front * front * 2.6) * 0.07;
        vec3 light = (uColor * (pool + wave) + mix(uColor, vec3(1.0), 0.6) * rings * lit * 0.34) * edge * uLevel;
        float strength = max(light.r, max(light.g, light.b));
        gl_FragColor = vec4(light / max(strength, 0.0001), strength);
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = -1.62;
  mesh.renderOrder = -2;
  return { mesh, uniforms, dispose() { geometry.dispose(); material.dispose(); } };
}

// The opening moment: light wells up from the mouth and dust rises with it. One set moves to whichever can is opened.
function createOpeningEffects(starTex, glowTex, pointScale) {
  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = 128;
  beamCanvas.height = 256;
  const bctx = beamCanvas.getContext('2d');
  for (let y = 0; y < 256; y++) {
    const up = 1 - y / 255; // 0 at the mouth, 1 at the top
    const half = 16 + up * 46;
    const row = bctx.createLinearGradient(64 - half, 0, 64 + half, 0);
    const level = Math.pow(1 - up, 1.7) * Math.min(1, up * 12 + 0.35);
    row.addColorStop(0, 'rgba(255,255,255,0)');
    row.addColorStop(0.5, `rgba(255,255,255,${level})`);
    row.addColorStop(1, 'rgba(255,255,255,0)');
    bctx.fillStyle = row;
    bctx.fillRect(0, y, 128, 1);
  }
  const beamTex = new THREE.CanvasTexture(beamCanvas);
  const lightSprite = map => new THREE.Sprite(new THREE.SpriteMaterial({
    map, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0
  }));
  const glow = lightSprite(glowTex);
  const beam = lightSprite(beamTex);
  beam.center.set(0.5, 0);

  const count = 84;
  const motes = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    motes.set([Math.random() * TAU, 0.1 + Math.random() * 0.75, Math.random() * 0.3, 0.7 + Math.random() * 1.7], i * 4);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  dustGeo.setAttribute('aMote', new THREE.BufferAttribute(motes, 4));
  const uniforms = { uMap: { value: starTex }, uClock: { value: -1 }, uScale: pointScale, uColor: { value: new THREE.Color() } };
  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: `
      attribute vec4 aMote; // angle, spread, delay, lift
      uniform float uClock; uniform float uScale;
      varying float vLife;
      void main() {
        float life = clamp((uClock - 0.05 - aMote.z) / 0.8, 0.0, 1.0);
        float ease = 1.0 - pow(1.0 - life, 2.2);
        float turn = aMote.x + ease * 1.9;
        float wide = aMote.y * (0.1 + ease * 0.9);
        vec4 view = modelViewMatrix * vec4(cos(turn) * wide, ease * aMote.w, sin(turn) * wide, 1.0);
        vLife = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.5, 1.0, life));
        gl_Position = projectionMatrix * view;
        gl_PointSize = (0.05 + 0.13 * fract(aMote.x * 7.3)) * uScale / -view.z;
      }`,
    fragmentShader: `
      uniform sampler2D uMap; uniform vec3 uColor;
      varying float vLife;
      void main() {
        vec4 mote = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.96, 0.88), 0.55) * mote.rgb, mote.a * vLife);
        #include <colorspace_fragment>
      }`
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;

  const group = new THREE.Group();
  group.add(glow, beam, dust);
  group.visible = false;
  [glow, beam, dust].forEach(part => { part.renderOrder = 4; });
  const { smoothstep } = THREE.MathUtils;
  return {
    group,
    update(seconds, color) {
      const flash = smoothstep(seconds, 0.04, 0.17);
      const light = flash * (1 - smoothstep(seconds, 0.36, 0.7));
      uniforms.uClock.value = seconds;
      uniforms.uColor.value.copy(color);
      // White-hot at first; as it floods the lid it takes on the colour of the can
      glow.material.color.copy(color).lerp(WHITE, 0.5 - 0.5 * smoothstep(seconds, 0.12, 0.3));
      glow.material.opacity = flash * (1 - 0.3 * smoothstep(seconds, 0.3, 0.6));
      glow.scale.setScalar(0.5 + smoothstep(seconds, 0.04, 0.5) * 1.5);
      beam.material.color.copy(color).lerp(WHITE, 0.3);
      beam.material.opacity = light * 0.72;
      beam.scale.set(0.9 + light * 0.5, 0.5 + smoothstep(seconds, 0.05, 0.34) * 1.9, 1);
    },
    dispose() {
      dustGeo.dispose();
      dustMat.dispose();
      beamTex.dispose();
      glow.material.dispose();
      beam.material.dispose();
    }
  };
}

const WHITE = new THREE.Color('#ffffff');
const IDLE_STATE = { audioState: 'idle', diffShown: false, revealed: false };
const CHARGE_SECONDS = 0.17; // the tab opens during this time, then the camera dives
const LABEL_FONTS = [
  '600 40px "Cormorant Garamond"', 'italic 600 40px "Cormorant Garamond"', '700 40px "Barlow Condensed"', '800 40px "Barlow Condensed"',
  '500 20px "Plus Jakarta Sans"', '600 20px "Plus Jakarta Sans"', '400 20px "JetBrains Mono"', '500 20px "JetBrains Mono"',
  '600 20px "Noto Serif SC"', '400 20px "Noto Sans SC"', '700 20px "Noto Sans SC"'
];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/* Condensation only sparkles where the wall turns away from the viewer: the droplet bumps are scaled by the grazing
   angle, so the label in the middle stays calm and the edges catch the light. */
function condenseAtEdges(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <clearcoat_normal_fragment_maps>', `
    #ifdef USE_CLEARCOAT_NORMALMAP
      vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
      float grazing = 1.0 - saturate( dot( clearcoatNormal, normalize( vViewPosition ) ) );
      clearcoatMapN.xy *= clearcoatNormalScale * mix( 0.4, 3.0, smoothstep( 0.12, 0.8, grazing ) );
      clearcoatNormal = normalize( tbn2 * clearcoatMapN );
    #endif`);
}

function buildEngine(cans) {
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
  // Asking for shader logs makes the driver finish linking on the main thread; compileAsync() polls instead.
  renderer.debug.checkShaderErrors = false;

  const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const prefersReduced = () => motionPreference?.matches === true;
  const { clamp, lerp, smoothstep } = THREE.MathUtils;
  let compact = window.innerWidth <= COMPACT_WIDTH;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.className = 'wordcan-webgl-canvas';
  canvas.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 95);
  let studio = bakeStudio(renderer);
  scene.environment = studio.texture;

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
  accentLight.position.set(3.4, -1.0, -3.0); // low and behind: a coloured rim instead of a streak across the label
  scene.add(accentLight);

  const clock = { value: 0 };      // shared by every animated shader
  const pointScale = { value: 1 }; // drawing-buffer height, so points keep their size at any resolution
  const galaxy = createGalaxyField(scene, clock, pointScale);
  const glassStage = createGlassStage(clock);
  scene.add(glassStage.mesh);
  const opening = createOpeningEffects(galaxy.starTex, galaxy.glowTex, pointScale);

  const sharedGeos = createSharedCanGeometries();
  const maps = createProceduralMaps();

  const metalMaterial = new THREE.MeshStandardMaterial({
    color: 0xeef2f7,
    metalness: 0.98,
    roughness: 0.17,
    roughnessMap: maps.brushTex,
    bumpMap: maps.brushTex,
    bumpScale: 0.0028,
    envMapIntensity: 1.5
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
  maps.dropletNormalTex.anisotropy = Math.min(4, maxAnisotropy);
  const labelWidth = compact ? 1536 : 2048;

  const canRigs = cans.map((can, idx) => {
    const rootGroup = new THREE.Group();
    const tiltGroup = new THREE.Group();
    const spinGroup = new THREE.Group();
    rootGroup.add(tiltGroup);
    tiltGroup.add(spinGroup);

    const shell = new THREE.Mesh(sharedGeos.shellGeo, metalMaterial);
    spinGroup.add(shell);

    // The lid is turned so that its mouth faces the viewer together with the main label
    const lid = new THREE.Group();
    lid.rotation.y = -FRONT;
    spinGroup.add(lid);
    const scoreRing = new THREE.Mesh(sharedGeos.scoreRingGeo, scoreRingMaterial);
    scoreRing.position.set(0, 1.466, 0);
    lid.add(scoreRing);

    const mouth = new THREE.Mesh(sharedGeos.mouthGeo, mouthMaterial);
    mouth.position.set(0, 1.466, 0.27);
    mouth.scale.set(0.74, 1, 1.05);
    lid.add(mouth);

    // The tab hinges on the rivet: turning this group lifts its finger end
    const tab = new THREE.Group();
    tab.position.set(0, 1.478, 0.05);
    const tabMesh = new THREE.Mesh(sharedGeos.tabGeo, metalMaterial);
    tabMesh.position.set(0, -0.004, -0.07);
    tab.add(tabMesh);
    lid.add(tab);

    const rivet = new THREE.Mesh(sharedGeos.rivetGeo, metalMaterial);
    rivet.position.set(0, 1.482, 0.05);
    lid.add(rivet);

    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = labelWidth;
    labelCanvas.height = labelWidth / 2;
    const texture = new THREE.CanvasTexture(labelCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;

    const finishCanvas = document.createElement('canvas');
    finishCanvas.width = labelWidth / 2;
    finishCanvas.height = labelWidth / 4;
    const finishTex = new THREE.CanvasTexture(finishCanvas);
    finishTex.anisotropy = Math.min(4, maxAnisotropy);

    // Printed aluminium under a deep, almost flawless lacquer; a trace of thin-film colour shifts with the angle
    const sleeveMat = new THREE.MeshPhysicalMaterial({
      map: texture,
      metalness: 0.94,
      roughness: 1.0,
      roughnessMap: finishTex,
      metalnessMap: finishTex,
      clearcoat: 0.96,
      clearcoatRoughness: 0.07,
      ior: 1.52,
      iridescence: compact ? 0 : 0.2,
      iridescenceIOR: 1.34,
      iridescenceThicknessRange: [120, 380],
      clearcoatNormalMap: maps.dropletNormalTex,
      clearcoatNormalScale: new THREE.Vector2(0.17, 0.17),
      bumpMap: maps.brushTex,
      bumpScale: 0.0018,
      envMapIntensity: 1.24
    });
    sleeveMat.onBeforeCompile = condenseAtEdges;

    const sleeve = new THREE.Mesh(sharedGeos.sleeveGeo, sleeveMat);
    spinGroup.add(sleeve);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: maps.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0
    });
    const shadow = new THREE.Mesh(sharedGeos.shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -1.60;
    rootGroup.add(shadow);

    // The printed wall once more, upside down below the floor: a cheap reflection in the glass stage
    const mirrorMat = new THREE.MeshBasicMaterial({
      map: texture,
      alphaMap: maps.mirrorTex,
      transparent: true,
      depthWrite: false,
      opacity: 0
    });
    const mirror = new THREE.Mesh(sharedGeos.sleeveGeo, mirrorMat);
    mirror.scale.y = -1;
    mirror.position.y = -3.18;
    mirror.renderOrder = -1;
    rootGroup.add(mirror);

    // Never drawn, only hit by the picking ray
    const proxy = new THREE.Mesh(sharedGeos.proxyGeo, mouthMaterial);
    proxy.visible = false;
    proxy.userData.canIndex = idx;
    tiltGroup.add(proxy);

    scene.add(rootGroup);
    return {
      can,
      index: idx,
      rootGroup,
      tiltGroup,
      spinGroup,
      lid,
      mouth,
      tab,
      mirror,
      proxy,
      sleeveMat,
      shadowMat,
      mirrorMat,
      canvas: labelCanvas,
      finishCanvas,
      texture,
      finishTex,
      print: '',
      state: { ...IDLE_STATE },
      springs: {
        y: { v: 0, vel: 0 },
        tiltX: { v: 0, vel: 0 },
        tiltZ: { v: 0, vel: 0 },
        spinY: { v: FRONT, vel: 0 },
        tab: { v: 0, vel: 0 },
        intro: { v: 0, vel: 0 }
      },
      introDelay: 0,
      landing: null, // whole turns chosen by a fling; null means the shortest way round
      glide: 0       // spring frequency of a fling, 0 when there is none
    };
  });
  canRigs[0].lid.add(opening.group); // part of the scene from the start, so its shaders compile early
  const count = canRigs.length;

  // ---- State of the current visit ----
  let host = null;
  let prepared = false;
  let preparing = null;
  let wires = null;
  let active = 0;
  let lineupTarget = 0;
  let lineupHeld = false;
  let dragOrigin = 0;
  let flickSpeed = 0;
  let flickStamp = 0;
  let portalActive = false;
  let portalTarget = 0;
  let portalClock = 0;
  let dived = false;
  let focused = false;
  let facet = 0;
  let introOn = false;
  let introClock = 0;
  let press = null;
  let hoverCan = -1;
  let hoverPoint = null;
  let pointerShift = 0;
  let width = 0;
  let height = 0;
  let drawn = 0; // height of the picture, which reaches past the frame on phones
  let above = 0; // how much of that lies above the frame
  let sharpness = 2;
  let slowFrames = 0;
  let inViewport = true;
  let rafId = 0;
  let lastTime = 0;
  const still = () => ({ v: 0, vel: 0 });
  const lineup = still();
  const focusBlend = still();
  const portalBlend = still();
  const chargeBlend = still();
  const introBlend = still();
  const parallax = still();
  const studioYaw = still();
  const camSprings = { y: still(), z: still(), lookY: still() };
  const diveFrom = new THREE.Vector2(); // where the mouth is seen when the dive starts and where it ends up,
  const diveTo = new THREE.Vector2(); // as slopes from the camera: sideways and up per unit of depth
  const mouthSpot = new THREE.Vector3();
  const themeColor = new THREE.Color();
  const stageColor = new THREE.Color();
  const settle = (spring, value) => { spring.v = value; spring.vel = 0; };

  // ---- Labels ----
  function printLabel(rig) {
    const { can, state } = rig;
    const { id, word, phonetic, frequency, meaning, example, translation } = can.entry;
    const print = JSON.stringify([can.key, can.mark, can.label, can.note, can.meta?.pills, can.meta?.wrongCount,
      id, word, phonetic, frequency, meaning, example, translation, state]);
    if (rig.print === print) return false;
    rig.print = print;
    paintCanCanvas(rig.canvas, rig.finishCanvas, can, state);
    rig.texture.needsUpdate = true;
    rig.finishTex.needsUpdate = true;
    requestFrame();
    return true;
  }

  /* First use only: link shaders in the background, wait for the self-hosted fonts, then print and upload one label
     at a time so that no single task blocks the page for long. */
  function prepare() {
    preparing ??= (async () => {
      const fonts = Promise.allSettled(LABEL_FONTS.map(font => document.fonts?.load(font)));
      let fontsLate = true;
      fonts.then(() => { fontsLate = false; });
      await Promise.all([
        renderer.compileAsync(scene, camera),
        Promise.race([fonts, pause(1500)]).then(async () => {
          for (const rig of canRigs) {
            printLabel(rig);
            renderer.initTexture(rig.texture);
            renderer.initTexture(rig.finishTex);
            await pause(0);
          }
        })
      ]);
      if (fontsLate) fonts.then(() => canRigs.forEach(rig => { rig.print = ''; printLabel(rig); }));
      prepared = true;
    })();
    return preparing;
  }

  // ---- Size & quality ----
  function updateSize() {
    if (!host) return;
    compact = window.innerWidth <= COMPACT_WIDTH;
    const ratio = Math.min(window.devicePixelRatio || 1, compact ? 1.6 : 2, sharpness);
    // Layout size on purpose: getBoundingClientRect() would include a running scale animation
    const next = [host.container.clientWidth, host.container.clientHeight, canvas.offsetHeight].map(size => Math.max(1, size));
    next.push(-canvas.offsetTop, ratio);
    if ([width, height, drawn, above, renderer.getPixelRatio()].every((size, i) => size === next[i])) return;
    [width, height, drawn, above] = next;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, drawn, false);
    // On phones the picture bleeds past its frame, so its edges can fade out slowly. The cans stay framed by the container.
    camera.setViewOffset(width, height, 0, -above, width, drawn);
    pointScale.value = height * ratio * 0.5;
    galaxy.setDensity(compact ? 0.55 : 1);
    // Resizing clears the canvas, so repaint before the browser can show the blank one
    if (prepared) renderer.render(scene, camera);
    requestFrame();
  }

  // A device that stays below about 40 fps gets fewer pixels, not fewer frames
  function watchPace(seconds) {
    if (seconds > 0.25) return;
    slowFrames = seconds > 0.026 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
    const ratio = renderer.getPixelRatio();
    if (slowFrames < 50 || ratio <= 1.25) return;
    slowFrames = 0;
    sharpness = Math.max(1.25, ratio - 0.25);
    updateSize();
  }

  // ---- Pointer ----
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const proxies = canRigs.map(rig => rig.proxy);

  function pickCanAt(x, y) {
    const box = canvas.getBoundingClientRect();
    pointerNdc.set(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2);
    raycaster.setFromCamera(pointerNdc, camera);
    for (const hit of raycaster.intersectObjects(proxies, false)) {
      const idx = hit.object.userData.canIndex;
      if ((focused && idx !== active) || !canRigs[idx].rootGroup.visible) continue;
      return idx;
    }
    return -1;
  }

  // Many pointer events can arrive per frame; one look per frame is enough
  function followPointer() {
    if (!hoverPoint) return;
    const { x, y } = hoverPoint;
    hoverPoint = null;
    const box = canvas.getBoundingClientRect();
    pointerShift = clamp(((x - box.left) / box.width - 0.5) * 2, -1, 1);
    hoverCan = pickCanAt(x, y);
    host.container.classList.toggle('is-can-hover', hoverCan !== -1);
  }

  const pixelsPerUnit = z => height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - z));
  const arcSpacing = () => (width < COMPACT_WIDTH ? 1.88 : 2.12);

  // The wall follows the finger almost one to one; a little gain lets a thumb cover a whole face
  function radiansPerPixel() {
    const { position, scale } = canRigs[active].rootGroup;
    return 1.3 / (0.88 * scale.x * pixelsPerUnit(position.z));
  }

  function onPointerDown(ev) {
    if (portalActive || !ev.isPrimary || ev.button !== 0 || press) return;
    press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false, angle: null, trail: [] };
    if (!focused) return;
    // Touching a coasting can stops it under the finger
    const rig = canRigs[active];
    rig.glide = 0;
    rig.landing = null;
    rig.springs.spinY.vel = 0;
    press.angle = rig.springs.spinY.v;
    press.gain = radiansPerPixel();
    canvas.setPointerCapture?.(ev.pointerId);
    host.container.classList.add('is-dragging');
  }

  function onPointerMove(ev) {
    if (portalActive || !ev.isPrimary) return;
    if (!press) {
      if (ev.pointerType !== 'touch' && ev.target === canvas) hoverPoint = { x: ev.clientX, y: ev.clientY };
      return;
    }
    if (ev.pointerId !== press.id) return;
    const dx = ev.clientX - press.x;
    press.moved ||= Math.hypot(dx, ev.clientY - press.y) > 6;
    if (press.angle === null || !press.moved) return;
    const angle = press.angle + dx * press.gain;
    canRigs[active].springs.spinY.v = angle;
    press.trail.push([ev.timeStamp, angle]);
    while (press.trail.length > 2 && ev.timeStamp - press.trail[0][0] > 90) press.trail.shift();
    requestFrame();
  }

  /* Inertia. The speed is measured over the last 90 ms, projected to where the can would coast, and the nearest face
     there becomes the target. A critically damped spring whose frequency equals speed / distance starts at exactly
     that speed and eases to a stop, so the release shows neither a kink nor a jump back. */
  function letGo(rig, trail, now) {
    const spin = rig.springs.spinY;
    const first = trail[0];
    const last = trail.at(-1);
    const span = last ? last[0] - first[0] : 0;
    const speed = span > 8 && now - last[0] < 60 ? clamp((last[1] - first[1]) / span * 1000, -16, 16) : 0;
    const faces = Math.round((FRONT - spin.v - speed * 0.26) / FACET);
    const next = THREE.MathUtils.euclideanModulo(faces, 3);
    const rest = FRONT - faces * FACET;
    spin.vel = speed;
    rig.landing = Math.round((rest - faceAngle(next)) / TAU);
    rig.glide = clamp(Math.abs(speed) / (Math.abs(rest - spin.v) + 0.001), 6.5, 15);
    if (next !== facet) {
      facet = next;
      host.onFacetSettled?.(next);
    }
    requestFrame();
  }

  function onPointerUp(ev) {
    if (!press || ev.pointerId !== press.id) return;
    const { moved, angle, trail } = press;
    press = null;
    if (canvas.hasPointerCapture?.(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
    host.container.classList.remove('is-dragging');
    requestFrame();
    if (ev.type !== 'pointerup') return;
    if (angle !== null && moved && focused) letGo(canRigs[active], trail, ev.timeStamp);
    else if (!moved) {
      const hit = pickCanAt(ev.clientX, ev.clientY);
      if (hit !== -1) host.onCanClick?.(hit, { x: ev.clientX, y: ev.clientY });
    }
  }

  function onPointerLeave() {
    pointerShift = 0;
    hoverPoint = null;
    hoverCan = -1;
    host.container.classList.remove('is-can-hover');
  }

  // ---- Frame loop ----
  function requestFrame() {
    if (!rafId && host && prepared && !document.hidden && inViewport) rafId = requestAnimationFrame(animate);
  }

  function resumeVisible() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    lastTime = performance.now();
    requestFrame();
  }

  function animate(now) {
    rafId = 0;
    if (!host) return;
    const elapsed = Math.max(0, (now - lastTime) / 1000);
    lastTime = now;
    const snap = prefersReduced();
    if (!snap) {
      requestFrame();
      watchPace(elapsed);
    }
    followPointer();
    pose(Math.min(0.05, elapsed), snap);
    renderer.render(scene, camera);
  }

  // The mouth of the opened can in camera space
  const mouthInView = () => canRigs[portalTarget].mouth.getWorldPosition(mouthSpot).applyMatrix4(camera.matrixWorldInverse);

  function pose(dt, snap) {
    if (!snap) clock.value += dt;
    const t = clock.value;
    if (introOn) introClock += dt;
    if (portalActive) portalClock += dt;
    const diving = portalActive && portalClock > CHARGE_SECONDS;
    if (diving && !dived) {
      dived = true;
      canRigs[portalTarget].springs.spinY.vel = 5.4;
      const { x, y, z } = mouthInView();
      diveFrom.set(x / -z, y / -z);
      diveTo.set(0, Math.min(diveFrom.y, 0.18));
    }

    if (!lineupHeld) springStep(lineup, lineupTarget, 175, 22, dt, snap);
    springStep(focusBlend, focused ? 1 : 0, 108, 17.5, dt, snap);
    springStep(portalBlend, diving ? 1 : 0, 118, 15, dt, snap);
    springStep(chargeBlend, portalActive && !diving ? 1 : 0, 260, 27, dt, snap);
    springStep(introBlend, introOn || snap ? 1 : 0, 32, 10.4, dt, snap);
    springStep(parallax, focused || portalActive ? pointerShift * 0.6 : pointerShift, 70, 15, dt, snap);
    const blend = clamp(focusBlend.v, 0, 1);
    const pBlend = clamp(portalBlend.v, 0, 1.15);
    const charge = Math.max(0, chargeBlend.v);
    const arrival = 1 - introBlend.v; // 1 while the stage is empty, 0 once the camera has settled

    const narrow = width < COMPACT_WIDTH;
    const baseCamY = focused ? (narrow ? 0.36 : 0.48) : (narrow ? 0.50 : 0.72);
    const baseCamZ = focused ? (narrow ? 6.05 : 7.35) : (narrow ? 6.9 : 10.1);
    const baseLookY = focused ? 0.04 : narrow ? 0.04 : -0.10;
    springStep(camSprings.y, lerp(baseCamY, 0.22, pBlend) + charge * 0.75, 74, 13, dt, snap);
    springStep(camSprings.z, lerp(baseCamZ, 4.15, pBlend) - charge * 1.1, 74, 13, dt, snap);
    springStep(camSprings.lookY, lerp(baseLookY, 0.06, pBlend) + charge * 0.3, 74, 13, dt, snap);
    camera.position.set(parallax.v * 0.24 * (1 - blend) * Math.max(0, 1 - pBlend), camSprings.y.v + arrival * 0.36, camSprings.z.v + arrival * 1.8);
    camera.lookAt(0, camSprings.lookY.v, 0);

    // One colour drives light, nebula, stage and dust, so they all change together with the CSS backdrop
    const lead = canRigs[portalActive ? portalTarget : active] ?? canRigs[0];
    themeColor.set((CAN_THEMES[lead.can.key] ?? CAN_THEMES.dictation).light);
    stageColor.lerp(themeColor, snap ? 1 : 1 - Math.exp(-dt * 4.4));
    accentLight.color.copy(stageColor);
    accentLight.intensity = lerp(3.6, 9.2, pBlend);
    // During the dive the studio goes dark and the light comes out of the can instead
    const studioLevel = 1 - 0.88 * smoothstep(pBlend, 0, 0.85);
    scene.environmentIntensity = studioLevel;
    keyLight.intensity = 1.9 * studioLevel;
    crownLight.intensity = 2.35 * studioLevel;
    mouthMaterial.emissive.copy(stageColor);
    mouthMaterial.emissiveIntensity = 1.7 * Math.min(1, charge + pBlend);
    glassStage.uniforms.uColor.value.copy(stageColor);
    glassStage.uniforms.uLevel.value = introBlend.v * Math.max(0, 1 - pBlend);
    galaxy.update({ t, dt, snap, pointerShift: parallax.v * (1 - blend), pBlend, stageColor });
    opening.group.visible = portalActive && !snap;
    if (opening.group.visible) opening.update(portalClock, stageColor);

    // Moving the studio instead of the lights makes the highlights slide over the lacquer while a can turns
    const turned = Math.sin(lead.springs.spinY.v - FRONT);
    const yaw = parallax.v * 0.2 + (lineup.v - lineupTarget) * 0.4 + turned * 0.3 + (snap ? 0 : Math.sin(t * 0.23) * 0.06);
    springStep(studioYaw, yaw, 48, 13, dt, snap);
    scene.environmentRotation.y = studioYaw.v;

    const spacing = arcSpacing();
    const half = count / 2;
    for (const rig of canRigs) {
      const { springs } = rig;
      const slot = signedSlot(rig.index - lineup.v, count);
      const distance = Math.abs(slot);
      const isSelected = rig.index === active;
      const isPortalCan = portalActive && rig.index === portalTarget;
      const hovered = !focused && !portalActive && hoverCan === rig.index;
      const side = smoothstep(distance, 0, 1);
      // Hide outer rear cans cleanly (distance >= 2.75) behind the 5-can front arc
      const rearStart = count <= 5 ? half - 0.5 : 2.05;
      const rearEnd = count <= 5 ? half - 0.025 : 2.75;
      const rear = smoothstep(distance, rearStart, rearEnd);

      springStep(springs.intro, snap || (introOn && introClock > rig.introDelay) ? 1 : 0, 54, 11, dt, snap);
      const below = 1 - springs.intro.v; // each can rises into place on its own beat

      const portalSidePush = portalActive && !isPortalCan ? Math.sign(slot || 1) * 5.2 * pBlend : 0;
      const rearTuck = count > 5 ? -Math.sign(slot) * rear * 1.45 * (1 - blend) : 0;
      const tx = (slot * lerp(spacing, 11.5, blend) + rearTuck) * (isPortalCan ? 1 - pBlend : 1) + portalSidePush;
      const baseTz = lerp(-distance * 0.88 - rear * 2.2, 0.25 - side * 9.25, blend);
      const tz = isPortalCan ? lerp(baseTz, 1.05, pBlend) : baseTz - pBlend * 6.5;

      const lineupY = 0.14 * (1 - side) - distance * 0.095 + (hovered ? 0.16 : 0);
      const baseTy = lerp(lineupY, (narrow ? 0.06 : 0.16) - side * 0.5, blend)
        + (snap || portalActive ? 0 : Math.sin(t * 1.35 + rig.index * 1.1) * 0.038);
      const ty = isPortalCan ? lerp(baseTy + charge * 0.05, 0.06, pBlend) : baseTy;

      const lineupScale = 1.04 - 0.19 * Math.min(1, distance) - 0.14 * Math.max(0, distance - 1);
      const baseScale = (1 - rear) * lerp(lineupScale, (narrow ? 0.9 : 0.95) * (1 - side), blend);
      const ts = baseScale * (isPortalCan ? lerp(1, 1.38, pBlend) : Math.max(0, 1 - pBlend * 1.35));

      // Bowing towards the viewer shows the lid, which is hidden behind its rim at eye level
      const tTiltX = isPortalCan
        ? charge * 0.46 + pBlend * 0.92
        : lerp(0.03 + 0.03 * side, 0.045, blend);
      const tTiltZ = isPortalCan ? 0 : -slot * lerp(0.072, 0.16, blend);
      springStep(springs.y, ty, 82, 13.5, dt, snap);
      springStep(springs.tiltX, tTiltX, isPortalCan ? 230 : 90, isPortalCan ? 25 : 14, dt, snap);
      springStep(springs.tiltZ, tTiltZ, 90, 14, dt, snap);
      springStep(springs.tab, isPortalCan ? 0.2 : 0, 400, 17, dt, snap);

      if (isPortalCan && diving) {
        springStep(springs.spinY, springs.spinY.v + pBlend * 0.26, 110, 12.2, dt, snap);
      } else if (!(press?.angle != null && isSelected)) {
        const facing = focused && isSelected;
        const wanted = (facing ? faceAngle(facet) : FRONT - slot * 0.18)
          + (snap ? 0 : parallax.v * (facing ? 0.18 : 0.14 - 0.06 * side)) - below * 0.95;
        const target = wanted + (rig.landing ?? Math.round((springs.spinY.v - wanted) / TAU)) * TAU;
        if (rig.glide) springStep(springs.spinY, target, rig.glide ** 2, rig.glide * 2, dt, snap);
        else springStep(springs.spinY, target, 78, 12.2, dt, snap);
        if (rig.glide && Math.abs(springs.spinY.v - target) < 0.004 && Math.abs(springs.spinY.vel) < 0.04) {
          rig.glide = 0;
          rig.landing = null;
        }
      }

      rig.rootGroup.position.set(tx, springs.y.v - below * 0.9, tz - below * 0.4);
      rig.rootGroup.scale.setScalar(Math.max(0.001, ts * (1 - below * 0.07)));
      rig.rootGroup.visible = ts > 0.025;
      rig.tiltGroup.rotation.set(springs.tiltX.v, 0, springs.tiltZ.v);
      rig.spinGroup.rotation.y = springs.spinY.v;
      rig.mirror.rotation.y = springs.spinY.v;
      rig.tab.rotation.x = springs.tab.v;

      const shadowAlpha = isPortalCan
        ? 0.92 * (1 - pBlend)
        : lerp(0.92 - 0.28 * distance, 0.95 * (1 - side), blend) * Math.max(0, 1 - pBlend);
      const grounded = clamp(springs.intro.v, 0, 1);
      rig.shadowMat.opacity += (Math.max(0, shadowAlpha) * grounded - rig.shadowMat.opacity) * (snap ? 1 : Math.min(1, dt * 8));
      rig.mirrorMat.opacity = (0.34 - 0.07 * distance) * (1 - rear) * grounded * Math.max(0, 1 - pBlend * 1.6) * (1 - blend * side);
    }

    // The dive leads into the mouth. Tilt and zoom would carry the lid out of the picture, so the can is moved
    // sideways until its mouth sits where the glass lens spreads from.
    if (dived) {
      camera.updateMatrixWorld();
      const { x, y, z } = mouthInView();
      const way = smoothstep(pBlend, 0, 0.8);
      mouthSpot.set(lerp(diveFrom.x, diveTo.x, way) * -z - x, lerp(diveFrom.y, diveTo.y, way) * -z - y, 0);
      canRigs[portalTarget].rootGroup.position.add(mouthSpot.applyQuaternion(camera.quaternion));
    }
  }

  // ---- Visits ----
  function connect() {
    wires = new AbortController();
    const { signal } = wires;
    canvas.addEventListener('pointerdown', onPointerDown, { signal });
    canvas.addEventListener('pointerleave', onPointerLeave, { signal });
    window.addEventListener('pointermove', onPointerMove, { passive: true, signal });
    window.addEventListener('pointerup', onPointerUp, { signal });
    window.addEventListener('pointercancel', onPointerUp, { signal });
    window.addEventListener('resize', updateSize, { passive: true, signal });
    document.addEventListener('visibilitychange', resumeVisible, { signal });
    motionPreference?.addEventListener('change', resumeVisible, { signal });
    if (typeof ResizeObserver !== 'undefined') {
      const sizes = new ResizeObserver(updateSize);
      sizes.observe(host.container);
      signal.addEventListener('abort', () => sizes.disconnect());
    }
    if (typeof IntersectionObserver !== 'undefined') {
      const views = new IntersectionObserver(entries => {
        inViewport = entries.at(-1).isIntersecting;
        resumeVisible();
      });
      views.observe(host.container);
      signal.addEventListener('abort', () => views.disconnect());
    }
  }

  function resetVisit(initialActive) {
    active = initialActive;
    lineupTarget = initialActive;
    lineupHeld = portalActive = dived = focused = introOn = false;
    facet = introClock = portalClock = pointerShift = slowFrames = 0;
    hoverCan = -1;
    hoverPoint = press = null;
    inViewport = true;
    settle(lineup, initialActive);
    [focusBlend, portalBlend, chargeBlend, introBlend, parallax, studioYaw].forEach(spring => settle(spring, 0));
    stageColor.set((CAN_THEMES[canRigs[initialActive]?.can.key] ?? CAN_THEMES.dictation).light);
    for (const rig of canRigs) {
      const slot = signedSlot(rig.index - initialActive, count);
      Object.values(rig.springs).forEach(spring => settle(spring, 0));
      settle(rig.springs.spinY, FRONT - slot * 0.18 - 0.95);
      settle(rig.springs.tiltZ, -slot * 0.072);
      rig.introDelay = 0.05 + Math.abs(slot) * 0.075;
      rig.landing = null;
      rig.glide = 0;
      rig.shadowMat.opacity = 0;
    }
  }

  function attach(options) {
    const visit = host = options;
    options.cans.forEach((can, idx) => {
      const rig = canRigs[idx];
      rig.can = can;
      rig.state = { ...IDLE_STATE };
      if (prepared) printLabel(rig);
    });
    resetVisit(options.initialActive ?? 0);
    options.container.append(canvas);
    connect();
    updateSize();
    const narrow = width < COMPACT_WIDTH;
    settle(camSprings.y, narrow ? 0.50 : 0.72);
    settle(camSprings.z, narrow ? 6.9 : 10.1);
    settle(camSprings.lookY, -0.10);

    const ready = prepare().then(() => {
      if (host !== visit) return false;
      canRigs.forEach(printLabel); // anything that changed while the first labels were printed
      pose(0, prefersReduced());
      renderer.render(scene, camera);
      void canvas.offsetWidth; // the fade needs one style pass with the canvas still transparent
      canvas.classList.add('is-ready');
      resumeVisible();
      Promise.resolve(options.curtain).then(() => { introOn = host === visit; });
      return true;
    });

    const current = action => (...args) => (host === visit ? action(...args) : undefined);
    return {
      ready,
      // Pixels between two neighbouring cans: a swipe over this distance moves the row by exactly one
      stride: current(() => arcSpacing() * pixelsPerUnit(-0.4)),
      setState: current(({ active: nextActive, focused: nextFocused, facet: nextFacet }) => {
        if (nextActive !== active) lineupTarget += signedSlot(nextActive - active, count);
        if (nextActive !== active || nextFocused !== focused || nextFacet !== facet) {
          canRigs.forEach(rig => { rig.landing = null; rig.glide = 0; });
          press = null;
        }
        active = nextActive;
        focused = nextFocused;
        facet = nextFacet;
        requestFrame();
      }),
      setLineupOffset: current(offset => {
        if (focused || portalActive || prefersReduced()) return;
        const now = performance.now();
        if (!lineupHeld) {
          lineupHeld = true;
          dragOrigin = lineup.v;
          flickSpeed = 0;
          flickStamp = now;
        }
        const next = dragOrigin + clamp(offset, -3.4, 3.4);
        const gap = (now - flickStamp) / 1000;
        if (gap > 0) flickSpeed += ((next - lineup.v) / gap - flickSpeed) * Math.min(1, gap * 26);
        flickStamp = now;
        lineup.v = next;
        lineup.vel = 0;
        requestFrame();
      }),
      releaseLineup: current(() => {
        if (!lineupHeld) return;
        lineupHeld = false;
        // Hand the swipe speed to the spring, unless the finger rested before letting go
        lineup.vel = performance.now() - flickStamp > 80 ? 0 : clamp(flickSpeed, -9, 9);
        requestFrame();
      }),
      pulseSpin: current(index => {
        const rig = canRigs[index];
        if (!rig || prefersReduced()) return;
        rig.landing = Math.round((rig.springs.spinY.v - faceAngle(facet)) / TAU) - 1;
        rig.glide = 6;
        rig.springs.spinY.vel = -10;
        requestFrame();
      }),
      enterPortal: current((index = active) => {
        portalTarget = clamp(index, 0, count - 1);
        portalActive = true;
        portalClock = 0;
        dived = false;
        press = null;
        const rig = canRigs[portalTarget];
        opening.group.position.copy(rig.mouth.position);
        rig.lid.add(opening.group);
        rig.springs.tab.vel = 21;
        requestFrame();
      }),
      mouthPoint: current(() => {
        const box = canvas.getBoundingClientRect();
        // Once the dive has started this is the place where the mouth will come to rest
        const point = (dived ? mouthSpot.set(diveTo.x, diveTo.y, -1) : mouthInView()).applyMatrix4(camera.projectionMatrix);
        return { x: box.left + (point.x + 1) / 2 * box.width, y: box.top + (1 - point.y) / 2 * box.height };
      }),
      updateCanData: current((index, can, state) => {
        const rig = canRigs[index];
        if (!rig) return;
        rig.can = can;
        if (state) rig.state = { ...rig.state, ...state };
        if (prepared) printLabel(rig);
      }),
      destroy: current(() => {
        host = null;
        wires.abort();
        cancelAnimationFrame(rafId);
        rafId = 0;
        canvas.classList.remove('is-ready');
        canvas.remove();
        parkEngine(engine);
      })
    };
  }

  function dispose() {
    [...Object.values(sharedGeos), ...Object.values(maps), metalMaterial, mouthMaterial, scoreRingMaterial, studio].forEach(item => item.dispose());
    galaxy.dispose();
    glassStage.dispose();
    opening.dispose();
    canRigs.forEach(rig => [rig.texture, rig.finishTex, rig.sleeveMat, rig.shadowMat, rig.mirrorMat].forEach(item => item.dispose()));
    renderer.dispose();
    renderer.forceContextLoss();
  }

  const engine = { attach, dispose, lost: false };
  // Three.js restores textures and programs after a lost context, but not the baked reflections
  canvas.addEventListener('webglcontextlost', () => { engine.lost = true; });
  canvas.addEventListener('webglcontextrestored', () => {
    engine.lost = false;
    studio = bakeStudio(renderer);
    scene.environment = studio.texture;
    requestFrame();
  });
  return engine;
}

/* Engine lifetime. Opening a WebGL context, linking shaders and baking reflections costs a few hundred milliseconds
   on the main thread. Leaving the home view therefore parks the engine, and coming back only re-attaches its canvas.
   The price is GPU memory while it is parked, so an engine nobody returns to is released after a while. */
const PARKED_LIFETIME = 10 * 60 * 1000;
let parked = null;
let parkedTimer = 0;

function releaseParked() {
  clearTimeout(parkedTimer);
  parked?.dispose();
  parked = null;
}

function parkEngine(engine) {
  releaseParked();
  parked = engine;
  parkedTimer = setTimeout(releaseParked, PARKED_LIFETIME);
}

export const hasParkedEngine = () => !!parked && !parked.lost;

/**
 * Shows the seven cans inside `container`. `ready` resolves with the first drawn frame; the cans rise once
 * `curtain` (if given) has resolved. destroy() parks the engine for the next visit.
 */
export function createWordCan3D({ container, cans, initialActive = 0, onCanClick, onFacetSettled, curtain }) {
  if (typeof window === 'undefined' || !container) return null;
  if (parked?.lost) releaseParked();
  const engine = parked ?? buildEngine(cans);
  clearTimeout(parkedTimer);
  parked = null;
  return engine?.attach({ container, cans, initialActive, onCanClick, onFacetSettled, curtain }) ?? null;
}
