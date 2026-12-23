'use strict';
/* Интерфейс: ввод пера, холст, панели, сохранение. Движок лежит в engine.js. */

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const MAX_SIDE = 2048;
const pct = v => Math.round(v * 100) + '%';

/* ---------- Иконки ---------- */

const ICONS = {
  brush: '<path d="M16.5 3.5 8.5 11.5M11 14l6-8.5a1.4 1.4 0 0 0-2-2L6.5 9.500M6.500 9.500 11 14c0 2.500-2 3.500-7.500 3 1.500-1.500.5-6.500 3-7.500z"/>',
  eraser: '<path d="m3.500 12.500 8-8a1.400 1.400 0 0 1 2 0l3.500 3.500a1.400 1.400 0 0 1 0 2L10.500 16.500h-3zM7.500 8.500l5.500 5.500M10.500 16.500H17"/>',
  fill: '<path d="M8 3.500 15 10.500 9 16.200a1.400 1.400 0 0 1-2 0L3.300 12.500a1.400 1.400 0 0 1 0-2zM3 11h11.500M17 13c1 1.600 1.300 2.200 1.300 2.800a1.300 1.300 0 0 1-2.600 0c0-.6.3-1.200 1.300-2.800z"/>',
  pick: '<path d="m11 6 3 3M12.500 7.500l-7.800 7.800L3 17l1.700-4.700L12.500 4.500M9.500 4.500l6 6M12.500 4.500l1.200-1.200a1.900 1.900 0 0 1 2.800 2.800L15 7.500"/>',
  line: '<path d="M4 16 16 4"/>',
  rect: '<path d="M3.500 5h13v10h-13z"/>',
  ellipse: '<ellipse cx="10" cy="10" rx="7" ry="5.500"/>',
  move: '<path d="M10 2.500v15M2.500 10h15M7.700 4.800 10 2.500l2.300 2.300M7.700 15.200l2.300 2.300 2.300-2.300M4.800 7.700 2.500 10l2.300 2.300M15.200 7.700l2.300 2.300-2.300 2.300"/>',
  hand: '<path d="M6.500 11V5.500a1.200 1.200 0 0 1 2.400 0V9 4a1.200 1.200 0 0 1 2.400 0v5-4a1.200 1.200 0 0 1 2.400 0v5-2.500a1.200 1.200 0 0 1 2.300 0V12c0 3.500-2 5.500-5 5.500-2.500 0-3.500-1-4.800-3L3.500 10.800c-.6-1.200 1-2 1.800-1z"/>',
  undo: '<path d="M7 4 3.500 7.500 7 11M3.500 7.500h8a4.500 4.500 0 0 1 0 9H7"/>',
  redo: '<path d="m13 4 3.500 3.500L13 11M16.500 7.500h-8a4.500 4.500 0 0 0 0 9H13"/>',
  symx: '<path d="M10 3v2M10 7.500v2M10 12v2M10 16.500v.5M7 6v8H2.500zM13 6v8h4.500z"/>',
  symy: '<path d="M3 10h2M7.500 10h2M12 10h2M16.500 10h.5M6 7h8V2.500zM6 13h8v4.500z"/>',
  grid: '<path d="M3.500 3.500h13v13h-13zM3.500 7.800h13M3.500 12.200h13M7.800 3.500v13M12.200 3.500v13"/>',
  flip: '<path d="M6 4 3 7l3 3M3 7h14M14 10l3 3-3 3M17 13H3"/>',
  minus: '<path d="M4 10h12"/>', plus: '<path d="M10 4v12M4 10h12"/>',
  help: '<circle cx="10" cy="10" r="7"/><path d="M7.900 8a2.100 2.100 0 1 1 3.200 1.800c-.7.5-1.100.9-1.100 1.700M10 13.900v.1"/>',
  dock: '<path d="M3 4h14v12H3zM12.500 4v12M14.500 7h.5M14.500 9.500h.5"/>',
  copy: '<path d="M7 7h9.500v9.500H7zM13 7V3.500H3.500V13H7"/>',
  reset: '<path d="M4 4v4h4M4.300 8A6.500 6.500 0 1 1 3.500 11.500"/>',
  trash: '<path d="M3.500 5.500h13M8 5.500v-2h4v2M5 5.500l.8 11h8.400l.8-11M8.500 8.500v5M11.500 8.500v5"/>',
  up: '<path d="M10 16V4M5 9l5-5 5 5"/>', down: '<path d="M10 4v12M5 11l5 5 5-5"/>',
  merge: '<path d="M4 3.500h12M10 5.500v7M6.500 9.500l3.500 3.500 3.500-3.500M4 16.500h12"/>',
  eye: '<path d="M2 10c2-3.700 4.700-5.500 8-5.500s6 1.800 8 5.500c-2 3.700-4.700 5.500-8 5.500S4 13.700 2 10z"/><circle cx="10" cy="10" r="2.300"/>',
  eyeoff: '<path d="M3 3l14 14M6 5.800C4.400 6.700 3.100 8.100 2 10c2 3.700 4.700 5.500 8 5.500 1.500 0 2.800-.4 4-1.100M9 4.600c3.800-.4 6.800 1.400 9 5.400-.5 1-1.100 1.800-1.800 2.500"/>',
  lock: '<path d="M4.500 9h11v7.500h-11zM7 9V6.500a3 3 0 0 1 6 0V9"/>',
  rsel: '<path stroke-dasharray="2.600 2.200" d="M3.500 4.500h13v11h-13z"/>',
  lasso: '<path stroke-dasharray="2.600 2" d="M6 13.500C3.500 12.500 2.500 11 2.500 9c0-3 3.300-5.500 7.500-5.500s7.500 2.500 7.500 5.500-3.300 5.500-7.500 5.500"/><path d="M9.500 14.500a1.800 1.800 0 1 0-3 1.200c-.3 1-1 1.600-2 1.800"/>',
  transform: '<path d="M5 5h10v10H5zM3.500 3.500h3v3h-3zM13.500 3.500h3v3h-3zM3.500 13.500h3v3h-3zM13.500 13.500h3v3h-3z"/>',
  gradient: '<path d="M3 4h14v12H3zM6 4v12M8.500 4v12M12 4v12"/>',
  text: '<path d="M4 6V4h12v2M10 4v12.500M7.500 16.500h5"/>',
  clone: '<circle cx="10" cy="5.500" r="2.500"/><path d="M8.800 7.800 8.300 11H5.500a2 2 0 0 0-2 2v1h13v-1a2 2 0 0 0-2-2h-2.800l-.5-3.200M4 17h12"/>',
  more: '<path d="M4.500 10h.1M10 10h.1M15.500 10h.1" stroke-width="2.600"/>',
  panels: '<path d="M3 3.500h8v7H3zM13.500 3.500H17v13h-3.500zM3 13h8v3.500H3z"/>',
  folder: '<path d="M2.500 5h5l2 2h8v9h-15z"/>', chevd: '<path d="m5.500 8 4.500 4.500L14.500 8"/>', chevr: '<path d="m8 5.500 4.500 4.500L8 14.500"/>',
  mask: '<path d="M3 4h14v12H3z"/><circle cx="10" cy="10" r="3.200"/>',
  clip: '<path d="M12.500 3.500H7V13M4 10l3 3 3-3"/>',
  pin: '<path d="M7 3.500h6l-.8 5 2.300 2.500h-9l2.300-2.500zM10 11v6"/>',
  close: '<path d="m5 5 10 10M15 5 5 15"/>', play: '<path d="M6 4l10 6-10 6z"/>', pause: '<path d="M7 4v12M13 4v12"/>',
  test: '<path d="M3 13c2-6 4-6 5-2s3 4 4 0 3-5 5-3M3 17h14"/>',
  unlock: '<path d="M4.500 9h11v7.500h-11zM7 9V6.500a3 3 0 0 1 5.800-1"/>',
};
function setIcon(btn, name) {
  btn.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[name]}</svg>`;
}
function iconButton(name, title, onclick) {
  const b = el('button', { className: 'ic', title, onclick });
  b.setAttribute('aria-label', title);
  setIcon(b, name);
  return b;
}
for (const b of document.querySelectorAll('[data-icon]')) {
  setIcon(b, b.dataset.icon);
  b.setAttribute('aria-label', b.title);
}
const press = (b, on) => b.setAttribute('aria-pressed', !!on);

/* ---------- Состояние и настройки ---------- */

const saved = (() => {
  // Ключи хранилища остались от прежнего названия (nazhim): с новыми пропали бы сохранённые рисунки и настройки.
  try { return JSON.parse(localStorage.getItem('nazhim')) || {}; } catch { return {}; }
})();
const prefs = {
  gamma: 0, floor: 0, sim: false, left: false, grid: true, tool: 'brush', brush: 'round', pal: 'main',
  tol: 16, fillAll: true, h: 212, s: 0.72, v: 0.55, color2: '#ffffff', recent: [], mine: [], more: false,
  mode: 'simple', pins: [], palettes: {}, profiles: [], profile: '', wheel: 'zoom', selMode: 'new',
  rulers: false, center: false, guides: true, aux: false, auxStep: 16, proof: '',
  gradType: 'linear', gradTo: 'second', gradOpacity: 1, gradDither: false, cloneAll: false,
  xfRatio: true, xfSmooth: false, float: {}, recSave: true,
  text: { font: 'system-ui', size: 24, bold: false, italic: false, align: 'left', pixel: true },
  ...saved.prefs,
};
const brushes = saved.brushes?.length ? saved.brushes.map(cleanBrush) : DEFAULT_BRUSHES.map(b => ({ ...b }));
const eraser = cleanBrush(saved.eraser || DEFAULT_ERASER);
const adv = () => prefs.mode === 'adv';
let prefTimer;
function savePrefs() {
  clearTimeout(prefTimer);
  prefTimer = setTimeout(writePrefs, 300);
}
function writePrefs() {
  try { localStorage.setItem('nazhim', JSON.stringify({ prefs, brushes, eraser })); } catch { /* хранилище недоступно */ }
}

// Четвёртый элемент: инструмент продвинутого режима
const TOOLS = [
  ['brush', 'Кисть', 'B'], ['eraser', 'Ластик', 'E'], ['fill', 'Заливка', 'G'], ['pick', 'Пипетка', 'I'],
  ['line', 'Линия', 'L'], ['rect', 'Прямоугольник', 'U'], ['ellipse', 'Эллипс', 'O'],
  ['rsel', 'Прямоугольное выделение', 'R', true], ['lasso', 'Лассо', 'A', true],
  ['move', 'Сдвиг слоя', 'V'], ['transform', 'Трансформация', 'T', true],
  ['gradient', 'Градиент', 'D', true], ['text', 'Текст', 'Y', true], ['clone', 'Клонирование', 'C', true],
  ['hand', 'Рука', 'H'],
];const SHAPES = ['line', 'rect', 'ellipse'];
const SELECTS = ['rsel', 'lasso'];
const PAINTS = ['brush', 'eraser', 'clone', ...SHAPES];
if (!TOOLS.some(t => t[0] === prefs.tool) || prefs.tool === 'transform') prefs.tool = 'brush';

const activeBrush = () => brushes.find(b => b.id === prefs.brush) || brushes[0];
const curBrush = () => (prefs.tool === 'eraser' ? eraser : activeBrush());
const rgb = () => hsvToRgb(prefs.h, prefs.s, prefs.v);
const sym = { x: false, y: false };

/* doc — открытый проект. Проектов может быть несколько (project.js), активный один. */
let doc = { w: 0, h: 0, layers: [], active: 0, multi: [], guides: [], refs: [], sel: null, hist: new History() };
const layer = () => doc.layers[doc.active];
let surf, base, comp, cctx;
let compDirty = null;
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}

/* ---------- Холст и вид ---------- */

/* Широкий охват нужен только там, где его показывает экран. */
const canP3 = (() => {
  try { return document.createElement('canvas').getContext('2d', { colorSpace: 'display-p3' }).getContextAttributes().colorSpace === 'display-p3'; }
  catch { return false; }
})();
const screenP3 = matchMedia('(color-gamut: p3)').matches;
const view = $('view'), vctx = view.getContext('2d', canP3 && screenP3 ? { colorSpace: 'display-p3' } : undefined);
const newCam = () => ({ z: 0, x: 0, y: 0, flip: false, auto: true }); // z: экранных пикселей на пиксель рисунка
let cam = newCam();
let dpr = 1, vrect = view.getBoundingClientRect();
let hover = null, frameQueued = false;

const fullRect = () => ({ x0: 0, y0: 0, x1: doc.w, y1: doc.h });
function redraw(rect) {
  if (rect) compDirty = compDirty ? unionRect(compDirty, rect) : { ...rect };
  if (!frameQueued) { frameQueued = true; requestAnimationFrame(frame); }
}
const redrawAll = () => redraw(fullRect());

function setupBuffers() {
  surf = new Surface(doc.w, doc.h);
  base = new Uint8ClampedArray(doc.w * doc.h * 4);
  ({ cv: comp, ctx: cctx } = makeCanvas(doc.w, doc.h));
  redrawAll();
}

function composite(r) {
  const w = r.x1 - r.x0, h = r.y1 - r.y0;
  if (w <= 0 || h <= 0) return;
  cctx.globalAlpha = 1;
  cctx.globalCompositeOperation = 'source-over';
  cctx.clearRect(r.x0, r.y0, w, h);
  composeList(cctx, kidsOf(0), r); // layers.js
}
const checker = (() => {
  const c = el('canvas', { width: 16, height: 16 }), x = c.getContext('2d');
  x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 16, 16);
  x.fillStyle = '#d6d6d6'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
  return vctx.createPattern(c, 'repeat');
})();

function origin() {
  return {
    x: Math.round(view.width / 2 + cam.x - (doc.w * cam.z) / 2),
    y: Math.round(view.height / 2 + cam.y - (doc.h * cam.z) / 2),
  };
}
function toDoc(cx, cy) {
  const o = origin();
  let x = ((cx - vrect.left) * dpr - o.x) / cam.z;
  if (cam.flip) x = doc.w - x;
  return { x, y: ((cy - vrect.top) * dpr - o.y) / cam.z };
}

function frame() {
  frameQueued = false;
  if (!doc.w) return; // рисунок ещё загружается
  action?.paint?.();
  paintXf();
  const fresh = !!compDirty;
  if (compDirty) { composite(compDirty); compDirty = null; }
  const o = origin(), W = doc.w * cam.z, H = doc.h * cam.z, c = vctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, view.width, view.height);
  c.fillStyle = checker;
  c.fillRect(o.x, o.y, W, H);
  if (cam.flip) c.setTransform(-1, 0, 0, 1, 2 * o.x + W, 0);
  c.imageSmoothingEnabled = cam.z < 1;
  c.drawImage(comp, o.x, o.y, W, H);
  drawCompare(c, o, W, H);
  if (prefs.grid && cam.z >= 8 * dpr) drawGrid(c, o, W, H);
  if (adv()) drawGuides(c, o, W, H);
  if (sym.x || sym.y) {
    c.strokeStyle = '#f0c24b'; c.lineWidth = dpr; c.setLineDash([6 * dpr, 4 * dpr]);
    c.beginPath();
    if (sym.x) { c.moveTo(o.x + W / 2, o.y); c.lineTo(o.x + W / 2, o.y + H); }
    if (sym.y) { c.moveTo(o.x, o.y + H / 2); c.lineTo(o.x + W, o.y + H / 2); }
    c.stroke(); c.setLineDash([]);
  }
  if (doc.sel) drawSelection(c, o);
  action?.overlay?.(c, o);
  drawXf(c, o);
  if (hover && !xf && PAINTS.includes(prefs.tool)) drawTip(c, o);
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (adv() && prefs.rulers) drawRulers(c, o);
  afterFrame(fresh);
}
function drawGrid(c, o, W, H) {
  const x0 = Math.max(0, Math.floor(-o.x / cam.z)), x1 = Math.min(doc.w, Math.ceil((view.width - o.x) / cam.z));
  const y0 = Math.max(0, Math.floor(-o.y / cam.z)), y1 = Math.min(doc.h, Math.ceil((view.height - o.y) / cam.z));
  c.fillStyle = 'rgb(128 128 128 / .35)';
  // При отражённом виде видны другие столбцы, проще нарисовать все.
  const [a, b] = cam.flip ? [0, doc.w] : [x0, x1];
  for (let x = a; x <= b; x++) c.fillRect(Math.round(o.x + x * cam.z), Math.max(0, o.y), 1, Math.min(view.height, H));
  for (let y = y0; y <= y1; y++) c.fillRect(o.x, Math.round(o.y + y * cam.z), W, 1);
}
let tipPath = { key: '' };
function drawTip(c, o) {
  const b = curBrush(), ang = dynAngle(b, hover.pen), tip = getTip(b, b.size, ang), key = [b.shape, b.size, b.ratio, ang, b.hardness, cam.z].join();
  if (tipPath.key !== key) {
    const p = new Path2D(), { n, a } = tip, z = cam.z;
    const on = (i, j) => i >= 0 && j >= 0 && i < n && j < n && a[j * n + i] > 20;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const v = on(i, j);
      if (v !== on(i, j - 1)) { p.moveTo(i * z, j * z); p.lineTo((i + 1) * z, j * z); }
      if (v !== on(i - 1, j)) { p.moveTo(i * z, j * z); p.lineTo(i * z, (j + 1) * z); }
    }
    tipPath = { key, p };
  }
  const x = o.x + Math.round(hover.x - tip.n / 2) * cam.z, y = o.y + Math.round(hover.y - tip.n / 2) * cam.z;
  c.save();
  c.translate(x, y);
  c.lineWidth = 3 * dpr; c.strokeStyle = 'rgb(0 0 0 / .45)'; c.stroke(tipPath.p);
  c.lineWidth = dpr; c.strokeStyle = '#fff'; c.stroke(tipPath.p);
  c.restore();
}

const ZOOMS = [0.05, 0.1, 0.15, 0.25, 0.35, 0.5, 0.75, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64, 96, 128];
function setZoom(z, cx = vrect.left + vrect.width / 2, cy = vrect.top + vrect.height / 2) {
  z = clamp(z, ZOOMS[0], 128);
  const mx = (cx - vrect.left) * dpr - view.width / 2, my = (cy - vrect.top) * dpr - view.height / 2;
  cam.x = mx - ((mx - cam.x) * z) / cam.z;
  cam.y = my - ((my - cam.y) * z) / cam.z;
  cam.z = z;
  cam.auto = false;
  viewChanged();
}
function zoomStep(dir, cx, cy) {
  const z = dir > 0 ? ZOOMS.find(v => v > cam.z * 1.001) : ZOOMS.findLast(v => v < cam.z * 0.999);
  if (z) setZoom(z, cx, cy);
}
function fit() {
  const pad = (adv() && prefs.rulers ? 72 : 40) * dpr;
  const z = Math.min((view.width - pad) / doc.w, (view.height - pad) / doc.h);
  cam.z = clamp(z >= 1 ? Math.floor(z) : z, 0.02, 64);
  cam.x = cam.y = 0;
  cam.auto = true;
  viewChanged();
}
/* Холст нельзя потерять за краем: хотя бы 60 точек всегда на виду. */
function clampCam() {
  const m = 60 * dpr, lx = (view.width + doc.w * cam.z) / 2 - m, ly = (view.height + doc.h * cam.z) / 2 - m;
  cam.x = clamp(cam.x, -Math.max(0, lx), Math.max(0, lx));
  cam.y = clamp(cam.y, -Math.max(0, ly), Math.max(0, ly));
}
function viewChanged() {
  clampCam();
  $('zoomFit').textContent = Math.round((cam.z / dpr) * 100) + '%';
  redraw();
}
function resizeView() {
  vrect = view.getBoundingClientRect();
  if (!vrect.width || !vrect.height) return;
  dpr = window.devicePixelRatio || 1;
  view.width = Math.round(vrect.width * dpr);
  view.height = Math.round(vrect.height * dpr);
  if (!doc.w) return;
  if (cam.auto || !cam.z) fit(); else viewChanged();
}
new ResizeObserver(resizeView).observe($('stage'));
addEventListener('resize', resizeView);

/* ---------- Перо ---------- */

const pen = { seen: false, twisted: false, min: 1, max: 0, n: 0, simP: 1, last: null };
const respond = p => {
  const f = prefs.floor;
  p = clamp((p - f) / (1 - f), 0, 1);
  return Math.pow(p, Math.pow(2, prefs.gamma));
};
function pressureOf(e, start) {
  if (e.pointerType === 'pen') {
    pen.min = Math.min(pen.min, e.pressure); pen.max = Math.max(pen.max, e.pressure); pen.n++;
    return respond(e.pressure);
  }
  if (!prefs.sim) return 1;
  // Имитация: медленно и толсто, быстро и тонко.
  const l = pen.last;
  if (start || !l) pen.simP = 0.35;
  else {
    const dt = Math.max(1, e.timeStamp - l.t), v = Math.hypot(e.clientX - l.x, e.clientY - l.y) / dt;
    pen.simP += (clamp(1 - v / 2.2, 0.12, 1) - pen.simP) * 0.15;
  }
  pen.last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  return respond(pen.simP);
}
/* Наклон и вращение в виде, удобном кисти. null: устройство этого не сообщает, кисть берёт свой угол. */
function penData(e) {
  if (e.pointerType !== 'pen') return null;
  const tx = e.tiltX || 0, ty = e.tiltY || 0, side = cam.flip ? 1 : -1;
  if (e.twist) pen.twisted = true;
  const X = Math.tan((tx * Math.PI) / 180), Y = Math.tan((ty * Math.PI) / 180);
  return {
    lean: clamp(Math.hypot(tx, ty) / 60, 0, 1),
    tilt: tx || ty ? (side * Math.atan2(Y, X) * 180) / Math.PI : null,
    twist: pen.twisted ? side * (e.twist || 0) : null,
  };
}
let penShown = '';
function showPen(e) {
  const isPen = e.pointerType === 'pen';
  if (isPen && !pen.seen) pen.seen = true;
  const flat = pen.n > 40 && pen.max - pen.min < 0.002;
  const p = isPen ? e.pressure || 0 : prefs.sim && action ? pen.simP : 0;
  const t = !pen.seen ? (prefs.sim ? 'Нажим имитируется' : 'Перо не найдено')
    : flat ? 'Перо без нажима' : isPen ? `Нажим ${pct(p)}` : 'Перо готово';
  if (t !== penShown) {
    penShown = $('penText').textContent = t;
    $('penBtn').classList.toggle('on', pen.seen && !flat);
    $('penHelp').textContent = !pen.seen
      ? 'Проведите пером по холсту, и здесь появится его нажим. Мышь рисует с полным нажимом.'
      : flat ? 'Перо видно, но сила нажима не меняется. Обычно помогает включить Windows Ink в драйвере планшета.'
      : 'Перо работает, нажим читается. Касания пальцами теперь только двигают холст.';
  }
  $('penMeter').style.transform = `scaleX(${p})`;
}

/* ---------- Ползунки ---------- */

function slider(parent, o) {
  const max = o.steps || 100;
  const input = el('input', { type: 'range', min: 0, max, step: 1 });
  const out = el('output');
  const box = el('label', { className: 'sl', title: o.title || '' }, input, el('span', { textContent: o.label }), out);
  const to = o.to || (t => o.min + (o.max - o.min) * t), from = o.from || (v => (v - o.min) / (o.max - o.min));
  const refresh = () => {
    const v = o.get(), t = clamp(from(v), 0, 1), text = o.fmt(v);
    input.value = Math.round(t * max);
    box.style.setProperty('--f', t);
    out.textContent = text;
    input.setAttribute('aria-valuetext', text);
    const off = !!o.off?.();
    box.classList.toggle('off', off);
    input.disabled = off;
  };
  input.addEventListener('pointerdown', () => o.start?.());
  input.addEventListener('input', () => { o.set(to(input.value / max)); refresh(); });
  input.addEventListener('change', () => o.done?.());
  parent.append(box);
  refresh();
  return refresh;
}
const refreshers = [];
const brushSlider = (parent, label, key, o = {}) => refreshers.push(slider(parent, {
  label, min: 0, max: 1, fmt: pct, ...o,
  get: () => curBrush()[key],
  set: v => { curBrush()[key] = v; brushChanged(false); },
}));
const sizeOpts = {
  steps: 254, fmt: v => v + ' px',
  to: t => Math.max(1, Math.round(1 + 127 * t * t)), from: v => Math.sqrt((v - 1) / 127),
};
brushSlider($('mainSliders'), 'Размер', 'size', { ...sizeOpts, title: 'Клавиши [ и ]' });
brushSlider($('mainSliders'), 'Сила', 'opacity', { min: 0.01 });
brushSlider($('mainSliders'), 'Плотность', 'density', { min: 0.01, off: () => curBrush().texture === 'none', title: 'Работает у кистей с текстурой' });
brushSlider($('mainSliders'), 'Стабилизатор', 'smooth');
brushSlider($('moreSliders'), 'Толщина при слабом нажиме', 'minSize', { off: () => !curBrush().pSize });
brushSlider($('moreSliders'), 'Чёткость края', 'hardness');
brushSlider($('moreSliders'), 'Сплющенность', 'ratio', { min: 1, max: 0.1, fmt: v => pct(1 - v) });
brushSlider($('moreSliders'), 'Угол', 'angle', { steps: 36, to: t => Math.round(t * 36) * 5, from: v => v / 180, fmt: v => v + '°' });
brushSlider($('moreSliders'), 'Шаг отпечатков', 'spacing', { min: 0.02, max: 2 });
brushSlider($('moreSliders'), 'Разброс', 'scatter', { max: 2 });
brushSlider($('dynSliders'), 'Случайный размер', 'rSize');
brushSlider($('dynSliders'), 'Случайный угол', 'rAngle', { fmt: v => '±' + Math.round(v * 90) + '°' });
brushSlider($('dynSliders'), 'Случайная сила', 'rOpacity');
brushSlider($('dynSliders'), 'Толще при наклоне', 'tSize', { fmt: v => '+' + Math.round(v * 200) + '%' });
const refreshFill = slider($('fillSliders'), {
  label: 'Допуск цвета', min: 0, max: 128, steps: 128, fmt: v => String(Math.round(v)),
  get: () => prefs.tol, set: v => { prefs.tol = Math.round(v); savePrefs(); },
});
const refreshLayerOpacity = slider($('layerOpacity'), {
  label: 'Видимость', min: 0, max: 1, fmt: pct,
  get: () => layer()?.opacity ?? 1,
  off: () => !!layer()?.locked,
  start: () => { opacitySnap ??= snapshot(); },
  set: v => { opacitySnap ??= snapshot(); layer().opacity = v; redrawAll(); },
  done: () => { if (opacitySnap) commitStructure(opacitySnap); opacitySnap = null; },
});
var opacitySnap = null;

/* ---------- Кисти ---------- */

function renderPreview(cv, brush, maxSize) {
  const { width: w, height: h } = cv, x = cv.getContext('2d'), s = new Surface(w, h);
  const b = { ...brush, size: Math.min(brush.size, maxSize), smooth: 0 };
  if (brush.size !== b.size && b.texture === 'random') b.density = Math.min(1, b.density * 2);
  const st = new Stroke(s, b), pad = Math.min(10, maxSize / 2 + 2);
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, px = pad + (w - pad * 2) * t, py = h / 2 - Math.sin(t * Math.PI * 2) * h * 0.2;
    const p = 0.04 + 0.96 * Math.sin(t * Math.PI) ** 1.3;
    if (i) st.move(px, py, p); else st.begin(px, py, p);
  }
  st.end();
  const img = x.createImageData(w, h);
  for (let k = 0; k < s.mask.length; k++) {
    img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = 237;
    img.data[k * 4 + 3] = s.mask[k];
  }
  x.putImageData(img, 0, 0);
}
function brushButton(b, i, after) {
  const cv = el('canvas', { width: 60, height: 28 });
  renderPreview(cv, b, 14);
  const key = i < 10 ? String((i + 1) % 10) : '';
  const btn = el('button', { className: 'brush', title: b.name + (key ? ` (${key})` : ''), onclick: () => { selectBrush(b.id); after?.(); } }, cv);
  if (key) btn.append(el('b', { textContent: key }));
  btn.setAttribute('aria-label', b.name);
  btn.dataset.id = b.id;
  press(btn, b.id === prefs.brush && prefs.tool !== 'eraser');
  return btn;
}
const renderBrushes = () => $('brushes').replaceChildren(...brushes.map((b, i) => brushButton(b, i)));
function selectBrush(id) {
  settle();
  prefs.brush = id;
  if (!SHAPES.includes(prefs.tool) && prefs.tool !== 'clone') prefs.tool = 'brush';
  toolChanged();
}
let previewTimer;
function brushChanged(full = true) {
  const b = curBrush();
  renderPreview($('bigPreview'), b, 26);
  for (const r of refreshers) r();
  for (const p of document.querySelectorAll('[data-press]')) {
    press(p, b[p.dataset.press]);
    p.disabled = p.dataset.press === 'pDensity' && b.texture === 'none';
  }
  if (full) {
    $('bName').value = b.name; $('bShape').value = b.shape; $('bTexture').value = b.texture;
    $('bPerfect').checked = b.pixelPerfect; $('bStab').value = b.stab; $('bAngleSrc').value = b.angleSrc;
    $('bName').disabled = b === eraser;
  }
  $('bPerfect').disabled = b.size !== 1;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    const btn = $('brushes').querySelector(`[data-id="${CSS.escape(b.id)}"]`);
    if (btn) renderPreview(btn.firstChild, b, 14);
  }, 120);
  savePrefs();
  redraw();
}
function bumpSize(dir) {
  const b = curBrush();
  b.size = clamp(b.size + dir * Math.max(1, Math.round(b.size * 0.12)), 1, 128);
  brushChanged(false);
}
for (const p of document.querySelectorAll('[data-press]'))
  p.onclick = () => { const b = curBrush(); b[p.dataset.press] = !b[p.dataset.press]; brushChanged(); };
$('bName').oninput = e => { activeBrush().name = e.target.value || 'Кисть'; $('toolName').textContent = activeBrush().name; savePrefs(); };
$('bName').onchange = renderBrushes;
$('bShape').onchange = e => { curBrush().shape = e.target.value; brushChanged(); };
$('bTexture').onchange = e => {
  const b = curBrush();
  b.texture = e.target.value;
  if (b.texture === 'random' && b.density > 0.3) b.density = 0.1;
  brushChanged();
};
$('bPerfect').onchange = e => { curBrush().pixelPerfect = e.target.checked; brushChanged(); };
$('bStab').onchange = e => { curBrush().stab = e.target.value; brushChanged(); };
$('bAngleSrc').onchange = e => { curBrush().angleSrc = e.target.value; brushChanged(); };
$('more').open = prefs.more;
$('more').ontoggle = () => { prefs.more = $('more').open; savePrefs(); };
const newBrushId = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
$('brushCopy').onclick = () => {
  const b = { ...curBrush(), id: newBrushId(), name: `${curBrush().name} копия`.slice(0, 24) };
  brushes.push(b);
  prefs.tool = 'brush';
  selectBrush(b.id);
  renderBrushes();
  $('brushes').lastChild.scrollIntoView({ block: 'nearest' });
  toast('Новая кисть добавлена в конец списка');
};
$('brushReset').onclick = () => {
  const b = curBrush(), d = b === eraser ? DEFAULT_ERASER : DEFAULT_BRUSHES.find(x => x.id === b.id);
  Object.assign(b, cleanBrush(d), { id: b.id });
  toolChanged();
  renderBrushes();
};
$('brushDel').onclick = () => {
  const i = brushes.indexOf(activeBrush());
  brushes.splice(i, 1);
  selectBrush(brushes[Math.max(0, i - 1)].id);
  renderBrushes();
};

/* ---------- Инструменты ---------- */

const HINTS = {
  pick: 'Нажмите на рисунок, чтобы взять цвет. С кистями то же делает удержание Alt.',
  move: 'Тяните холст, чтобы сдвинуть выбранные слои или выделенное. Alt оставляет копию, Shift держит одну ось, стрелки двигают на пиксель.',
  hand: 'Тяните холст, чтобы двигать вид. С любым инструментом то же делает удержание пробела.',
  rsel: 'Обведите область. Shift добавляет к выделенному, Alt вычитает. Нажатие без движения снимает выделение.',
  lasso: 'Обведите область. Shift добавляет к выделенному, Alt вычитает. Нажатие без движения снимает выделение.',
  gradient: 'Проведите линию: в начале будет текущий цвет, в конце второй. Shift выравнивает угол.',
  text: 'Нажмите на холст, чтобы поставить текст, или на готовый текст, чтобы изменить его.',
  clone: 'Укажите источник кнопкой или нажатием с Alt, потом рисуйте в другом месте.',
};for (const [id, name, key, isAdv] of TOOLS) {
  const b = iconButton(id, `${name} (${key})`, () => setTool(id));
  b.dataset.tool = id;
  if (isAdv) b.classList.add('adv');
  $('tools').append(b);
}
let prevTool = 'brush';
function setTool(t) {
  if (t === prefs.tool && t !== 'transform') return;
  settle();
  if (!SELECTS.includes(prefs.tool) && prefs.tool !== 'transform') prevTool = prefs.tool;
  prefs.tool = t;
  if (t === 'transform' && !startXf()) prefs.tool = prevTool;
  toolChanged();
}
const toggleEraser = () => setTool(prefs.tool === 'eraser' ? 'brush' : 'eraser');function updateCursor() {
  view.dataset.cur = spaceDown || prefs.tool === 'hand' ? 'pan' : prefs.tool === 'move' ? 'move' : '';
}
function toolChanged() {
  const t = prefs.tool, painting = PAINTS.includes(t);
  for (const b of $('tools').children) press(b, b.dataset.tool === t);
  for (const b of $('brushes').children) press(b, b.dataset.id === prefs.brush && t !== 'eraser');
  const label = TOOLS.find(x => x[0] === t)[1];
  $('toolName').textContent = t === 'brush' ? activeBrush().name : SHAPES.includes(t) || t === 'clone' ? `${label}: ${activeBrush().name}` : label;
  for (const p of document.querySelectorAll('[data-pane]')) p.hidden = !p.dataset.pane.split(' ').includes(t);
  $('toolHint').hidden = !HINTS[t];
  $('toolHint').textContent = HINTS[t] || '';
  $('brushCopy').hidden = $('brushMenuBtn').hidden = !painting;
  const own = painting && t !== 'eraser' && activeBrush().id.startsWith('u');
  $('brushDel').hidden = !own;
  $('brushReset').hidden = !painting || own;
  updateCursor();
  brushChanged();
}
$('fillAll').checked = prefs.fillAll;
$('fillAll').onchange = e => { prefs.fillAll = e.target.checked; savePrefs(); };

/* ---------- Цвет ---------- */

const PALETTES = {
  main: ['Основная', '#000000 #22242b #454955 #717784 #a3a8b2 #d3d6db #ffffff #3b1f1c #6b352a #9a5638 #c98554 #efc08e #4d1025 #8c1d35 #c9343c #ec6547 #f89a5b #fccb7e #5a3a10 #946214 #cf9320 #f2c43a #fae77e #fdf8cf #12362f #1b5e3f #2f8c48 #69b850 #a9dc6b #dff5a8 #132a52 #1f4e8a #2f81bf #4fb7dd #8fe0ea #d4f6f3 #28184f #4a2a83 #7647b5 #a874d8 #d3a8ee #f2dbfa #4a1445 #812168 #bd3a88 #e666a0 #f79cbb #fdd3dd'],
  pico: ['PICO-8', '#000000 #1d2b53 #7e2553 #008751 #ab5236 #5f574f #c2c3c7 #fff1e8 #ff004d #ffa300 #ffec27 #00e436 #29adff #83769c #ff77a8 #ffccaa'],
  gb: ['Game Boy', '#0f380f #306230 #8bac0f #9bbc0f'],
  skin: ['Кожа', '#2b1611 #4a271c #6f3d29 #945639 #b8734c #d49367 #e8b189 #f4cba8 #fbe0c8 #8e3b36 #c4615a #e59a8c'],
  sweet: ['Sweetie 16', '#1a1c2c #5d275d #b13e53 #ef7d57 #ffcd75 #a7f070 #38b764 #257179 #29366f #3b5dc9 #41a6f6 #73eff7 #f4f4f4 #94b0c2 #566c86 #333c57'],
  cga: ['CGA', '#000000 #0000aa #00aa00 #00aaaa #aa0000 #aa00aa #aa5500 #aaaaaa #555555 #5555ff #55ff55 #55ffff #ff5555 #ff55ff #ffff55 #ffffff'],
  pastel: ['Пастель', '#f7c8c4 #f9dcc0 #fbeec2 #dcecc3 #c0e4cd #bfe3e6 #c1d3f0 #d2c6ee #eac5e4 #f6cbd8 #e9e2d8 #b9b4c4'],
  land: ['Пейзаж', '#1f2a24 #34473a #54703f #86994f #c1bb6b #e9dca0 #7a5a3c #a9805a #5b7f96 #8fb4c4 #c9dfe2 #f3ecdc'],
  dusk: ['Сумерки', '#0d0b1f #1f1a3d #3a2a5e #63377a #97467f #cf5c74 #f2835f #fbb667 #fde3a0 #24466b #3f7c94 #8fc1b5'],
  grey: ['Серая шкала', '#000000 #171717 #2e2e2e #454545 #5c5c5c #737373 #8b8b8b #a2a2a2 #b9b9b9 #d0d0d0 #e7e7e7 #ffffff'],
  recent: ['Недавние цвета', ''],
  mine: ['Моя палитра', ''],
};
/* Свои палитры: «Моя» и загруженные из файлов. Возвращает список, который можно менять, или null. */
const ownPalette = () => (prefs.pal === 'mine' ? prefs.mine : prefs.palettes[prefs.pal.slice(2)] || null);
const paletteColors = () => ownPalette() || (prefs.pal === 'recent' ? prefs.recent : PALETTES[prefs.pal][1].split(' '));
function renderPalSelect() {
  if (!PALETTES[prefs.pal] && !ownPalette()) prefs.pal = 'main';
  $('palSel').replaceChildren(
    ...Object.keys(PALETTES).map(k => el('option', { value: k, textContent: PALETTES[k][0] })),
    ...Object.keys(prefs.palettes).map(n => el('option', { value: 'u:' + n, textContent: n })));
  $('palSel').value = prefs.pal;
}
renderPalSelect();$('palSel').onchange = e => { prefs.pal = e.target.value; renderPalette(); savePrefs(); };

/* В широком охвате те же числа означают более насыщенный цвет, образцы должны это показывать. */
const cssColor = hex => (doc.space === 'display-p3' ? `color(display-p3 ${hexToRgb(hex).map(v => (v / 255).toFixed(4)).join(' ')})` : hex);
function swatch(hex, onpick) {
  const b = el('button', { title: hex, onclick: () => onpick(hex) });
  b.style.background = cssColor(hex);
  b.setAttribute('aria-label', 'Цвет ' + hex);
  return b;
}
const pickHex = hex => setRgb(hexToRgb(hex));
function renderPalette() {
  const own = ownPalette(), list = paletteColors();
  $('palette').replaceChildren(...list.map(h => swatch(h, pickHex)));
  if (!own) {
    if (!list.length) $('palette').append(el('p', { className: 'hint wide', textContent: 'Здесь появятся цвета, которыми вы рисовали.' }));
    return;
  }
  const act = (text, title, fn) => {
    const b = el('button', { className: 'act', textContent: text, title, onclick: fn });
    b.setAttribute('aria-label', title);
    $('palette').append(b);
  };
  act('+', 'Добавить текущий цвет', () => {
    const h = rgbToHex(rgb());
    if (!own.includes(h)) own.push(h);
    renderPalette(); savePrefs();
  });
  if (list.length) act('−', 'Убрать текущий цвет из палитры', () => {
    const i = own.indexOf(rgbToHex(rgb()));
    if (i < 0) return toast('Сначала выберите в палитре цвет, который надо убрать');
    own.splice(i, 1);
    renderPalette(); savePrefs();
  });
}
function renderPins() {
  $('pins').hidden = !prefs.pins.length;
  $('pins').replaceChildren(...prefs.pins.map(h => swatch(h, pickHex)));
}
$('pinBtn').onclick = () => {
  const h = rgbToHex(rgb()), i = prefs.pins.indexOf(h);
  if (i >= 0) prefs.pins.splice(i, 1); else prefs.pins.push(h);
  if (prefs.pins.length > 24) prefs.pins.shift();
  renderPins(); colorChanged();
};
/* Ряд оттенков: тени уходят в холодный и насыщенный, света в тёплый и бледный. */
let shadeBase = null, shadeList = [];
function toward(h, target, deg) {
  const d = ((target - h + 540) % 360) - 180;
  return (h + Math.sign(d) * Math.min(Math.abs(d), deg) + 360) % 360;
}
function makeShades([h, s, v]) {
  return Array.from({ length: 9 }, (_, i) => {
    const t = i - 4, k = Math.abs(t);
    if (!t) return [h, s, v];
    const grey = s < 0.04;
    return t < 0
      ? [toward(h, 250, 7 * k), grey ? s : clamp(s + 0.05 * k, 0, 1), v * (1 - 0.19 * k)]
      : [toward(h, 55, 6 * k), s * (1 - 0.2 * k), v + (1 - v) * 0.24 * k];
  });
}
function renderShades() {
  const cur = rgbToHex(rgb());
  for (const box of [$('shades'), $('qShades')]) {
    box.replaceChildren(...shadeList.map(c => {
      const hex = rgbToHex(hsvToRgb(...c));
      const b = swatch(hex, () => setHsv(...c, true));
      press(b, hex === cur);
      return b;
    }));
  }
}
function setHsv(h, s, v, keepShades) {
  prefs.h = h; prefs.s = s; prefs.v = v;
  if (!keepShades || !shadeBase) { shadeBase = [h, s, v]; shadeList = makeShades(shadeBase); }
  colorChanged();
}
function setRgb(c) {
  const [h, s, v] = rgbToHsv(...c);
  setHsv(s && v ? h : prefs.h, s, v); // у серого тона нет, оставляем прежний
}
function colorChanged() {
  const hex = rgbToHex(rgb());
  $('sv').style.setProperty('--h', prefs.h);
  $('svDot').style.left = prefs.s * 100 + '%';
  $('svDot').style.top = (1 - prefs.v) * 100 + '%';
  $('svDot').style.background = cssColor(hex);
  $('hue').value = prefs.h;
  if (document.activeElement !== $('hex')) $('hex').value = hex;
  $('col1').style.background = cssColor(hex);
  $('col2').style.background = cssColor(prefs.color2);
  press($('pinBtn'), prefs.pins.includes(hex));
  textColorChanged();
  renderShades();
  savePrefs();
}
function remember(hex) {
  if (prefs.recent[0] === hex) return;
  prefs.recent = [hex, ...prefs.recent.filter(h => h !== hex)].slice(0, 60);
  if (prefs.pal === 'recent') renderPalette();
  savePrefs();
}
function swapColors() {
  const c = rgbToHex(rgb());
  const next = prefs.color2;
  prefs.color2 = c;
  pickHex(next);
}
$('col2').onclick = swapColors;
$('hue').oninput = e => setHsv(+e.target.value, prefs.s, prefs.v);
$('hex').oninput = e => { const c = hexToRgb(e.target.value); if (c) setRgb(c); };
$('hex').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('hex').onblur = colorChanged;
const svMove = e => {
  const r = $('sv').getBoundingClientRect();
  setHsv(prefs.h, clamp((e.clientX - r.left) / r.width, 0, 1), 1 - clamp((e.clientY - r.top) / r.height, 0, 1));
};
$('sv').onpointerdown = e => { $('sv').setPointerCapture(e.pointerId); svMove(e); };
$('sv').onpointermove = e => { if (e.buttons) svMove(e); };
$('sv').onkeydown = e => {
  const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key];
  if (!d) return;
  e.preventDefault();
  setHsv(prefs.h, clamp(prefs.s + d[0], 0, 1), clamp(prefs.v + d[1], 0, 1));
};

/* ---------- Быстрая палитра под курсором ---------- */

const refreshQuickSize = slider($('qSize'), {
  label: 'Размер', ...sizeOpts, get: () => curBrush().size,
  set: v => { curBrush().size = v; brushChanged(false); },
});
function openQuick(x, y) {
  const q = $('quick');
  $('qBrushes').replaceChildren(...brushes.map((b, i) => brushButton(b, i, closeQuick)));
  const er = el('button', { className: 'brush', title: 'Ластик (S)', onclick: () => { closeQuick(); toggleEraser(); } });
  setIcon(er, 'eraser');
  er.setAttribute('aria-label', 'Кисть или ластик');
  press(er, prefs.tool === 'eraser');
  $('qBrushes').append(er);
  const recent = [...new Set([...prefs.pins, ...(prefs.recent.length ? prefs.recent : PALETTES.main[1].split(' '))])].slice(0, 36);
  $('qRecent').replaceChildren(...recent.map(h => swatch(h, c => { pickHex(c); closeQuick(); })));
  for (const b of $('qShades').children) b.addEventListener('click', closeQuick);
  refreshQuickSize();
  q.hidden = false;
  const r = q.getBoundingClientRect();
  q.style.left = clamp(x - r.width / 2, 6, innerWidth - r.width - 6) + 'px';
  q.style.top = clamp(y - r.height / 2, 6, innerHeight - r.height - 6) + 'px';
}
function closeQuick() { $('quick').hidden = true; }
document.addEventListener('pointerdown', e => {
  if (!$('quick').hidden && !$('quick').contains(e.target)) closeQuick();
}, true);

