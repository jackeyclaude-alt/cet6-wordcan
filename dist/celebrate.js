const FX_STORE = 'cet6-wordspace-fx';
const DEFAULT_FX = { animations: true, sound: true };

let audioCtx = null;
let canvasEl = null;
let canvasCtx = null;
let canvasW = 0;
let canvasH = 0;
let canvasDirty = false;
let rafId = 0;
let pendingLaunchRaf = 0;
let particles = [];
let rings = [];
let lastFrame = 0;
let canvasScale = 1;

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

function playTone(ctx, freq, startOffset, duration, peakGain = 0.045, type = 'sine') {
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
  overtoneGain.gain.exponentialRampToValueAtTime(peakGain * 0.2, now + 0.01);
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
        playTone(ctx, freq, i * 0.068, 0.42, i === 4 ? 0.06 : 0.045, 'triangle');
      });
      return;
    }

    if (kind === 'milestone') {
      [587.33, 739.99, 880.0, 1174.66].forEach((freq, i) => {
        playTone(ctx, freq, i * 0.055, 0.34, 0.05, 'triangle');
      });
      return;
    }

    if (kind === 'assisted' || kind === 'corrected') {
      playTone(ctx, 783.99, 0, 0.22, 0.036, 'sine');
      return;
    }

    if (kind === 'correct') {
      const semitoneBoost = Math.min(combo - 1, 5);
      const factor = Math.pow(2, semitoneBoost / 12);
      const base = 587.33 * Math.min(factor, 1.26);
      playTone(ctx, base, 0, 0.19, 0.044, 'sine');
      playTone(ctx, base * 1.25, 0.07, 0.28, 0.05, 'triangle');
    }
  } catch {
    // Ignore audio context restrictions.
  }
}

/* ---- Stardust: light, glass and gold on a transparent canvas ---- */

const PEARL = '246,243,234';
const CHAMPAGNE = '246,221,176';
const GOLD = '229,180,114';
const AMBER = '243,190,111';
const EMERALD = '74,222,159';
const JADE = '69,209,190';

/* Emerald answers, gold milestones, warm amber for help and corrections */
const MOODS = {
  emerald: [EMERALD, JADE, PEARL, EMERALD, JADE, CHAMPAGNE],
  gold: [GOLD, CHAMPAGNE, GOLD, PEARL, GOLD, EMERALD],
  amber: [AMBER, CHAMPAGNE, PEARL]
};

/* Per 60 Hz frame. Low gravity and strong drag: a quick burst that then hangs like dust in space. */
const MATTER = {
  mote: { size: [15, 34], drag: 0.955, fall: -0.012, life: [46, 84] },
  star: { size: [24, 46], drag: 0.95, fall: 0.008, life: [52, 92] },
  shard: { size: [15, 27], drag: 0.965, fall: 0.075, life: [56, 90] }
};
const MIX = ['mote', 'star', 'mote', 'shard', 'mote'];
const SETTLE = 12; // frames a light still has once the page has moved on
const SPRITE = 64;
const TAU = Math.PI * 2;

const sprites = new Map();
const between = ([min, max]) => min + Math.random() * (max - min);
const isCompact = () => window.innerWidth <= 680;
const maxParticles = () => (isCompact() ? 90 : 240);

function paintGlow(ctx, rgb, strength) {
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, SPRITE / 2);
  glow.addColorStop(0, `rgba(255,255,255,${strength})`);
  glow.addColorStop(0.1, `rgba(${rgb},${strength * 0.95})`);
  glow.addColorStop(0.34, `rgba(${rgb},${strength * 0.26})`);
  glow.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(-SPRITE / 2, -SPRITE / 2, SPRITE, SPRITE);
}

const PAINTERS = {
  mote(ctx, rgb) {
    paintGlow(ctx, rgb, 1);
  },
  star(ctx, rgb) {
    paintGlow(ctx, rgb, 0.5);
    const rays = ctx.createRadialGradient(0, 0, 0, 0, 0, SPRITE / 2);
    rays.addColorStop(0, '#fff');
    rays.addColorStop(0.24, `rgba(${rgb},1)`);
    rays.addColorStop(1, `rgba(${rgb},0.1)`);
    ctx.fillStyle = rays;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const reach = i % 2 ? SPRITE * 0.055 : SPRITE * 0.48;
      ctx.lineTo(Math.cos((i * TAU) / 8) * reach, Math.sin((i * TAU) / 8) * reach);
    }
    ctx.closePath();
    ctx.fill();
  },
  shard(ctx, rgb) {
    const glass = ctx.createLinearGradient(-22, -14, 22, 14);
    glass.addColorStop(0, 'rgba(255,255,255,0.92)');
    glass.addColorStop(0.36, `rgba(${rgb},0.5)`);
    glass.addColorStop(1, `rgba(${rgb},0.12)`);
    ctx.fillStyle = glass;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-24, 7);
    ctx.lineTo(-9, -14);
    ctx.lineTo(24, -7);
    ctx.lineTo(7, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
};

