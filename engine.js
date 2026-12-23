'use strict';
/* Движок: кисти, маска мазка, слои, история. Без DOM-интерфейса. */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ---------- Цвет ---------- */

function hsvToRgb(h, s, v) {
  const f = n => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const v = Math.max(r, g, b), c = v - Math.min(r, g, b);
  let h = 0;
  if (c) h = v === r ? ((g - b) / c) % 6 : v === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return [(h * 60 + 360) % 360, v ? c / v : 0, v];
}
const rgbToHex = c => '#' + c.map(x => x.toString(16).padStart(2, '0')).join('');
function hexToRgb(hex) {
  let m = String(hex).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(m)) m = m.replace(/./g, '$&$&');
  if (!/^[0-9a-f]{6}$/i.test(m)) return null;
  return [0, 2, 4].map(i => parseInt(m.slice(i, i + 2), 16));
}

/* ---------- Текстуры: порог 0..1 на плитке 64×64 ---------- */

const TEXTURES = (() => {
  const tile = fn => {
    const t = new Float32Array(4096);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) t[y * 64 + x] = fn(x, y);
    return t;
  };
  const hash = (x, y) => {
    let n = Math.imul(x + 11, 374761393) + Math.imul(y + 7, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return {
    dither: tile((x, y) => {
      let v = 0;
      for (let b = 0; b < 3; b++) {
        const xb = (x >> b) & 1, yb = (y >> b) & 1;
        v = v * 4 + (xb ^ yb) * 2 + yb;
      }
      return (v + 0.5) / 64;
    }),
    chalk: tile((x, y) => hash(x, y) * 0.6 + hash(x >> 1, (y >> 1) + 99) * 0.4),
    hatch: tile((x, y) => [0.05, 0.6, 0.95, 0.6][(x + y) & 3]),
  };
})();

/* ---------- Кисти ---------- */

const BRUSH_BASE = {
  name: 'Кисть', shape: 'round', size: 4, opacity: 1, density: 1, texture: 'none',
  hardness: 1, ratio: 1, angle: 0, spacing: 0.08, scatter: 0, smooth: 0.2, minSize: 0.1,
  pSize: false, pOpacity: false, pDensity: false, pixelPerfect: false,
  stab: 'ema',                                              // стабилизатор: 'ema' | 'avg' | 'rope'
  pHardness: false, pSat: false, pScatter: false,           // что ещё меняет нажим
  rSize: 0, rAngle: 0, rOpacity: 0,                         // случайный разброс отпечатков
  angleSrc: 'none', tSize: 0,                               // угол от 'tilt' | 'twist', рост от наклона
};
const BRUSH_LIMITS = {
  size: [1, 128], opacity: [0.01, 1], density: [0.01, 1], hardness: [0, 1], ratio: [0.1, 1], angle: [0, 180],
  spacing: [0.02, 2], scatter: [0, 2], smooth: [0, 1], minSize: [0, 1], rSize: [0, 1], rAngle: [0, 1], rOpacity: [0, 1], tSize: [0, 1],
};
const BRUSH_ENUMS = {
  shape: ['round', 'square'], texture: ['none', 'dither', 'chalk', 'hatch', 'random'],
  stab: ['ema', 'avg', 'rope'], angleSrc: ['none', 'tilt', 'twist'],
};
/* Приводит кисть из файла или старых настроек к текущему набору полей. */
function cleanBrush(o) {
  const b = { ...BRUSH_BASE };
  if (typeof o?.id === 'string') b.id = o.id;
  for (const k in BRUSH_BASE) {
    const v = o?.[k];
    if (typeof v !== typeof BRUSH_BASE[k]) continue;
    if (BRUSH_LIMITS[k]) { if (Number.isFinite(v)) b[k] = clamp(v, ...BRUSH_LIMITS[k]); }
    else if (!BRUSH_ENUMS[k] || BRUSH_ENUMS[k].includes(v)) b[k] = v;
  }
  b.size = Math.round(b.size);
  b.name = b.name.slice(0, 24) || 'Кисть';
  return b;
}
const DEFAULT_BRUSHES = [
  { id: 'pixel', name: 'Пиксель', shape: 'square', size: 1, smooth: 0.1, pixelPerfect: true },
  { id: 'round', name: 'Круглая', size: 6, pSize: true },
  { id: 'square', name: 'Квадратная', shape: 'square', size: 6, pSize: true, smooth: 0.1 },
  { id: 'ink', name: 'Тушь', size: 12, pSize: true, minSize: 0, smooth: 0.5 },
  { id: 'nib', name: 'Плоское перо', size: 14, ratio: 0.2, angle: 45, pSize: true, minSize: 0.4, smooth: 0.3 },
  { id: 'dither', name: 'Дизеринг', size: 18, texture: 'dither', density: 0.9, pDensity: true },
  { id: 'chalk', name: 'Мел', size: 12, texture: 'chalk', density: 0.75, pDensity: true, pSize: true, minSize: 0.6 },
  { id: 'spray', name: 'Спрей', size: 28, texture: 'random', density: 0.05, pDensity: true, hardness: 0.1 },
  { id: 'hatch', name: 'Штриховка', size: 16, texture: 'hatch', density: 0.5, pSize: true, minSize: 0.4 },
  { id: 'soft', name: 'Мягкая', size: 32, hardness: 0, opacity: 0.8, pOpacity: true },
].map(b => ({ ...BRUSH_BASE, ...b }));
const DEFAULT_ERASER = { ...BRUSH_BASE, id: 'eraser', name: 'Ластик', size: 10, pSize: true, minSize: 0.3 };

const tipCache = new Map();
function getTip(b, size, angle = b.angle, hardness = b.hardness) {
  if (b.shape === 'round' && b.ratio === 1) angle = 0;
  const key = `${b.shape}|${size}|${hardness}|${b.ratio}|${angle}`;
  let tip = tipCache.get(key);
  if (tip) return tip;
  // Повёрнутому квадрату нужно больше места, чётность сохраняем, чтобы центр не прыгал.
  const pad = b.shape === 'square' && angle % 90 ? Math.ceil(size * 0.21) * 2 : 0;
  const n = size + pad, r = size / 2, a = new Uint8Array(n * n);
  const rad = (angle * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const ry = Math.min(r, Math.max(0.75, r * b.ratio));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = i + 0.5 - n / 2, dy = j + 0.5 - n / 2;
    const u = Math.abs(dx * cs - dy * sn) / r, v = Math.abs(dx * sn + dy * cs) / ry;
    let t = b.shape === 'square' ? Math.max(u, v) : Math.sqrt(u * u + v * v);
    if (size === 3 && b.shape === 'round') t *= 1.08; // круг 3 px — крест, а не квадрат
    if (t > 1.0001) continue;
    let k = 1;
    if (hardness < 1 && t > hardness) {
      k = (1 - t) / (1 - hardness);
      k = k * k * (3 - 2 * k);
    }
    a[j * n + i] = Math.round(k * 255);
  }
  if (size === 1) a.fill(255);
  tip = { n, a };
  if (tipCache.size > 600) tipCache.clear();
  tipCache.set(key, tip);
  return tip;
}

/* Угол отпечатка с учётом пера. Шаг 5° держит кэш отпечатков небольшим. */
function dynAngle(b, pen, jitter) {
  let a = b.angle;
  if (pen && b.angleSrc !== 'none' && pen[b.angleSrc] != null) a += pen[b.angleSrc];
  if (jitter && b.rAngle) a += (Math.random() - 0.5) * 180 * b.rAngle;
  return a === b.angle ? a : (((Math.round(a / 5) * 5) % 180) + 180) % 180;
}

const brushSize = (b, p) =>
  Math.max(1, Math.round(b.pSize ? b.size * (b.minSize + (1 - b.minSize) * p) : b.size));

/* ---------- Прямоугольники ---------- */

const emptyRect = () => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const isEmpty = r => r.x1 <= r.x0 || r.y1 <= r.y0;
function growRect(r, x0, y0, x1, y1) {
  if (x0 < r.x0) r.x0 = x0;
  if (y0 < r.y0) r.y0 = y0;
  if (x1 > r.x1) r.x1 = x1;
  if (y1 > r.y1) r.y1 = y1;
  return r;
}
const unionRect = (a, b) => growRect({ ...a }, b.x0, b.y0, b.x1, b.y1);

/* ---------- Маска мазка ----------
   Штампы пишут максимум, поэтому полупрозрачный мазок не темнеет на самопересечениях. */

class Surface {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.mask = new Uint8Array(w * h);
    this.dirty = emptyRect(); // изменилось с последнего кадра
    this.total = emptyRect(); // весь мазок
    this.tone = null;         // нажим в каждой точке, нужен для насыщенности
    this.toneOn = false;
  }
  useTone(on) {
    this.toneOn = on;
    if (on) this.tone ??= new Uint8Array(this.w * this.h);
  }
  clear() {
    const r = this.total;
    if (!isEmpty(r)) for (let y = r.y0; y < r.y1; y++) this.mask.fill(0, y * this.w + r.x0, y * this.w + r.x1);
    this.total = emptyRect();
    this.dirty = emptyRect();
  }
  grow(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0);
    x1 = Math.min(this.w, x1); y1 = Math.min(this.h, y1);
    if (x1 <= x0 || y1 <= y0) return;
    growRect(this.dirty, x0, y0, x1, y1);
    growRect(this.total, x0, y0, x1, y1);
  }
  blit(tip, ox, oy, alpha, density, texture, fx, fy, tv) {
    const { w, h, mask } = this, { n, a } = tip, tone = this.toneOn ? this.tone : null;
    const tex = TEXTURES[texture], rnd = texture === 'random';
    for (let j = 0; j < n; j++) {
      const py = fy ? h - 1 - oy - j : oy + j;
      if (py < 0 || py >= h) continue;
      for (let i = 0; i < n; i++) {
        const ta = a[j * n + i];
        if (!ta) continue;
        const px = fx ? w - 1 - ox - i : ox + i;
        if (px < 0 || px >= w) continue;
        let m;
        if (rnd) m = Math.random() * 255 < density * ta ? alpha : 0;
        else if (tex) m = tex[((py & 63) << 6) | (px & 63)] * 255 < density * ta ? alpha : 0;
        else m = (alpha * ta) / 255;
        const k = py * w + px;
        if (m > mask[k]) { mask[k] = m; if (tone) tone[k] = tv; }
        else if (tone && m && m === mask[k] && tv > tone[k]) tone[k] = tv;
      }
    }
    const x = fx ? w - ox - n : ox, y = fy ? h - oy - n : oy;
    this.grow(x, y, x + n, y + n);
  }
  stamp(b, x, y, p, sym, pen) {
    let size = brushSize(b, p);
    if (pen && b.tSize) size *= 1 + 2 * b.tSize * pen.lean;
    if (b.rSize) size *= 1 - b.rSize * Math.random();
    size = clamp(Math.round(size), 1, 256);
    const hard = b.pHardness ? Math.round(b.hardness * p * 10) / 10 : b.hardness;
    const tip = getTip(b, size, dynAngle(b, pen, true), hard);
    if (b.scatter) {
      const s = 2 * b.scatter * b.size * (b.pScatter ? p : 1);
      x += (Math.random() - 0.5) * s;
      y += (Math.random() - 0.5) * s;
    }
    const alpha = Math.round(255 * b.opacity * (b.pOpacity ? p : 1) * (1 - b.rOpacity * Math.random()));
    if (!alpha) return;
    const d = b.density * (b.pDensity ? p : 1), tv = Math.round(p * 255);
    const ox = Math.round(x - tip.n / 2), oy = Math.round(y - tip.n / 2);
    this.blit(tip, ox, oy, alpha, d, b.texture, false, false, tv);
    if (sym.x) this.blit(tip, ox, oy, alpha, d, b.texture, true, false, tv);
    if (sym.y) this.blit(tip, ox, oy, alpha, d, b.texture, false, true, tv);
    if (sym.x && sym.y) this.blit(tip, ox, oy, alpha, d, b.texture, true, true, tv);
  }
}
const NO_SYM = { x: false, y: false };

