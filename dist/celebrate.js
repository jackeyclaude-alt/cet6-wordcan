const FX_STORE = 'cet6-wordspace-fx';
const DEFAULT_FX = { animations: true, sound: true };

let audioCtx = null;
let canvasEl = null;
let rafId = 0;
let particles = [];
let lastFrame = 0;

export function getFxSettings() {
  try {
    const raw = localStorage.getItem(FX_STORE);
    if (!raw) return { ...DEFAULT_FX };
    const parsed = JSON.parse(raw);
    return {
      animations: parsed?.animations !== false,
      sound: parsed?.sound !== false
    };
  } catch {
    return { ...DEFAULT_FX };
  }
}

export function setFxSettings(patch) {
  const next = { ...getFxSettings(), ...patch };
  try {
    localStorage.setItem(FX_STORE, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors for optional FX preferences.
  }
  return next;
}

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function ensureAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(ctx, freq, startOffset, duration, peakGain = 0.05, type = 'sine') {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  overtone.type = 'sine';
  overtone.frequency.setValueAtTime(freq * 2, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  overtoneGain.gain.setValueAtTime(0.0001, now);
  overtoneGain.gain.exponentialRampToValueAtTime(peakGain * 0.22, now + 0.01);
  overtoneGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.65);

  osc.connect(gain);
  overtone.connect(overtoneGain);
  overtoneGain.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  overtone.start(now);
  osc.stop(now + duration + 0.02);
  overtone.stop(now + duration + 0.02);
}

export function playCelebrationSound(kind, combo = 1) {
  if (!getFxSettings().sound) return;
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    if (kind === 'complete') {
      [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((freq, i) => {
        playTone(ctx, freq, i * 0.068, 0.42, i === 4 ? 0.065 : 0.048, 'triangle');
      });
      return;
    }

    if (kind === 'milestone') {
      [587.33, 739.99, 880.0, 1174.66].forEach((freq, i) => {
        playTone(ctx, freq, i * 0.055, 0.34, 0.055, 'triangle');
      });
      return;
    }

    if (kind === 'assisted' || kind === 'corrected') {
      playTone(ctx, 783.99, 0, 0.22, 0.038, 'sine');
      return;
    }

    if (kind === 'correct') {
      const semitoneBoost = Math.min(combo - 1, 5);
      const factor = Math.pow(2, semitoneBoost / 12);
      const base = 587.33 * Math.min(factor, 1.26);
      playTone(ctx, base, 0, 0.19, 0.046, 'sine');
      playTone(ctx, base * 1.25, 0.07, 0.28, 0.054, 'triangle');
    }
  } catch {
    // Ignore audio context restrictions.
  }
}

const PALETTE = [
  '#1f8a6e',
  '#45be96',
  '#eab04d',
  '#f6d57f',
  '#df7c5f',
  '#17646a',
  '#8cd4b5'
];

function ensureCanvas() {
  if (canvasEl && canvasEl.isConnected) return canvasEl;
  canvasEl = document.createElement('canvas');
  canvasEl.id = 'celebration-canvas';
  canvasEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvasEl);
  resizeCanvas();
  return canvasEl;
}

function resizeCanvas() {
  if (!canvasEl) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvasEl.width = Math.round(w * dpr);
  canvasEl.height = Math.round(h * dpr);
  canvasEl.style.width = `${w}px`;
  canvasEl.style.height = `${h}px`;
  const ctx = canvasEl.getContext('2d');
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', resizeCanvas);
}

function spawnBurst(x, y, count, spreadDeg = 120, baseAngleDeg = -90, speedMin = 4.5, speedMax = 10.5, scale = 1) {
  const shapes = ['ribbon', 'ribbon', 'star', 'circle'];
  const baseRad = (baseAngleDeg * Math.PI) / 180;
  const spreadRad = (spreadDeg * Math.PI) / 180;

  for (let i = 0; i < count; i++) {
    const angle = baseRad + (Math.random() - 0.5) * spreadRad;
    const speed = speedMin + Math.random() * (speedMax - speedMin);
    const shape = shapes[i % shapes.length];
    particles.push({
      x: x + (Math.random() - 0.5) * 28,
      y: y + (Math.random() - 0.5) * 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: (shape === 'star' ? 6.5 : shape === 'circle' ? 4.2 : 7.5) * scale * (0.75 + Math.random() * 0.55),
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
      shape,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.24,
      tilt: Math.random() * Math.PI * 2,
      vTilt: 0.12 + Math.random() * 0.16,
      gravity: shape === 'ribbon' ? 0.2 : 0.24,
      drag: 0.983,
      life: 0,
      maxLife: 48 + Math.random() * 34
    });
  }
}

function drawStar(ctx, size) {
  ctx.beginPath();
  const outer = size;
  const inner = size * 0.34;
  for (let i = 0; i < 4; i++) {
    const a1 = (i * Math.PI) / 2;
    const a2 = a1 + Math.PI / 4;
    if (i === 0) ctx.moveTo(Math.cos(a1) * outer, Math.sin(a1) * outer);
    else ctx.lineTo(Math.cos(a1) * outer, Math.sin(a1) * outer);
    ctx.lineTo(Math.cos(a2) * inner, Math.sin(a2) * inner);
  }
  ctx.closePath();
  ctx.fill();
}

