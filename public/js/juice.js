// Game feel for the big screen and the phones. Anything that reacts is a
// spring, so it overshoots and settles instead of easing. Effects draw on one
// canvas over the page. Nothing in here knows about any one game.

export const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const INK = { red: '#ff4b2b', blue: '#2f5cff', yellow: '#ffd23f', paper: '#f3ecdc', ink: '#141414', dust: '#8b8478' };
const SCRAPS = [INK.red, INK.yellow, INK.blue, INK.paper];

// Sizes are in rem, so effects scale with the big screen the way the layout does.
let rem = 16;
function measure() {
  rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

// ---- springs ----------------------------------------------------------------
// One set per element: rest value, stiffness, damping.
const SPEC = {
  x: [0, 260, 15],
  y: [0, 260, 15],
  r: [0, 200, 11],
  s: [1, 340, 13],
  q: [0, 420, 12], // squash: wider and shorter when positive
};
const bodies = new Map();

function body(el) {
  let b = bodies.get(el);
  if (!b) {
    b = {};
    for (const [k, [rest, stiff, damp]] of Object.entries(SPEC)) b[k] = { x: rest, v: 0, t: rest, k: stiff, c: damp };
    bodies.set(el, b);
  }
  return b;
}

// Hit an element and let it ring. Values are speeds: x and y in rem a second,
// r in degrees a second, s and q in scale a second.
export function kick(el, hit) {
  if (!el || reduce) return;
  const b = body(el);
  for (const k in hit) if (b[k]) b[k].v += hit[k];
  wake();
}

// Start an element away from its place and let it spring home. x and y in rem.
export function fling(el, from) {
  if (!el || reduce) return;
  const b = body(el);
  for (const k in from) if (b[k]) b[k].x += from[k];
  paint(el, b);
  wake();
}

// Change the page (reorder a list, say), then spring every element from where
// it was to where it is now.
export function flip(els, change) {
  if (reduce) {
    change();
    return;
  }
  measure();
  const before = els.map((el) => el.getBoundingClientRect());
  change();
  els.forEach((el, i) => {
    const now = el.getBoundingClientRect();
    const k = now.width / el.offsetWidth || 1; // the view may be scaled to fit
    const dx = (before[i].left - now.left) / k;
    const dy = (before[i].top - now.top) / k;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) fling(el, { x: dx / rem, y: dy / rem });
  });
}

function paint(el, b) {
  const s = Math.max(0.2, b.s.x);
  el.style.transform = `translate(${b.x.x.toFixed(3)}rem, ${b.y.x.toFixed(3)}rem) rotate(${b.r.x.toFixed(2)}deg) scale(${(s + b.q.x).toFixed(4)}, ${(s - b.q.x).toFixed(4)})`;
}

function stepBodies(dt) {
  for (const [el, b] of bodies) {
    if (!el.isConnected) {
      bodies.delete(el);
      continue;
    }
    let moving = false;
    for (const k in b) {
      const sp = b[k];
      sp.v += (-sp.k * (sp.x - sp.t) - sp.c * sp.v) * dt;
      sp.x += sp.v * dt;
      if (Math.abs(sp.x - sp.t) > 0.001 || Math.abs(sp.v) > 0.01) moving = true;
    }
    if (moving) paint(el, b);
    else {
      el.style.transform = '';
      bodies.delete(el);
    }
  }
}

// ---- the effects canvas -----------------------------------------------------
let cv = null;
let ctx = null;
let vw = 0;
let vh = 0;
let dirty = false;
const effects = [];
const parts = [];
const easeOut = (p) => 1 - (1 - p) ** 3;

function size() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  vw = window.innerWidth;
  vh = window.innerHeight;
  cv.width = vw * dpr;
  cv.height = vh * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  measure();
}

function canvas() {
  if (cv) return true;
  if (reduce) return false;
  cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:50';
  document.body.append(cv);
  ctx = cv.getContext('2d');
  size();
  addEventListener('resize', size);
  return true;
}

// Pixels to rem, for sizing an effect to an element.
export function rems(px) {
  measure();
  return px / rem;
}

// Where an element is on screen. ax and ay pick the point: 0.5, 0.5 is the middle.
export function at(el, ax = 0.5, ay = 0.5) {
  const r = el.getBoundingClientRect();
  return [r.left + r.width * ax, r.top + r.height * ay];
}