class Stroke {
  /* scale: экранных пикселей на пиксель рисунка, чтобы «верёвка» была одной длины при любом масштабе */
  constructor(surface, brush, sym = NO_SYM, scale = 1) {
    this.s = surface; this.b = brush; this.sym = sym;
    this.carry = 0;
    this.pen = null;           // { lean, tilt, twist } от последнего события
    this.rope = brush.stab === 'rope' ? (brush.smooth * 90) / scale : 0;
    this.win = brush.stab === 'avg' ? [] : null;
    this.perfect = brush.pixelPerfect && brush.size === 1 && !brush.scatter;
    surface.useTone(brush.pSat);
  }
  begin(x, y, p, pen) {
    this.pen = pen;
    this.cur = { x, y, p };    // сглаженная точка
    this.raw = { x, y, p };    // последняя точка пера
    this.mid = { x, y, p };    // докуда уже нарисовано
    if (this.win) this.win = [{ x, y }];
    this.put(x, y, p);
    if (this.perfect) this.s.stamp(this.b, x, y, p, this.sym, pen);
    this.carry = this.step(p);
  }
  move(x, y, p, pen) {
    this.pen = pen;
    this.raw = { x, y, p };
    const c = this.cur, q = c.p + (p - c.p) * 0.6;
    if (this.b.stab === 'rope') {
      // Линия движется, только когда верёвка между пером и кистью натянута.
      const d = Math.hypot(x - c.x, y - c.y), k = d > this.rope ? (d - this.rope) / d : 0;
      if (k) this.advance(c.x + (x - c.x) * k, c.y + (y - c.y) * k, q);
      else this.cur = { x: c.x, y: c.y, p: q };
    } else if (this.win) {
      this.win.push({ x, y });
      while (this.win.length > 1 + Math.round(this.b.smooth * 40)) this.win.shift();
      this.average(q);
    } else {
      const k = 1 - this.b.smooth * 0.93;
      this.advance(c.x + (x - c.x) * k, c.y + (y - c.y) * k, q);
    }
  }
  average(p) {
    let x = 0, y = 0;
    for (const w of this.win) { x += w.x; y += w.y; }
    this.advance(x / this.win.length, y / this.win.length, p);
  }
  advance(x, y, p) {
    const c = this.cur, next = { x, y, p };
    const m = { x: (c.x + x) / 2, y: (c.y + y) / 2, p: (c.p + p) / 2 };
    this.curve(this.mid, c, m);
    this.mid = m;
    this.cur = next;
  }
  end() {
    if (this.win) while (this.win.length > 1) { this.win.shift(); this.average(this.cur.p); }
    this.seg(this.mid, this.cur);
    if (this.b.stab !== 'rope') this.seg(this.cur, { x: this.raw.x, y: this.raw.y, p: this.cur.p });
    this.flush();
  }  flush() {
    if (this.pend) this.s.stamp(this.b, this.pend.x + 0.5, this.pend.y + 0.5, this.pend.p, this.sym, this.pen);
    this.pend = null;
  }
  step(p) {
    const size = brushSize(this.b, p);
    // Тонкое плоское перо требует частых штампов, иначе линия рвётся.
    return size <= 2 || this.b.ratio < 0.5 ? 0.5 : Math.max(1, size * this.b.spacing);
  }
  curve(a, c, b) {
    const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y);
    const n = clamp(Math.ceil(len / 3), 1, 32);
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t, A = u * u, B = 2 * u * t, C = t * t;
      const q = { x: A * a.x + B * c.x + C * b.x, y: A * a.y + B * c.y + C * b.y, p: a.p + (b.p - a.p) * t };
      this.seg(prev, q);
      prev = q;
    }
  }
  seg(a, b) {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (!d) return;
    let t = this.carry;
    while (t <= d) {
      const k = t / d, p = a.p + (b.p - a.p) * k;
      this.put(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, p);
      t += this.step(p);
    }
    this.carry = t - d;
  }
  put(x, y, p) {
    if (!this.perfect) return this.s.stamp(this.b, x, y, p, this.sym, this.pen);
    // Pixel-perfect: пиксель рисуется с задержкой в один, чтобы выкинуть «ступеньку» угла.
    const c = { x: Math.floor(x), y: Math.floor(y), p }, m = this.pend, l = this.last;
    if (!m) { this.pend = c; return; }
    if (m.x === c.x && m.y === c.y) return;
    const corner = l && Math.abs(l.x - c.x) === 1 && Math.abs(l.y - c.y) === 1 &&
      (m.x === l.x || m.y === l.y) && (m.x === c.x || m.y === c.y);
    if (!corner) { this.flush(); this.last = m; }
    this.pend = c;
  }
  polyline(points) {
    for (let i = 1; i < points.length; i++) {
      this.carry = 0;
      this.seg(points[i - 1], points[i]);
    }
    const e = points[points.length - 1];
    this.put(e.x, e.y, e.p);
    this.flush();
  }
}