/** Painted once per colour onto a GPU-friendly canvas so every particle is a fast texture blit. */
function spriteFor(kind, rgb) {
  const key = `${kind}|${rgb}`;
  let image = sprites.get(key);
  if (!image) {
    image = document.createElement('canvas');
    image.width = SPRITE;
    image.height = SPRITE;
    const ctx = image.getContext('2d');
    if (ctx) {
      ctx.translate(SPRITE / 2, SPRITE / 2);
      PAINTERS[kind](ctx, rgb);
    }
    sprites.set(key, image);
  }
  return image;
}

function resizeCanvas(force = false) {
  if (!canvasEl) return;
  const compact = isCompact();
  // On phones, soft glowing stardust renders cleanly at 1x DPR while cutting GPU fill-rate by >50%.
  const nextScale = compact ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  // Avoid reallocating the GPU canvas mid-burst when the mobile virtual keyboard slides away.
  if (!force && rafId && Math.abs(w - canvasW) < 2) {
    canvasDirty = true;
    return;
  }
  if (!force && w === canvasW && h === canvasH && nextScale === canvasScale && !canvasDirty) return;
  canvasW = w;
  canvasH = h;
  canvasScale = nextScale;
  canvasDirty = false;
  canvasEl.width = Math.max(1, Math.round(w * canvasScale));
  canvasEl.height = Math.max(1, Math.round(h * canvasScale));
  canvasEl.style.width = `${w}px`;
  canvasEl.style.height = `${h}px`;
}

function ensureCanvas() {
  if (!canvasEl || !canvasEl.isConnected) {
    canvasEl = document.createElement('canvas');
    canvasEl.id = 'celebration-canvas';
    canvasEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvasEl);
    canvasCtx = canvasEl.getContext('2d', { alpha: true });
    resizeCanvas(true);
  } else if (canvasDirty || (!rafId && (canvasW !== window.innerWidth || canvasH !== window.innerHeight))) {
    resizeCanvas(true);
  }
  return canvasEl;
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => resizeCanvas(false), { passive: true });
}

/**
 * Throws `count` particles from a point, or from a circle of `radius` around it.
 * Angles are in degrees (-90 is up), speeds in px per frame, `wait` in frames.
 */
function emit({ x, y, count, mood, angle = -90, spread = 120, speed = [3, 9], radius = 0, scale = 1, wait = 0 }) {
  const palette = MOODS[mood];
  const compact = isCompact();
  const total = Math.max(4, Math.round(count * (compact ? 0.44 : 1)));
  for (let i = 0; i < total; i++) {
    // One particle per slice of the fan: random inside the slice, so there are no clumps and no gaps.
    const heading = ((angle + ((i + Math.random()) / total - 0.5) * spread) * Math.PI) / 180;
    const kind = MIX[i % MIX.length];
    const matter = MATTER[kind];
    const pace = between(speed);
    particles.push({
      image: spriteFor(kind, palette[Math.floor(Math.random() * palette.length)]),
      kind,
      x: x + Math.cos(heading) * radius + (Math.random() - 0.5) * 12,
      y: y + Math.sin(heading) * radius + (Math.random() - 0.5) * 8,
      vx: Math.cos(heading) * pace,
      vy: Math.sin(heading) * pace,
      size: between(matter.size) * scale,
      drag: matter.drag,
      fall: matter.fall,
      turn: kind === 'star' ? (Math.random() - 0.5) * 0.7 : Math.random() * TAU,
      spin: (Math.random() - 0.5) * (kind === 'star' ? 0.02 : 0.09),
      phase: Math.random() * TAU,
      beat: 0.12 + Math.random() * 0.16,
      life: -wait,
      maxLife: between(matter.life) * (compact ? 0.86 : 1)
    });
  }
  const cap = maxParticles();
  if (particles.length > cap) particles.splice(0, particles.length - cap);
}