// Paper scraps thrown out from a point.
export function burst(x, y, { n = 14, speed = 22, colors = SCRAPS, size: sz = 0.55, up = 0.35, life = 0.8, gravity = 62 } = {}) {
  if (!canvas()) return;
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * rem * (0.4 + Math.random() * 0.8);
    parts.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - speed * rem * up,
      g: gravity * rem,
      drag: 0.985,
      r: Math.random() * 6,
      vr: (Math.random() - 0.5) * 20,
      s: sz * rem * (0.6 + Math.random() * 0.8),
      life: 0,
      max: life * (0.7 + Math.random() * 0.6),
      c: colors[k % colors.length],
      round: Math.random() < 0.35,
    });
  }
  wake();
}

// A ring that grows and thins out.
export function ring(x, y, { color = INK.yellow, radius = 6, dur = 420, width = 0.7 } = {}) {
  if (!canvas()) return;
  const R = radius * rem;
  const W = width * rem;
  effects.push({ t: 0, dur, draw(p) {
    ctx.globalAlpha = 1 - p;
    ctx.strokeStyle = color;
    ctx.lineWidth = W * (1 - p) + 1;
    ctx.beginPath();
    ctx.arc(x, y, R * 0.25 + easeOut(p) * R * 0.75, 0, 7);
    ctx.stroke();
  } });
  wake();
}

// Short lines flying outward, the comic-book way of saying something landed.
export function lines(x, y, { n = 12, radius = 5, len = 5, color = INK.yellow, dur = 320, width = 0.3 } = {}) {
  if (!canvas()) return;
  const off = Math.random() * 6;
  const R = radius * rem;
  const L = len * rem;
  const W = width * rem;
  effects.push({ t: 0, dur, draw(p) {
    const e = easeOut(p);
    ctx.strokeStyle = color;
    ctx.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
    ctx.lineCap = 'round';
    ctx.lineWidth = W * (1 - p * 0.6);
    for (let k = 0; k < n; k++) {
      const ang = off + (k / n) * Math.PI * 2;
      const r1 = R + e * L * 0.55;
      const r2 = R + L * 0.15 + Math.min(1, p * 2) ** 0.5 * L;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1);
      ctx.lineTo(x + Math.cos(ang) * r2, y + Math.sin(ang) * r2);
      ctx.stroke();
    }
  } });
  wake();
}

// The whole screen blinks once.
export function flash(color = INK.paper, strength = 0.5, dur = 260) {
  if (!canvas()) return;
  effects.push({ t: 0, dur, draw(p) {
    ctx.globalAlpha = strength * (1 - p) ** 2;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, vw, vh);
  } });
  wake();
}

function scrap(x, y, vx, vy, k) {
  return {
    x, y, vx, vy,
    g: 20 * rem,
    drag: 0.972,
    r: Math.random() * 6,
    vr: (Math.random() - 0.5) * 9,
    s: rem * (0.7 + Math.random() * 0.7),
    life: 0,
    max: 3.2 + Math.random() * 2.2,
    c: SCRAPS[k % 3],
    round: k % 4 === 0,
    paper: Math.random() * 6, // flutter phase
  };
}

// Two cannons fire paper from the bottom corners, then more drifts down.
export function confetti({ n = 70, rain = 3500 } = {}) {
  if (!canvas()) return;
  for (let k = 0; k < n; k++) {
    const left = k % 2 === 0;
    const ang = 0.35 + Math.random() * 0.75; // off straight up, toward the middle
    const v = rem * (60 + Math.random() * 50);
    parts.push(scrap(left ? -rem : vw + rem, vh * (0.8 + Math.random() * 0.2), Math.sin(ang) * v * (left ? 1 : -1), -Math.cos(ang) * v, k));
  }
  if (rain > 0) {
    let k = 0;
    effects.push({ t: 0, dur: rain, last: 0, draw() {
      if (this.t - this.last < 45) return;
      this.last = this.t;
      parts.push(scrap(Math.random() * vw, -rem * 2, (Math.random() - 0.5) * rem * 6, rem * (4 + Math.random() * 8), k++));
    } });
  }
  wake();
}