/* Накладывает маску на копию слоя до мазка. mode: 'paint' | 'erase'
   o.sel    маска выделения, вне её ничего не меняется
   o.lut    256 цветов по нажиму (насыщенность от нажима)
   o.clone  { data, dx, dy }: цвет берётся из другого места картинки */
function applyMask(dst, base, surf, rgb, mode, lock, r, o = {}) {
  const { w, h, mask, tone } = surf, { sel, lut, clone } = o;
  let [R, G, B] = rgb;
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0, k = y * w + x, i = k * 4; x < r.x1; x++, k++, i += 4) {
      const ab = base[i + 3];
      let m = mask[k];
      if (m && sel && !sel[k]) m = 0;
      if (m && clone) {
        const cx = x + clone.dx, cy = y + clone.dy;
        if (cx < 0 || cy < 0 || cx >= w || cy >= h) m = 0;
        else {
          const c = (cy * w + cx) * 4, d = clone.data;
          m = (m * d[c + 3]) / 255;
          R = d[c]; G = d[c + 1]; B = d[c + 2];
        }
      } else if (m && lut) {
        const c = tone[k] * 3;
        R = lut[c]; G = lut[c + 1]; B = lut[c + 2];
      }
      if (!m || (lock && !ab)) {
        dst[i] = base[i]; dst[i + 1] = base[i + 1]; dst[i + 2] = base[i + 2]; dst[i + 3] = ab;
      } else if (mode === 'erase') {
        dst[i] = base[i]; dst[i + 1] = base[i + 1]; dst[i + 2] = base[i + 2];
        dst[i + 3] = lock ? ab : (ab * (255 - m)) / 255;
      } else if (m === 255) {
        dst[i] = R; dst[i + 1] = G; dst[i + 2] = B; dst[i + 3] = lock ? ab : 255;
      } else {
        const s = m / 255, back = lock ? 1 - s : (ab / 255) * (1 - s), ao = s + back;
        dst[i] = (R * s + base[i] * back) / ao;
        dst[i + 1] = (G * s + base[i + 1] * back) / ao;
        dst[i + 2] = (B * s + base[i + 2] * back) / ao;
        dst[i + 3] = lock ? ab : ao * 255;
      }
    }
  }
}