/** A thin circle of light that opens and fades; with `stars` it carries a crown of them. */
function openRing({ x, y, from, to, rgb, maxLife = 44, wait = 0, stars = 0 }) {
  const compact = isCompact();
  rings.push({
    x,
    y,
    from,
    to,
    rgb,
    maxLife: compact ? Math.round(maxLife * 0.85) : maxLife,
    stars: compact ? Math.min(stars, 8) : stars,
    life: -wait,
    turn: Math.random() * TAU
  });
}

/** 1 for a light that may live out its life, falling to 0 for one that has been told to settle. */
const presence = light => (light.end === undefined ? 1 : Math.max(0, (light.end - light.life) / SETTLE));
const isLit = light => light.life < Math.min(light.maxLife, light.end ?? Infinity);

function drawParticle(ctx, p) {
  const age = p.life / p.maxLife;
  let alpha = (age < 0.08 ? age / 0.08 : age > 0.55 ? (1 - age) / 0.45 : 1) * presence(p);
  let turn = p.turn;
  let sx = p.size / SPRITE;
  let sy = sx;

  if (p.kind === 'shard') {
    // A tumbling pane: thin when edge-on, and it flashes as its face passes the light.
    const facing = Math.abs(Math.cos(p.phase + p.life * p.beat * 0.8));
    sy *= Math.max(0.14, facing);
    alpha *= 0.4 + 0.6 * Math.pow(facing, 6);
  } else {
    alpha *= 0.74 + 0.26 * Math.sin(p.phase + p.life * p.beat);
    if (p.kind === 'mote') {
      // A comet while it is fast, a round mote once it slows.
      const pace = Math.hypot(p.vx, p.vy);
      turn = Math.atan2(p.vy, p.vx);
      sx *= 1 + pace * 0.3;
      sy /= 1 + pace * 0.06;
    }
  }

  const cos = Math.cos(turn) * canvasScale;
  const sin = Math.sin(turn) * canvasScale;
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.setTransform(cos * sx, sin * sx, -sin * sy, cos * sy, p.x * canvasScale, p.y * canvasScale);
  ctx.drawImage(p.image, -SPRITE / 2, -SPRITE / 2);
}

function drawRing(ctx, ring, compact) {
  const age = ring.life / ring.maxLife;
  const fade = Math.pow(1 - age, 1.5) * presence(ring);
  const reach = ring.from + (ring.to - ring.from) * (1 - Math.pow(1 - age, 3));

  ctx.setTransform(canvasScale, 0, 0, canvasScale, ring.x * canvasScale, ring.y * canvasScale);
  ctx.beginPath();
  ctx.arc(0, 0, reach, 0, TAU);
  ctx.strokeStyle = `rgb(${ring.rgb})`;
  if (!compact) {
    ctx.globalAlpha = fade * 0.16;
    ctx.lineWidth = 12 * (1 - age) + 2;
    ctx.stroke();
  }
  ctx.globalAlpha = fade * (compact ? 0.72 : 0.9);
  ctx.lineWidth = (compact ? 2.2 : 1.5) * (1 - age) + 0.6;
  ctx.stroke();

  for (let i = 0; i < ring.stars; i++) {
    const at = ring.turn + (i / ring.stars) * TAU + age * 0.5;
    const size = (i % 2 ? 22 : 36) * (0.5 + 0.5 * Math.sin(Math.min(1, age * 1.4) * Math.PI));
    ctx.globalAlpha = Math.min(1, fade * 1.4) * (0.78 + 0.22 * Math.sin(ring.life * 0.32 + i * 1.7));
    ctx.drawImage(spriteFor('star', i % 2 ? CHAMPAGNE : ring.rgb), Math.cos(at) * reach - size / 2, Math.sin(at) * reach - size / 2, size, size);
  }
}

function tick(now) {
  if (!canvasCtx || !canvasEl) {
    rafId = 0;
    return;
  }

  const ctx = canvasCtx;
  const dt = lastFrame ? Math.min((now - lastFrame) / 16.667, 2.2) : 1;
  lastFrame = now;
  const compact = isCompact();

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  // Overlapping lights add up, the way they do in the 3D scene.
  ctx.globalCompositeOperation = 'lighter';

  let ringWrite = 0;
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    ring.life += dt;
    if (!isLit(ring)) continue;
    rings[ringWrite++] = ring;
    if (ring.life >= 0) drawRing(ctx, ring, compact);
  }
  rings.length = ringWrite;

  let partWrite = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.life += dt;
    if (!isLit(p)) continue;
    particles[partWrite++] = p;
    if (p.life < 0) continue;
    const drag = Math.pow(p.drag, dt);
    p.vx *= drag;
    p.vy = p.vy * drag + p.fall * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.turn += p.spin * dt;
    drawParticle(ctx, p);
  }
  particles.length = partWrite;

  if (particles.length || rings.length) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = 0;
    lastFrame = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    canvasEl.hidden = true;
    if (canvasDirty) resizeCanvas(true);
  }
}