function tick(now) {
  if (!canvasEl) {
    rafId = 0;
    return;
  }
  const ctx = canvasEl.getContext('2d');
  if (!ctx) {
    rafId = 0;
    return;
  }

  const dt = lastFrame ? Math.min((now - lastFrame) / 16.667, 2.2) : 1;
  lastFrame = now;

  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  const alive = [];

  for (const p of particles) {
    p.life += dt;
    if (p.life >= p.maxLife) continue;

    p.vx *= Math.pow(p.drag, dt);
    p.vy = p.vy * Math.pow(p.drag, dt) + p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vRot * dt;
    p.tilt += p.vTilt * dt;

    const progress = p.life / p.maxLife;
    const alpha = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;

    if (p.shape === 'ribbon') {
      const w = p.size * 1.15;
      const h = p.size * 0.56 * Math.max(0.25, Math.abs(Math.cos(p.tilt)));
      ctx.fillRect(-w / 2, -h / 2, w, h);
    } else if (p.shape === 'star') {
      drawStar(ctx, p.size * 0.92);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    alive.push(p);
  }

  particles = alive;
  if (particles.length) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = 0;
    lastFrame = 0;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    canvasEl.remove();
    canvasEl = null;
  }
}

function startParticles() {
  ensureCanvas();
  if (!rafId) {
    lastFrame = 0;
    rafId = requestAnimationFrame(tick);
  }
}

function pickPraise(level, combo, mode) {
  if (level === 'corrected') return '订正成功，印象加深 +1';
  if (level === 'assisted') return '借助提示拿下';
  if (combo >= 10 && combo % 5 === 0) return `${combo} 连击 · 势如破竹!`;
  if (combo >= 5 && combo % 5 === 0) return `${combo} 连击 · 手感火热!`;
  if (combo >= 3) return `${combo} 连对 · 稳稳拿下`;
  const pool = mode === 'recall'
    ? ['词义通透', '精准领会', '记忆清晰']
    : mode === 'dictation'
      ? ['听音辨词精准', '拼写丝滑', '一听就对']
      : ['拼写无误', '牢记于心', '干净利落'];
  return pool[Math.floor(Math.random() * pool.length)];
}

function spawnFloatingTag(anchor, text, tone = 'good') {
  if (!anchor || reducedMotion()) return;
  document.querySelectorAll('.celebrate-float').forEach(el => el.remove());
  const rect = anchor.getBoundingClientRect();
  const tag = document.createElement('div');
  tag.className = `celebrate-float ${tone}`;
  tag.setAttribute('aria-hidden', 'true');
  tag.textContent = text;
  tag.style.left = `${Math.round(rect.left + rect.width / 2)}px`;
  tag.style.top = `${Math.max(18, Math.round(rect.top + 28))}px`;
  document.body.appendChild(tag);
  setTimeout(() => tag.remove(), 1400);
}

export function celebrateAnswer({ level = 'correct', combo = 1, mode = 'dictation', anchorSelector = '.question-card' } = {}) {
  const fx = getFxSettings();
  const isMilestone = level === 'correct' && combo >= 5 && combo % 5 === 0;

  if (fx.sound) {
    playCelebrationSound(isMilestone ? 'milestone' : level, combo);
  }

  if (!fx.animations || reducedMotion() || typeof document === 'undefined') return;

  const anchor = document.querySelector(anchorSelector);
  const rect = anchor?.getBoundingClientRect() ?? {
    left: window.innerWidth * 0.25,
    right: window.innerWidth * 0.75,
    top: window.innerHeight * 0.35,
    width: window.innerWidth * 0.5,
    height: 220
  };

  const cx = rect.left + rect.width / 2;
  const cy = rect.top + Math.min(rect.height * 0.42, 160);

  if (level === 'correct') {
    if (isMilestone) {
      spawnBurst(cx, cy, 42, 145, -90, 5.5, 11.5, 1.12);
      spawnBurst(rect.left + 26, cy + 20, 22, 70, -58, 6.2, 11.2, 1.02);
      spawnBurst(rect.right - 26, cy + 20, 22, 70, -122, 6.2, 11.2, 1.02);
    } else if (combo >= 2) {
      spawnBurst(cx, cy, 36, 130, -90, 5.0, 10.2, 1.0);
    } else {
      spawnBurst(cx, cy, 24, 118, -90, 4.4, 9.0, 0.94);
    }
    startParticles();
    spawnFloatingTag(anchor, pickPraise(level, combo, mode), isMilestone ? 'milestone' : 'good');
  } else {
    spawnBurst(cx, cy, 14, 105, -90, 3.6, 7.2, 0.82);
    startParticles();
    spawnFloatingTag(anchor, pickPraise(level, 0, mode), 'soft');
  }
}

export function celebrateCompletion({ accuracy = 100, total = 0, good = 0, anchorSelector = '.result-header' } = {}) {
  const fx = getFxSettings();
  if (!total) return;

  if (fx.sound && (accuracy >= 50 || good > 0)) {
    playCelebrationSound('complete', good);
  }

  if (!fx.animations || reducedMotion() || typeof document === 'undefined') return;

  const anchor = document.querySelector(anchorSelector);
  const rect = anchor?.getBoundingClientRect() ?? {
    left: window.innerWidth * 0.25,
    right: window.innerWidth * 0.75,
    top: 120,
    width: window.innerWidth * 0.5,
    height: 140
  };

  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height * 0.52;
  const grand = accuracy >= 80;

  spawnBurst(cx, cy, grand ? 52 : 28, 150, -90, 5.2, 11.8, grand ? 1.12 : 0.96);
  if (grand) {
    setTimeout(() => {
      spawnBurst(rect.left + 32, cy + 16, 26, 75, -56, 6.5, 11.5, 1.05);
      spawnBurst(rect.right - 32, cy + 16, 26, 75, -124, 6.5, 11.5, 1.05);
      startParticles();
    }, 170);
  }
  startParticles();
}