/* Градиент: g = { type, ax, ay, bx, by, c1, c2, dither, opacity }, c = [r, g, b, a 0..1] */
function applyGradient(dst, base, w, r, g, lock, sel) {
  const dx = g.bx - g.ax, dy = g.by - g.ay, len2 = dx * dx + dy * dy || 1, len = Math.sqrt(len2);
  const { c1, c2 } = g, thr = TEXTURES.dither;
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0, k = y * w + x, i = k * 4; x < r.x1; x++, k++, i += 4) {
      const ab = base[i + 3];
      if ((sel && !sel[k]) || (lock && !ab)) {
        dst[i] = base[i]; dst[i + 1] = base[i + 1]; dst[i + 2] = base[i + 2]; dst[i + 3] = ab;
        continue;
      }
      const px = x + 0.5 - g.ax, py = y + 0.5 - g.ay;
      let t = g.type === 'radial' ? Math.sqrt(px * px + py * py) / len : (px * dx + py * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (g.dither) t = t > thr[((y & 63) << 6) | (x & 63)] ? 1 : 0;
      // Смешиваем с учётом прозрачности, чтобы переход в прозрачность не менял цвет.
      const a = c1[3] + (c2[3] - c1[3]) * t, u = a ? (c2[3] * t) / a : t;
      const s = a * g.opacity, back = lock ? 1 - s : (ab / 255) * (1 - s), ao = s + back;
      if (!ao) { dst[i + 3] = 0; continue; }
      for (let c = 0; c < 3; c++) dst[i + c] = ((c1[c] + (c2[c] - c1[c]) * u) * s + base[i + c] * back) / ao;
      dst[i + 3] = lock ? ab : ao * 255;
    }
  }
}