function drawFx(dt) {
  if (!ctx) return;
  if (!effects.length && !parts.length) {
    if (dirty) ctx.clearRect(0, 0, vw, vh);
    dirty = false;
    return;
  }
  dirty = true;
  ctx.clearRect(0, 0, vw, vh);
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.t += dt * 1000;
    const p = Math.min(e.t / e.dur, 1);
    ctx.save();
    e.draw(p);
    ctx.restore();
    if (p >= 1) effects.splice(i, 1);
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i];
    q.life += dt;
    q.vy += q.g * dt;
    q.vx *= q.drag;
    if (q.paper != null) q.vy *= 0.972;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.r += q.vr * dt;
    const a = 1 - q.life / q.max;
    if (a <= 0 || q.y > vh + 4 * rem) {
      parts.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = Math.min(1, a * (q.paper != null ? 4 : 1.6));
    ctx.fillStyle = q.c;
    ctx.translate(q.x, q.y);
    ctx.rotate(q.r);
    let w = q.paper != null ? q.s : q.s * (0.5 + a * 0.5);
    const hgt = q.round ? w : w * 1.4;
    // a falling scrap turns over as it flutters
    if (q.paper != null) w *= Math.cos(q.paper + q.life * 7);
    ctx.beginPath();
    if (q.round) ctx.ellipse(0, 0, Math.abs(w) / 2, hgt / 2, 0, 0, 7);
    else ctx.rect(-w / 2, -hgt / 2, w, hgt);
    ctx.fill();
    ctx.restore();
  }
}

// ---- numbers that roll -------------------------------------------------------
const counters = [];

// Rolls a number up to its value. onTick fires as it climbs, about 16 times a
// second at most, with how far along it is (0 to 1).
export function countUp(el, from, to, { dur = 700, fmt = String, onTick = null, onDone = null } = {}) {
  if (!el) return;
  if (reduce || from === to) {
    el.textContent = fmt(to);
    if (onDone) onDone();
    return;
  }
  el.textContent = fmt(from);
  counters.push({ el, from, to, dur, fmt, onTick, onDone, t: 0, tick: 0 });
  wake();
}

function stepCounters(dt) {
  for (let i = counters.length - 1; i >= 0; i--) {
    const c = counters[i];
    if (!c.el.isConnected) {
      counters.splice(i, 1);
      continue;
    }
    c.t += dt * 1000;
    const p = Math.min(1, c.t / c.dur);
    const text = c.fmt(Math.round(c.from + (c.to - c.from) * easeOut(p)));
    if (c.el.textContent !== text) {
      c.el.textContent = text;
      if (c.onTick && c.t - c.tick > 60) {
        c.tick = c.t;
        c.onTick(p);
      }
    }
    if (p >= 1) {
      counters.splice(i, 1);
      kick(c.el, { s: 2.6 });
      if (c.onDone) c.onDone();
    }
  }
}

// ---- one loop for all of it --------------------------------------------------
let running = false;
let lastT = 0;

function wake() {
  if (running) return;
  running = true;
  lastT = performance.now();
  requestAnimationFrame(loop);
}

function loop(now) {
  const dt = Math.min(0.033, (now - lastT) / 1000);
  lastT = now;
  stepBodies(dt);
  stepCounters(dt);
  drawFx(dt);
  if (bodies.size || counters.length || effects.length || parts.length) requestAnimationFrame(loop);
  else {
    drawFx(0); // wipe the last frame
    running = false;
  }
}

// ---- touch --------------------------------------------------------------------

// A short buzz on phones that can. iPhones cannot, so nothing may depend on it.
export function buzz(pattern) {
  try {
    if (!navigator.vibrate) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate(pattern);
  } catch { /* not allowed, fine */ }
}

// Every button squashes under the finger and springs back when let go.
export function pressy(onPress) {
  const hit = (e) => (e.target instanceof Element ? e.target.closest('button, a.btn') : null);
  addEventListener('pointerdown', (e) => {
    const b = hit(e);
    if (!b || b.disabled) return;
    kick(b, { q: 2.2, s: -1.2 });
    if (onPress) onPress(b);
  });
  addEventListener('pointerup', (e) => {
    const b = hit(e);
    if (b && !b.disabled) kick(b, { q: -1.5, s: 1 });
  });
}