/** Pre-paints sprites and warms up the persistent canvas once so the first burst never stalls. */
export function rehearseCelebration() {
  if (rafId || !getFxSettings().animations || reducedMotion() || typeof document === 'undefined') return;
  for (const palette of Object.values(MOODS)) {
    for (const rgb of palette) Object.keys(PAINTERS).forEach(kind => spriteFor(kind, rgb));
  }
  const canvas = ensureCanvas();
  if (!canvasCtx) return;
  canvas.hidden = false;
  canvas.style.opacity = '0.004';
  canvasCtx.setTransform(1, 0, 0, 1, 0, 0);
  canvasCtx.globalCompositeOperation = 'lighter';
  drawRing(canvasCtx, { x: 120, y: 120, from: 40, to: 80, rgb: GOLD, maxLife: 20, life: 6, turn: 0, stars: 4 }, isCompact());
  canvasCtx.drawImage(spriteFor('star', GOLD), 88, 88);
  setTimeout(() => {
    if (rafId || pendingLaunchRaf || canvasEl !== canvas) return; // a real burst has taken over
    canvasCtx.setTransform(1, 0, 0, 1, 0, 0);
    canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.opacity = '';
    canvas.hidden = true;
  }, 160);
}

/** The page has moved on: what is left of the last burst fades within 0.2 s, so the next question can be read at once. */
export function settleCelebration() {
  if (pendingLaunchRaf) {
    cancelAnimationFrame(pendingLaunchRaf);
    pendingLaunchRaf = 0;
  }
  particles = particles.filter(p => p.life >= 0);
  rings = rings.filter(ring => ring.life >= 0);
  for (let i = 0; i < rings.length; i++) rings[i].end ??= rings[i].life + SETTLE;
  for (let i = 0; i < particles.length; i++) particles[i].end ??= particles[i].life + SETTLE;
  if (typeof document !== 'undefined') {
    document.querySelectorAll('.celebrate-float').forEach(tag => tag.animate({ opacity: 0 }, { duration: 200, fill: 'forwards' }));
  }
}

function startParticles() {
  const canvas = ensureCanvas();
  canvas.hidden = false;
  canvas.style.opacity = '';
  if (!rafId) {
    lastFrame = 0;
    rafId = requestAnimationFrame(tick);
  }
}

function pickPraise(level, combo, mode) {
  if (level === 'corrected') return '订正完成 · 记忆加深';
  if (level === 'assisted') return '借助提示完成';
  if (combo >= 10 && combo % 5 === 0) return `${combo} 连击 · 状态极佳`;
  if (combo >= 5 && combo % 5 === 0) return `${combo} 连击 · 节奏稳定`;
  if (combo >= 3) return `${combo} 连对 · 稳步推进`;
  const pool = mode === 'recall'
    ? ['词义精准', '语境领会', '记忆清晰']
    : mode === 'dictation'
      ? ['听辨精准', '拼写流畅', '准确无误']
      : ['拼写准确', '稳稳记住', '干脆利落'];
  return pool[Math.floor(Math.random() * pool.length)];
}