/* ---------- Выделение: байтовая маска 0/255 и её границы ---------- */

function maskBounds(m, w, h) {
  const r = emptyRect();
  for (let y = 0; y < h; y++) {
    const row = m.subarray(y * w, (y + 1) * w), a = row.indexOf(255);
    if (a >= 0) growRect(r, a, y, row.lastIndexOf(255) + 1, y + 1);
  }
  return r;
}
function polygonMask(pts, w, h) {
  const m = new Uint8Array(w * h);
  let y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
    const c = y + 0.5, xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (a.y <= c !== b.y <= c) xs.push(a.x + ((c - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const a = clamp(Math.ceil(xs[i] - 0.5), 0, w), b = clamp(Math.ceil(xs[i + 1] - 0.5), 0, w);
      if (b > a) m.fill(255, y * w + a, y * w + b);
    }
  }
  return m;
}
function maskOutline(m, w, h, r) {
  const p = new Path2D(), on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] > 0;
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
    if (on(x, y) === on(x, y - 1)) continue;
    const s = x;
    while (x < r.x1 && on(x, y) !== on(x, y - 1)) x++;
    p.moveTo(s, y); p.lineTo(x, y);
  }
  for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y < r.y1; y++) {
    if (on(x, y) === on(x - 1, y)) continue;
    const s = y;
    while (y < r.y1 && on(x, y) !== on(x - 1, y)) y++;
    p.moveTo(x, s); p.lineTo(x, y);
  }
  return p;
}
/* Границы непрозрачного содержимого, при желании только внутри выделения. */
function alphaBounds(d, w, h, sel) {
  const r = emptyRect();
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0, k = y * w; x < w; x++, k++) if (d[k * 4 + 3] && (!sel || sel[k])) { if (a < 0) a = x; b = x; }
    if (a >= 0) growRect(r, a, y, b + 1, y + 1);
  }
  return r;
}
/* Прямоугольник, в котором две картинки различаются. */
function diffRect(a, b, w, h) {
  const A = new Uint32Array(a.buffer), B = new Uint32Array(b.buffer), r = emptyRect();
  for (let y = 0; y < h; y++) {
    const s = y * w, e = s + w;
    let l = s;
    while (l < e && A[l] === B[l]) l++;
    if (l === e) continue;
    let q = e - 1;
    while (A[q] === B[q]) q--;
    growRect(r, l - s, y, q - s + 1, y + 1);
  }
  return r;
}

/* ---------- Трансформация: одна проективная матрица на масштаб, поворот и искажение ---------- */

/* Переводит единичный квадрат в четырёхугольник q (по часовой стрелке от левого верхнего угла). */
function quadMatrix(q) {
  const [a, b, c, d] = q, sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const x1 = b.x - c.x, x2 = d.x - c.x, y1 = b.y - c.y, y2 = d.y - c.y, det = x1 * y2 - x2 * y1 || 1e-9;
  const g = (sx * y2 - x2 * sy) / det, h = (x1 * sy - sx * y1) / det;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
}
const matAdj = m => [
  m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
  m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
  m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
];
const matMul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
/* Обратное отображение: из точки результата в точку исходника. */
function warpInverse(from, to) {
  const m = matMul(quadMatrix(from), matAdj(quadMatrix(to)));
  const cx = (to[0].x + to[1].x + to[2].x + to[3].x) / 4, cy = (to[0].y + to[1].y + to[2].y + to[3].y) / 4;
  return m[6] * cx + m[7] * cy + m[8] < 0 ? m.map(v => -v) : m;
}
/* Кладёт преобразованный src поверх dst в пределах r. box: какая часть src участвует.
   edge: растягивать крайние точки и заменять, а не накладывать (для масок слоёв). */
function warpInto(dst, src, w, h, m, r, box, smooth, edge) {
  const px = [0, 0, 0, 0];
  const add = (x, y, k) => {
    if (edge) { x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1); }
    else if (x < box.x0 || y < box.y0 || x >= box.x1 || y >= box.y1) return;
    const i = (y * w + x) * 4, a = src[i + 3] * k;
    px[0] += src[i] * a; px[1] += src[i + 1] * a; px[2] += src[i + 2] * a; px[3] += a;
  };
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
    const X = x + 0.5, Y = y + 0.5, q = m[6] * X + m[7] * Y + m[8];
    if (q <= 0) continue;
    const u = (m[0] * X + m[1] * Y + m[2]) / q, v = (m[3] * X + m[4] * Y + m[5]) / q;
    if (!edge && (u < box.x0 - 0.5 || v < box.y0 - 0.5 || u >= box.x1 + 0.5 || v >= box.y1 + 0.5)) continue;
    px[0] = px[1] = px[2] = px[3] = 0;
    if (smooth) {
      const fx = Math.floor(u - 0.5), fy = Math.floor(v - 0.5), tx = u - 0.5 - fx, ty = v - 0.5 - fy;
      add(fx, fy, (1 - tx) * (1 - ty)); add(fx + 1, fy, tx * (1 - ty));
      add(fx, fy + 1, (1 - tx) * ty); add(fx + 1, fy + 1, tx * ty);
    } else add(Math.floor(u + 1e-7), Math.floor(v + 1e-7), 1);
    const a = px[3], i = (y * w + x) * 4;
    if (edge) { dst[i + 3] = a; continue; }
    if (a < 0.5) continue;
    const s = a / 255, back = (dst[i + 3] / 255) * (1 - s), ao = s + back;
    for (let c = 0; c < 3; c++) dst[i + c] = ((px[c] / a) * s + dst[i + c] * back) / ao;
    dst[i + 3] = ao * 255;
  }
}
/* Заливка: заполняет маску связной областью похожего цвета. */
function floodMask(src, surf, x, y, tol, alpha) {
  const { w, h, mask } = surf, s = (y * w + x) * 4;
  const r = src[s], g = src[s + 1], b = src[s + 2], a = src[s + 3];
  const same = k => {
    if (mask[k]) return false;
    const i = k * 4, pa = src[i + 3];
    if (!a && !pa) return true;
    return Math.abs(src[i] - r) <= tol && Math.abs(src[i + 1] - g) <= tol &&
      Math.abs(src[i + 2] - b) <= tol && Math.abs(pa - a) <= tol;
  };
  const stack = [y * w + x];
  while (stack.length) {
    const k = stack.pop();
    if (!same(k)) continue;
    const row = Math.floor(k / w) * w;
    let l = k, e = k;
    while (l > row && same(l - 1)) l--;
    while (e < row + w - 1 && same(e + 1)) e++;
    mask.fill(alpha, l, e + 1);
    const cy = row / w;
    surf.grow(l - row, cy, e - row + 1, cy + 1);
    for (const up of [k >= w ? -w : 0, row + w < w * h ? w : 0]) {
      if (!up) continue;
      let open = false;
      for (let q = l + up; q <= e + up; q++) {
        const ok = same(q);
        if (ok && !open) stack.push(q);
        open = ok;
      }
    }
  }
}