function spawnFloatingTag(anchor, rect, text, tone = 'good') {
  if (!anchor || reducedMotion()) return;
  document.querySelectorAll('.celebrate-float').forEach(el => el.remove());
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

  if (pendingLaunchRaf) cancelAnimationFrame(pendingLaunchRaf);
  // Defer particle emission by one frame so DOM patch & mobile keyboard dismissal settle without sync reflow.
  pendingLaunchRaf = requestAnimationFrame(() => {
    pendingLaunchRaf = 0;
    const anchor = document.querySelector(anchorSelector);
    const rect = anchor?.getBoundingClientRect() ?? {
      left: window.innerWidth * 0.25,
      right: window.innerWidth * 0.75,
      top: window.innerHeight * 0.35,
      width: window.innerWidth * 0.5,
      height: 220
    };

    const x = rect.left + rect.width / 2;
    const y = rect.top + Math.min(rect.height * 0.42, 160);

    if (level === 'correct') {
      if (isMilestone) {
        // A crown of gold stars opens around the card; every second milestone (10, 20…) gets a fuller one.
        const reach = Math.max(120, Math.min(rect.width * 0.4, 250));
        openRing({ x, y, from: 26, to: reach, rgb: GOLD, maxLife: 74, stars: combo % 10 === 0 ? 16 : 12 });
        openRing({ x, y, from: 12, to: reach * 0.62, rgb: CHAMPAGNE, maxLife: 48, wait: 9 });
        emit({ x, y, count: 42, mood: 'gold', spread: 360, speed: [2.5, 9.5], radius: 22, scale: 1.08 });
        emit({ x: rect.left + 24, y: y + 26, count: 16, mood: 'gold', angle: -62, spread: 64, speed: [5, 11], wait: 5 });
        emit({ x: rect.right - 24, y: y + 26, count: 16, mood: 'gold', angle: -118, spread: 64, speed: [5, 11], wait: 5 });
      } else {
        const streak = combo >= 2;
        openRing({ x, y, from: 14, to: streak ? 132 : 104, rgb: EMERALD, maxLife: 38 });
        emit({ x, y, count: streak ? 32 : 24, mood: 'emerald', spread: streak ? 176 : 150, speed: [3, streak ? 10 : 8.6], radius: 10 });
      }
      startParticles();
      spawnFloatingTag(anchor, rect, pickPraise(level, combo, mode), isMilestone ? 'milestone' : 'good');
    } else {
      emit({ x, y, count: 14, mood: 'amber', spread: 118, speed: [2.2, 6.2], scale: 0.88 });
      startParticles();
      spawnFloatingTag(anchor, rect, pickPraise(level, 0, mode), 'soft');
    }
  });
}

/** `delay` (ms) holds the light back until the result ring has filled; the sound still plays at once. */
export function celebrateCompletion({ accuracy = 100, total = 0, good = 0, anchorSelector = '.result-header', delay = 0 } = {}) {
  const fx = getFxSettings();
  if (!total) return;

  if (fx.sound && (accuracy >= 50 || good > 0)) {
    playCelebrationSound('complete', good);
  }

  if (!fx.animations || reducedMotion() || typeof document === 'undefined') return;

  const bloom = () => {
    const anchor = document.querySelector(anchorSelector);
    // The learner may already have moved on while the ring was filling.
    if (delay > 0 && !anchor) return;
    const rect = anchor?.getBoundingClientRect() ?? {
      left: window.innerWidth * 0.25,
      right: window.innerWidth * 0.75,
      top: 120,
      width: window.innerWidth * 0.5,
      height: 140
    };
    const emblem = anchor?.querySelector('.result-emblem')?.getBoundingClientRect();
    const x = emblem ? emblem.left + emblem.width / 2 : rect.left + rect.width / 2;
    const y = emblem ? emblem.top + emblem.height / 2 : rect.top + rect.height * 0.52;
    const rim = emblem ? emblem.width * 0.42 : 40;

    if (accuracy >= 80) {
      openRing({ x, y, from: rim, to: rim * 2.7, rgb: GOLD, maxLife: 78, stars: 14 });
      openRing({ x, y, from: rim, to: rim * 1.9, rgb: EMERALD, maxLife: 52, wait: 8 });
      emit({ x, y, count: 50, mood: 'gold', spread: 360, speed: [2.4, 9], radius: rim, scale: 1.1 });
      emit({ x: rect.left + 32, y: y + 22, count: 20, mood: 'emerald', angle: -58, spread: 70, speed: [5.4, 11.2], wait: 10 });
      emit({ x: rect.right - 32, y: y + 22, count: 20, mood: 'emerald', angle: -122, spread: 70, speed: [5.4, 11.2], wait: 10 });
    } else {
      openRing({ x, y, from: rim, to: rim * 1.8, rgb: accuracy >= 50 ? EMERALD : AMBER, maxLife: 50 });
      emit({ x, y, count: 26, mood: accuracy >= 50 ? 'emerald' : 'amber', spread: 360, speed: [2, 6.4], radius: rim });
    }
    startParticles();
  };

  if (delay > 0) setTimeout(bloom, delay);
  else requestAnimationFrame(bloom);
}