/* ---------- Слои ---------- */

let layerSeq = 0;
let workSpace = 'srgb'; // цветовое пространство открытого рисунка
const makeImage = (w, h) => (workSpace === 'srgb' ? new ImageData(w, h) : new ImageData(w, h, { colorSpace: workSpace }));
function makeCanvas(w, h, space = workSpace) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  return { cv, ctx: cv.getContext('2d', space === 'srgb' ? undefined : { colorSpace: space }) };
}
const NODE_BASE = {
  visible: true, opacity: 1, blend: 'source-over', lock: false, locked: false, clip: false,
  label: '', parent: 0, mask: null, maskOn: true, text: null,
};
function makeLayer(w, h, name) {
  return { ...NODE_BASE, id: ++layerSeq, kind: 'layer', name, img: makeImage(w, h), ...makeCanvas(w, h), ver: 0 };
}
/* Группа лежит в общем списке сразу над своими слоями, слои ссылаются на неё через parent. */
const makeGroup = name => ({ ...NODE_BASE, id: ++layerSeq, kind: 'group', name, collapsed: false, ver: 0 });
/* Маска устроена как слой: видимость хранится в прозрачности, поэтому кисти работают с ней тем же кодом. */
function makeMask(w, h, sel) {
  const m = { isMask: true, img: makeImage(w, h), ...makeCanvas(w, h), ver: 0 }, d = m.img.data;
  for (let k = 0; k < w * h; k++) d[k * 4 + 3] = sel ? sel[k] : 255;
  flushLayer(m);
  return m;
}function flushLayer(l, r) {
  if (r) l.ctx.putImageData(l.img, 0, 0, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
  else l.ctx.putImageData(l.img, 0, 0);
  l.ver++;
}
const LAYER_PROPS = ['name', ...Object.keys(NODE_BASE)];
const copyProps = (to, from) => { for (const k of LAYER_PROPS) to[k] = from[k]; return to; };

function grabRect(data, w, r) {
  const rw = (r.x1 - r.x0) * 4, out = new Uint8ClampedArray(rw * (r.y1 - r.y0));
  for (let y = r.y0, o = 0; y < r.y1; y++, o += rw) {
    const s = (y * w + r.x0) * 4;
    out.set(data.subarray(s, s + rw), o);
  }
  return out;
}
function putRect(data, w, r, patch) {
  const rw = (r.x1 - r.x0) * 4;
  for (let y = r.y0, o = 0; y < r.y1; y++, o += rw) data.set(patch.subarray(o, o + rw), (y * w + r.x0) * 4);
}

/* ---------- История: ограничена и числом шагов, и памятью ---------- */

class History {
  constructor(maxSteps = 200, maxBytes = 250e6) {
    this.maxSteps = maxSteps; this.maxBytes = maxBytes;
    this.reset();
  }
  reset() { this.done = []; this.undone = []; this.bytes = 0; }
  push(e) {
    for (const u of this.undone) this.bytes -= u.bytes;
    this.undone = [];
    this.done.push(e);
    this.bytes += e.bytes;
    while (this.done.length > 1 && (this.done.length > this.maxSteps || this.bytes > this.maxBytes))
      this.bytes -= this.done.shift().bytes;
  }
  undo() { const e = this.done.pop(); if (e) { e.undo(); this.undone.push(e); } return !!e; }
  redo() { const e = this.undone.pop(); if (e) { e.redo(); this.done.push(e); } return !!e; }
}
