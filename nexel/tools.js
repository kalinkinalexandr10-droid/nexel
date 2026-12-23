'use strict';
/* Действия на холсте: рисование, выделение, трансформация, градиент, текст, клонирование, направляющие. */

/* Действие: { move, up, cancel, paint?, overlay? }. paint вызывается раз в кадр перед отрисовкой. */
let action = null;
let owner = null; // pointerId, которому принадлежит действие
let spaceDown = false, altDown = false, zoomDown = false, lastPoint = null;
const touches = new Map();

/* Завершает незаконченное (трансформацию, ввод текста), прежде чем менять что-то ещё. */
function settle() {
  if (xf) applyXf();
  if (tx) endText();
}

/* Куда рисуем: слой или его маска */
const inMask = () => !!(doc.editMask && layer().mask);
const target = () => (inMask() ? layer().mask : layer());
const selMask = () => doc.sel?.mask;

function canDraw() {
  const l = layer(), group = groupOf(l);
  const no = l.locked || group?.locked ? `Слой «${l.name}» заблокирован. Снимите блокировку в меню слоя.`
    : l.kind === 'group' && !inMask() ? 'Выбрана группа. Рисовать можно на слое внутри неё.'
    : l.text && !inMask() ? 'Это текстовый слой. Чтобы рисовать на нём, растрируйте его в меню слоя.'
    : !l.visible || !l.opacity || (group && !group.visible) ? `Слой «${l.name}» скрыт. Включите его, чтобы рисовать.` : '';
  if (no) toast(no);
  return !no;
}

/* Одна запись истории на любое изменение пикселей.
   items: [{ t, before }], before: полная копия до изменения. snap: снимок структуры, если менялась и она. */
function commitItems(items, rect, snap) {
  const w = doc.w, parts = [];
  for (const { t, before } of items) {
    const r = rect || diffRect(before, t.img.data, w, doc.h);
    if (!isEmpty(r)) parts.push({ t, r, a: grabRect(before, w, r), b: grabRect(t.img.data, w, r) });
  }
  if (!parts.length && !snap) return;
  const after = snap && snapshot();
  const put = (k, s) => () => {
    for (const p of parts) { putRect(p.t.img.data, w, p.r, p[k]); flushLayer(p.t, p.r); redraw(p.r); }
    if (s) restore(s);
  };
  doc.hist.push({ bytes: 500 + parts.reduce((n, p) => n + p.a.length * 2, 0), undo: put('a', snap), redo: put('b', after) });
  changed();
}
const commitPixels = (t, r) => { if (!isEmpty(r)) commitItems([{ t, before: base }], r); };

/* ---------- Мазок и фигуры ---------- */

/* Таблица «нажим → цвет» для кистей, у которых нажим меняет насыщенность */
function toneTable() {
  const t = new Uint8Array(768);
  for (let i = 0; i < 256; i++) t.set(hsvToRgb(prefs.h, (prefs.s * i) / 255, prefs.v), i * 3);
  return t;
}

function paintAction(e, kind) {
  if (!canDraw()) return null;
  const erase = kind === 'eraser', t = target(), b = { ...(erase ? eraser : activeBrush()) };
  const color = rgb(), mode = erase ? 'erase' : 'paint', lock = layer().lock && !t.isMask;
  const p0 = toDoc(e.clientX, e.clientY), p = pressureOf(e, true), pd = penData(e);
  const opt = { sel: selMask(), lut: b.pSat && !erase ? toneTable() : null };
  if (kind === 'clone') {
    opt.clone = cloneSource(p0);
    if (!opt.clone) return null;
  }
  base.set(t.img.data);
  if (opt.clone && !opt.clone.data) opt.clone.data = base;
  surf.clear();
  const s = new Stroke(surf, b, kind === 'clone' ? NO_SYM : { ...sym }, cam.z / dpr);
  if (e.shiftKey && lastPoint) {
    s.begin(lastPoint.x, lastPoint.y, 1, pd);
    s.polyline([{ ...lastPoint, p: 1 }, { ...p0, p: 1 }]);
    s.begin(p0.x, p0.y, 1, pd);
  } else s.begin(p0.x, p0.y, p, pd);
  if (kind === 'brush') remember(rgbToHex(color));
  const apply = () => {
    if (isEmpty(surf.dirty)) return;
    applyMask(t.img.data, base, surf, color, mode, lock, surf.dirty, opt);
    flushLayer(t, surf.dirty);
    redraw(surf.dirty);
    surf.dirty = emptyRect();
  };
  redraw();
  return {
    paint: apply,
    overlay(c, o) {
      if (opt.clone) cross(c, o, s.raw.x + opt.clone.dx, s.raw.y + opt.clone.dy);
      if (!s.rope) return;
      c.strokeStyle = '#f0c24b'; c.lineWidth = dpr;
      c.beginPath();
      c.moveTo(o.x + s.cur.x * cam.z, o.y + s.cur.y * cam.z);
      c.lineTo(o.x + s.raw.x * cam.z, o.y + s.raw.y * cam.z);
      c.stroke();
    },
    move(ev) {
      let list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
      if (!list.length) list = [ev];
      for (const c of list) {
        const q = toDoc(c.clientX, c.clientY);
        s.move(q.x, q.y, pressureOf(c), penData(c));
      }
      redraw();
    },
    up() {
      s.end(); apply();
      lastPoint = { x: s.raw.x, y: s.raw.y };
      commitPixels(t, surf.total);
    },
    cancel() {
      apply();
      const r = surf.total;
      if (isEmpty(r)) return;
      putRect(t.img.data, doc.w, r, grabRect(base, doc.w, r));
      flushLayer(t, r); redraw(r);
    },
  };
}

/* Отменяет предпросмотр: возвращает цель к копии, снятой в начале действия. */
const revert = t => { t.img.data.set(base); flushLayer(t); redrawAll(); };

function snapAngle(dx, dy) {
  const len = Math.hypot(dx, dy), a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
  return [Math.cos(a) * len, Math.sin(a) * len];
}
function squareOff(dx, dy) {
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return [m * (Math.sign(dx) || 1), m * (Math.sign(dy) || 1)];
}

function shapeAction(e, kind) {
  if (!canDraw()) return null;
  const t = target(), b = activeBrush(), color = rgb(), lock = layer().lock && !t.isMask, opt = { sel: selMask() };
  base.set(t.img.data);
  surf.clear();
  const a = toDoc(e.clientX, e.clientY);
  let q = a, shift = false, stale = true;
  remember(rgbToHex(color));
  const draw = () => {
    if (!stale) return;
    stale = false;
    const old = surf.total;
    surf.clear();
    let dx = q.x - a.x, dy = q.y - a.y;
    if (shift) [dx, dy] = kind === 'line' ? snapAngle(dx, dy) : squareOff(dx, dy);
    const P = (x, y) => ({ x, y, p: 1 }), x2 = a.x + dx, y2 = a.y + dy;
    let pts;
    if (kind === 'line') pts = [P(a.x, a.y), P(x2, y2)];
    else if (kind === 'rect') pts = [P(a.x, a.y), P(x2, a.y), P(x2, y2), P(a.x, y2), P(a.x, a.y)];
    else {
      const n = clamp(Math.ceil((Math.abs(dx) + Math.abs(dy)) / 2), 16, 400);
      pts = Array.from({ length: n + 1 }, (_, i) => {
        const g = (i / n) * Math.PI * 2;
        return P(a.x + dx / 2 + (Math.cos(g) * dx) / 2, a.y + dy / 2 + (Math.sin(g) * dy) / 2);
      });
    }
    new Stroke(surf, { ...b, pSat: false, spacing: Math.min(b.spacing, 0.08), pixelPerfect: b.pixelPerfect && kind !== 'rect' }, { ...sym }).polyline(pts);
    const r = unionRect(old, surf.total);
    if (isEmpty(r)) return;
    applyMask(t.img.data, base, surf, color, 'paint', lock, r, opt);
    flushLayer(t, r);
    redraw(r);
  };
  redraw();
  return {
    paint: draw,
    move(ev) { q = toDoc(ev.clientX, ev.clientY); shift = ev.shiftKey; stale = true; redraw(); },
    up() { draw(); commitPixels(t, surf.total); },
    cancel() { revert(t); },
  };
}

function freshComposite() {
  if (compDirty) { composite(compDirty); compDirty = null; redraw(fullRect()); }
}
/* Читает пиксели готовой картинки через отдельный холст. Если читать прямо с comp,
   браузер переводит его на процессор и рисование начинает тормозить. */
function readComp(x = 0, y = 0, w = doc.w, h = doc.h) {
  freshComposite();
  const cv = el('canvas', { width: w, height: h }), c = cv.getContext('2d', { willReadFrequently: true, colorSpace: workSpace });
  c.drawImage(comp, -x, -y);
  return c.getImageData(0, 0, w, h).data;
}
const insideDoc = (x, y) => x >= 0 && y >= 0 && x < doc.w && y < doc.h;

function doFill(e) {
  if (!canDraw()) return;
  const q = toDoc(e.clientX, e.clientY), x = Math.floor(q.x), y = Math.floor(q.y);
  if (!insideDoc(x, y)) return;
  const t = target(), color = rgb();
  let src = t.img.data;
  if (prefs.fillAll && !t.isMask) src = readComp();
  base.set(t.img.data);
  surf.clear();
  floodMask(src, surf, x, y, prefs.tol, 255);
  applyMask(t.img.data, base, surf, color, 'paint', layer().lock && !t.isMask, surf.total, { sel: selMask() });
  flushLayer(t, surf.total);
  redraw(surf.total);
  remember(rgbToHex(color));
  commitPixels(t, surf.total);
}

function pickAction(e) {
  const pick = ev => {
    const q = toDoc(ev.clientX, ev.clientY), x = Math.floor(q.x), y = Math.floor(q.y);
    if (!insideDoc(x, y)) return;
    const d = readComp(x, y, 1, 1);
    if (d[3]) setRgb([d[0], d[1], d[2]]);
  };
  pick(e);
  return { move: pick, up() {}, cancel() {} };
}

/* ---------- Градиент ---------- */

function gradientAction(e) {
  if (!canDraw()) return null;
  const t = target(), a = toDoc(e.clientX, e.clientY), lock = layer().lock && !t.isMask;
  const c1 = [...rgb(), 1];
  // На маске градиент всегда идёт от видимого к скрытому.
  const c2 = t.isMask || prefs.gradTo === 'clear' ? [c1[0], c1[1], c1[2], 0] : [...hexToRgb(prefs.color2), 1];
  const r = doc.sel ? doc.sel.rect : fullRect();
  let q = a, stale = false;
  base.set(t.img.data);
  const draw = () => {
    if (!stale) return;
    stale = false;
    const g = { type: prefs.gradType, ax: a.x, ay: a.y, bx: q.x, by: q.y, c1, c2, dither: prefs.gradDither, opacity: prefs.gradOpacity };
    if (t.isMask) { // маска заменяется, а не накапливается
      const clean = new Uint8ClampedArray(base);
      for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) if (!doc.sel || selMask()[y * doc.w + x]) clean[(y * doc.w + x) * 4 + 3] = 0;
      applyGradient(t.img.data, clean, doc.w, r, g, false, selMask());
    } else applyGradient(t.img.data, base, doc.w, r, g, lock, selMask());
    flushLayer(t, r);
    redraw(r);
  };
  return {
    paint: draw,
    overlay(c, o) {
      const P = p => [o.x + p.x * cam.z, o.y + p.y * cam.z];
      for (const [w, s] of [[4, '#000'], [1.5, '#fff']]) {
        c.lineWidth = w * dpr; c.strokeStyle = s;
        c.beginPath(); c.moveTo(...P(a)); c.lineTo(...P(q)); c.stroke();
        for (const p of [a, q]) { c.beginPath(); c.arc(...P(p), 5 * dpr, 0, 7); c.stroke(); }
      }
    },
    move(ev) {
      q = toDoc(ev.clientX, ev.clientY);
      if (ev.shiftKey) { const [dx, dy] = snapAngle(q.x - a.x, q.y - a.y); q = { x: a.x + dx, y: a.y + dy }; }
      stale = true; redraw();
    },
    up() {
      if (Math.hypot(q.x - a.x, q.y - a.y) < 1) return revert(t);
      draw(); commitPixels(t, r);
    },
    cancel() { revert(t); },
  };
}

/* ---------- Клонирование ---------- */

let clone = null, cloneArmed = false; // clone: { doc, x, y, dx?, dy? }
function setCloneSource(p) {
  clone = { doc, x: p.x, y: p.y };
  armClone(false);
  redraw();
}
function armClone(on) { cloneArmed = on; press($('cloneSet'), on); }
function cloneSource(p) {
  if (!clone || clone.doc !== doc) { toast('Сначала укажите, откуда копировать: кнопка «Указать источник» или нажатие с Alt.'); return null; }
  // Сдвиг запоминается с первого мазка, чтобы следующие продолжали ту же картинку.
  if (clone.dx === undefined) { clone.dx = Math.round(clone.x - p.x); clone.dy = Math.round(clone.y - p.y); }
  let data = null;
  if (prefs.cloneAll) data = readComp();
  return { data, dx: clone.dx, dy: clone.dy };
}
function cross(c, o, x, y) {
  const X = o.x + x * cam.z, Y = o.y + y * cam.z, s = 8 * dpr;
  for (const [w, col] of [[3, '#000'], [1, '#fff']]) {
    c.lineWidth = w * dpr; c.strokeStyle = col;
    c.beginPath(); c.moveTo(X - s, Y); c.lineTo(X + s, Y); c.moveTo(X, Y - s); c.lineTo(X, Y + s); c.stroke();
  }
}

/* ---------- Выделение ---------- */

function makeSel(mask) {
  const rect = maskBounds(mask, doc.w, doc.h);
  return isEmpty(rect) ? null : { mask, rect };
}
/* Объекты выделения не меняются после создания, поэтому история хранит на них ссылки. */
const setSel = sel => { if (sel || doc.sel) structural(() => { doc.sel = sel; }); };
function combineSel(mask, mode) {
  const old = selMask();
  if (mode !== 'new' && old) for (let k = 0; k < mask.length; k++) mask[k] = mode === 'add' ? mask[k] | old[k] : old[k] & ~mask[k];
  else if (mode === 'sub') return null;
  return makeSel(mask);
}
const selOps = {
  all: () => setSel(makeSel(new Uint8Array(doc.w * doc.h).fill(255))),
  none: () => setSel(null),
  invert: () => setSel(makeSel(doc.sel ? selMask().map(v => 255 - v) : new Uint8Array(doc.w * doc.h).fill(255))),
  layer: () => {
    const l = layer();
    if (!l.img) return toast('Выберите слой, а не группу');
    const m = new Uint8Array(doc.w * doc.h), d = l.img.data;
    for (let k = 0; k < m.length; k++) if (d[k * 4 + 3] > 127) m[k] = 255;
    const s = makeSel(m);
    if (s) setSel(s); else toast('На слое ничего не нарисовано');
  },
};
function selectAction(e, kind) {
  const a = toDoc(e.clientX, e.clientY), mode = e.shiftKey ? 'add' : e.altKey ? 'sub' : prefs.selMode;
  let pts = [a], far = false;
  return {
    move(ev) {
      const q = toDoc(ev.clientX, ev.clientY);
      if (Math.hypot(q.x - a.x, q.y - a.y) * cam.z > 3 * dpr) far = true;
      if (kind === 'lasso') pts.push(q);
      else {
        let dx = q.x - a.x, dy = q.y - a.y;
        if (ev.shiftKey && mode === 'new') [dx, dy] = squareOff(dx, dy);
        // Рамка ложится по границам пикселей.
        const [x0, x1] = [a.x, a.x + dx].sort((m, n) => m - n), [y0, y1] = [a.y, a.y + dy].sort((m, n) => m - n);
        const eps = 0.01, X0 = Math.floor(x0 + eps), Y0 = Math.floor(y0 + eps), X1 = Math.ceil(x1 - eps), Y1 = Math.ceil(y1 - eps);
        pts = [{ x: X0, y: Y0 }, { x: X1, y: Y0 }, { x: X1, y: Y1 }, { x: X0, y: Y1 }];
      }
      redraw();
    },
    overlay(c, o) {
      c.beginPath();
      for (const p of pts) c.lineTo(o.x + p.x * cam.z, o.y + p.y * cam.z);
      if (kind === 'rsel') c.closePath();
      ants(c);
    },
    up() {
      if (far) setSel(combineSel(polygonMask(pts, doc.w, doc.h), mode));
      else if (mode === 'new') setSel(null);
    },
    cancel() {},
  };
}
function ants(c, path, k = 1) {
  const run = () => (path ? c.stroke(path) : c.stroke());
  c.lineWidth = dpr / k; c.setLineDash([]); c.strokeStyle = '#000'; run();
  c.setLineDash([(4 * dpr) / k, (4 * dpr) / k]); c.strokeStyle = '#fff'; run();
  c.setLineDash([]);
}
function drawSelection(c, o) {
  if (xf) return;
  doc.sel.path ??= maskOutline(doc.sel.mask, doc.w, doc.h, doc.sel.rect);
  c.save();
  c.translate(o.x, o.y); c.scale(cam.z, cam.z);
  ants(c, doc.sel.path, cam.z);
  c.restore();
}

/* ---------- Буфер обмена ---------- */

let clip = null; // { kind: 'px' | 'layers', w, h, ... , system }
function toSystemClipboard(cv) {
  const c = clip;
  try {
    navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(cv) })]).then(() => { c.system = true; }, () => {});
  } catch { /* системный буфер недоступен, внутренний работает */ }
}
function copySelection(cut) {
  settle();
  const l = layer();
  if (!doc.sel) return copyLayers();
  if (!l.img) return toast('Выберите слой, а не группу');
  const r = alphaBounds(l.img.data, doc.w, doc.h, selMask());
  if (isEmpty(r)) return toast('В выделенной области на этом слое пусто');
  const w = r.x1 - r.x0, h = r.y1 - r.y0, { cv, ctx } = makeCanvas(w, h), img = makeImage(w, h);
  img.data.set(grabRect(l.img.data, doc.w, r));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!selMask()[(y + r.y0) * doc.w + x + r.x0]) img.data[(y * w + x) * 4 + 3] = 0;
  ctx.putImageData(img, 0, 0);
  clip = { kind: 'px', w, h, x: r.x0, y: r.y0, cv, name: l.name };
  toSystemClipboard(cv);
  if (cut) layerOps.clear();
  toast(cut ? 'Вырезано' : 'Скопировано');
}
function pasteClip() {
  if (!clip) return;
  settle();
  if (clip.kind === 'layers') return pasteLayers();
  const inside = clip.x < doc.w && clip.y < doc.h;
  structural(() => {
    const l = makeLayer(doc.w, doc.h, `${clip.name} фрагмент`.slice(0, 40));
    l.ctx.drawImage(clip.cv, inside ? clip.x : Math.round((doc.w - clip.w) / 2), inside ? clip.y : Math.round((doc.h - clip.h) / 2));
    l.img = l.ctx.getImageData(0, 0, doc.w, doc.h);
    insertLayer(l);
    doc.sel = null;
  });
}
addEventListener('paste', async e => {
  if (e.target.matches?.('input, textarea') || action || document.querySelector('dialog[open]')) return;
  const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/'));
  if (!f) return pasteClip();
  if (clip) {
    // Если в системном буфере лежит наша же копия, вставляем её на прежнее место и без потерь.
    if (!clip.system) return pasteClip();
    try {
      const b = await createImageBitmap(f);
      if (b.width === clip.w && b.height === clip.h) return pasteClip();
    } catch { /* разберётся importImage */ }
  }
  importImage(f);
});

/* ---------- Сдвиг и трансформация ---------- */

/* Слои, на которые действуют сдвиг и трансформация. Маски едут вместе со слоями. */
function moveItems() {
  if (inMask()) return layer().locked ? [] : [{ t: layer().mask, l: layer() }];
  const out = [];
  for (const l of withKids(selected())) {
    if (l.locked || groupOf(l)?.locked) continue;
    if (l.img) out.push({ t: l, l });
    if (l.mask && !doc.sel) out.push({ t: l.mask, l });
  }
  return out;
}
function takeItems() {
  const items = moveItems();
  if (!items.some(i => i.t.img)) { toast('Выбранные слои заблокированы или пусты'); return null; }
  for (const i of items) i.before = new Uint8ClampedArray(i.t.img.data);
  return items;
}
function shiftPixels(dst, src, w, h, dx, dy, edge) {
  if (edge) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      dst[(y * w + x) * 4 + 3] = src[(clamp(y - dy, 0, h - 1) * w + clamp(x - dx, 0, w - 1)) * 4 + 3];
    return;
  }
  dst.fill(0);
  const x0 = Math.max(0, dx), n = w - Math.abs(dx);
  if (n > 0) for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y++) {
    const s = ((y - dy) * w + x0 - dx) * 4;
    dst.set(src.subarray(s, s + n * 4), (y * w + x0) * 4);
  }
}
function eraseSel(d, sel) {
  const { x0, y0, x1, y1 } = sel.rect;
  for (let y = y0; y < y1; y++) for (let x = x0, k = y * doc.w + x; x < x1; x++, k++)
    if (sel.mask[k]) d.fill(0, k * 4, k * 4 + 4);
}
function keepSel(d, sel) {
  for (let k = 0; k < sel.mask.length; k++) if (!sel.mask[k]) d[k * 4 + 3] = 0;
}
function shiftSel(sel, dx, dy) {
  const m = new Uint8Array(doc.w * doc.h), r = sel.rect, w = doc.w;
  for (let y = Math.max(r.y0, -dy); y < Math.min(r.y1, doc.h - dy); y++)
    for (let x = Math.max(r.x0, -dx); x < Math.min(r.x1, w - dx); x++) m[(y + dy) * w + x + dx] = sel.mask[y * w + x];
  return makeSel(m);
}
function moverFor(items, snap, copy) {
  const { w, h } = doc, sel = doc.sel;
  if (sel) for (const i of items) {
    i.lift = new Uint8ClampedArray(i.before); keepSel(i.lift, sel);
    i.hole = new Uint8ClampedArray(i.before); if (!copy) eraseSel(i.hole, sel);
  }
  return {
    draw(dx, dy) {
      for (const i of items) {
        const d = i.t.img.data;
        if (sel) {
          d.set(i.hole);
          const r = { x0: clamp(sel.rect.x0 + dx, 0, w), y0: clamp(sel.rect.y0 + dy, 0, h), x1: clamp(sel.rect.x1 + dx, 0, w), y1: clamp(sel.rect.y1 + dy, 0, h) };
          warpInto(d, i.lift, w, h, [1, 0, -dx, 0, 1, -dy, 0, 0, 1], r, sel.rect, false, false);
        } else shiftPixels(d, i.before, w, h, dx, dy, i.t.isMask);
        flushLayer(i.t);
      }
      redrawAll();
    },
    commit(dx, dy) {
      if (sel) doc.sel = shiftSel(sel, dx, dy);
      for (const { l, t } of items) if (l.text && !t.isMask) l.text = sel ? null : { ...l.text, x: l.text.x + dx, y: l.text.y + dy };
      commitItems(items, null, snap);
    },
    cancel() { for (const i of items) { i.t.img.data.set(i.before); flushLayer(i.t); } redrawAll(); },
  };
}
function moveAction(e) {
  const snap = snapshot(), items = takeItems();
  if (!items) return null;
  const a = toDoc(e.clientX, e.clientY), m = moverFor(items, snap, e.altKey || altDown);
  let dx = 0, dy = 0, stale = false;
  const draw = () => { if (stale) { stale = false; m.draw(dx, dy); } };
  return {
    paint: draw,
    move(ev) {
      const q = toDoc(ev.clientX, ev.clientY);
      dx = Math.round(q.x - a.x); dy = Math.round(q.y - a.y);
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      stale = true; redraw();
    },
    up() { draw(); if (dx || dy) m.commit(dx, dy); },
    cancel: m.cancel,
  };
}
function nudge(dx, dy) {
  const snap = snapshot(), items = takeItems();
  if (!items) return;
  const m = moverFor(items, snap, false);
  m.draw(dx, dy); m.commit(dx, dy);
}

let xf = null; // { items, snap, sel, box, q0, q, smooth, stale, last }
const boxQuad = b => [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }];
function startXf() {
  if (xf) return true;
  const snap = snapshot(), items = takeItems();
  if (!items) return false;
  const { w, h, sel } = doc;
  let box = emptyRect();
  for (const i of items) if (!i.t.isMask || items.length === 1) box = unionRect(box, alphaBounds(i.before, w, h, sel?.mask));
  if (isEmpty(box)) { toast('Здесь пусто, трансформировать нечего'); return false; }
  for (const i of items) {
    i.lift = i.before; i.hole = null;
    if (sel) { i.lift = new Uint8ClampedArray(i.before); keepSel(i.lift, sel); i.hole = new Uint8ClampedArray(i.before); eraseSel(i.hole, sel); }
  }
  xf = { items, snap, sel, box, q0: boxQuad(box), q: boxQuad(box), stale: false, moved: false };
  redraw();
  return true;
}
function quadRect(q) {
  const xs = q.map(p => p.x), ys = q.map(p => p.y);
  return {
    x0: clamp(Math.floor(Math.min(...xs)) - 1, 0, doc.w), y0: clamp(Math.floor(Math.min(...ys)) - 1, 0, doc.h),
    x1: clamp(Math.ceil(Math.max(...xs)) + 1, 0, doc.w), y1: clamp(Math.ceil(Math.max(...ys)) + 1, 0, doc.h),
  };
}
function paintXf() {
  if (!xf?.stale) return;
  xf.stale = false;
  const { w, h } = doc, m = warpInverse(xf.q0, xf.q), r = quadRect(xf.q);
  for (const i of xf.items) {
    const d = i.t.img.data;
    if (i.t.isMask && !xf.sel) warpInto(d, i.lift, w, h, m, fullRect(), xf.box, prefs.xfSmooth, true);
    else {
      if (i.hole) d.set(i.hole); else d.fill(0);
      if (!isEmpty(r)) warpInto(d, i.lift, w, h, m, r, xf.box, prefs.xfSmooth, false);
    }
    flushLayer(i.t);
  }
  redrawAll();
}
function changeXf(q) { xf.q = q; xf.stale = xf.moved = true; redraw(); }
function applyXf() {
  if (!xf) return;
  const x = xf;
  if (!x.moved) return cancelXf();
  paintXf();
  xf = null;
  if (x.sel) {
    const m = warpInverse(x.q0, x.q), out = new Uint8Array(doc.w * doc.h), r = quadRect(x.q);
    for (let y = r.y0; y < r.y1; y++) for (let X = r.x0; X < r.x1; X++) {
      const q = m[6] * (X + 0.5) + m[7] * (y + 0.5) + m[8];
      const u = Math.floor((m[0] * (X + 0.5) + m[1] * (y + 0.5) + m[2]) / q + 1e-7), v = Math.floor((m[3] * (X + 0.5) + m[4] * (y + 0.5) + m[5]) / q + 1e-7);
      if (q > 0 && insideDoc(u, v)) out[y * doc.w + X] = x.sel.mask[v * doc.w + u];
    }
    doc.sel = makeSel(out);
  }
  for (const i of x.items) if (!i.t.isMask) i.l.text = null; // текст после трансформации становится рисунком
  commitItems(x.items, null, x.snap);
  leaveXf();
}
function cancelXf() {
  if (!xf) return;
  for (const i of xf.items) { i.t.img.data.set(i.before); flushLayer(i.t); }
  xf = null;
  redrawAll();
  leaveXf();
}
function leaveXf() {
  if (prefs.tool === 'transform') { prefs.tool = prevTool; toolChanged(); }
}
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const center = q => mid(mid(q[0], q[2]), mid(q[1], q[3]));
function rotateQuad(q, a) {
  const c = center(q), s = Math.sin(a), k = Math.cos(a);
  return q.map(p => ({ x: c.x + (p.x - c.x) * k - (p.y - c.y) * s, y: c.y + (p.x - c.x) * s + (p.y - c.y) * k }));
}
const xfOps = {
  flipH: () => changeXf([xf.q[1], xf.q[0], xf.q[3], xf.q[2]]),
  flipV: () => changeXf([xf.q[3], xf.q[2], xf.q[1], xf.q[0]]),
  left: () => changeXf(rotateQuad(xf.q, -Math.PI / 2)), right: () => changeXf(rotateQuad(xf.q, Math.PI / 2)),
  apply: () => applyXf(), cancel: () => cancelXf(),
};
/* Точки управления: 0–3 углы, 4–7 стороны, 8 поворот */
function xfHandles() {
  const q = xf.q, pts = [...q, mid(q[0], q[1]), mid(q[1], q[2]), mid(q[2], q[3]), mid(q[3], q[0])], t = pts[4], c = center(q);
  const len = Math.hypot(t.x - c.x, t.y - c.y) || 1, k = (30 * dpr) / cam.z / len;
  pts.push({ x: t.x + (t.x - c.x) * k, y: t.y + (t.y - c.y) * k });
  return pts;
}
function drawXf(c, o) {
  if (!xf) return;
  const P = p => [o.x + p.x * cam.z, o.y + p.y * cam.z], h = xfHandles();
  c.beginPath();
  for (const p of xf.q) c.lineTo(...P(p));
  c.closePath(); c.moveTo(...P(h[4])); c.lineTo(...P(h[8]));
  ants(c);
  h.forEach((p, i) => {
    const [x, y] = P(p), s = 5 * dpr;
    c.beginPath();
    if (i === 8) c.arc(x, y, 6 * dpr, 0, 7); else c.rect(x - s, y - s, 2 * s, 2 * s);
    c.fillStyle = '#f0c24b'; c.fill(); c.strokeStyle = '#1c1c1c'; c.lineWidth = dpr; c.stroke();
  });
}
let xfMode = 'scale';
function xfAction(e) {
  const a = toDoc(e.clientX, e.clientY), q0 = xf.q, reach = ((e.pointerType === 'mouse' ? 10 : 18) * dpr) / cam.z;
  let hit = -1, best = reach;
  xfHandles().forEach((p, i) => { const d = Math.hypot(p.x - a.x, p.y - a.y); if (d < best) { best = d; hit = i; } });
  const c = center(q0), far = hit < 0 && !polyHas(q0, a);
  const free = xfMode === 'distort' || e.ctrlKey || e.metaKey;
  return {
    move(ev) {
      const p = toDoc(ev.clientX, ev.clientY), dx = p.x - a.x, dy = p.y - a.y;
      const by = ids => q0.map((v, i) => (ids.includes(i) ? { x: v.x + dx, y: v.y + dy } : v));
      if (hit === 8 || far) {
        let r = Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
        if (ev.shiftKey) r = Math.round(r / (Math.PI / 12)) * (Math.PI / 12);
        return changeXf(rotateQuad(q0, r));
      }
      if (hit < 0) return changeXf(q0.map(v => ({ x: v.x + Math.round(dx), y: v.y + Math.round(dy) })));
      if (free) return changeXf(by(hit < 4 ? [hit] : [hit - 4, (hit - 3) % 4]));
      // Масштаб в осях самой рамки: противоположный угол или сторона остаются на месте.
      const u = { x: q0[1].x - q0[0].x, y: q0[1].y - q0[0].y }, v = { x: q0[3].x - q0[0].x, y: q0[3].y - q0[0].y };
      const det = u.x * v.y - u.y * v.x || 1e-9;
      const du = (dx * v.y - dy * v.x) / det, dv = (u.x * dy - u.y * dx) / det;
      const right = [1, 2, 5].includes(hit), left = [0, 3, 7].includes(hit), bottom = [2, 3, 6].includes(hit), top = [0, 1, 4].includes(hit);
      let sx = right ? 1 + du : left ? 1 - du : 1, sy = bottom ? 1 + dv : top ? 1 - dv : 1;
      if (hit < 4 && prefs.xfRatio !== ev.shiftKey) sx = sy = Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy;
      const nz = s => (Math.abs(s) < 0.01 ? 0.01 : s);
      sx = nz(sx); sy = nz(sy);
      const A = q0[hit < 4 ? (hit + 2) % 4 : left ? 1 : top ? 3 : 0];
      changeXf(q0.map(w => {
        const X = w.x - A.x, Y = w.y - A.y, s = ((X * v.y - Y * v.x) / det) * sx, t = ((u.x * Y - u.y * X) / det) * sy;
        return { x: A.x + s * u.x + t * v.x, y: A.y + s * u.y + t * v.y };
      }));
    },
    up() {}, cancel() { if (xf) changeXf(q0); },
  };
}
function polyHas(q, p) {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++)
    if (q[i].y > p.y !== q[j].y > p.y && p.x < ((q[j].x - q[i].x) * (p.y - q[i].y)) / (q[j].y - q[i].y) + q[i].x) inside = !inside;
  return inside;
}

/* ---------- Текст: слой помнит надпись, пока его не растрируют ---------- */

const FONTS = ['system-ui', 'Arial', 'Verdana', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New', 'Comic Sans MS', 'Impact'];
let tx = null; // { l, before, snap }
function renderText(l) {
  const t = l.text, c = l.ctx;
  c.clearRect(0, 0, doc.w, doc.h);
  c.font = `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${t.size}px ${JSON.stringify(t.font)}, system-ui, sans-serif`;
  if (t.font === 'system-ui') c.font = c.font.replace('"system-ui"', 'system-ui');
  c.textBaseline = 'top'; c.textAlign = t.align; c.fillStyle = cssColor(t.color);
  t.s.split('\n').forEach((s, i) => c.fillText(s, t.x, t.y + Math.round(i * t.size * 1.25)));
  l.img = c.getImageData(0, 0, doc.w, doc.h);
  if (t.pixel) {
    const d = l.img.data, [r, g, b] = hexToRgb(t.color);
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 110) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; } else d[i + 3] = 0;
  }
  flushLayer(l);
  redrawAll();
}
function startText(l, snap) {
  tx = { l, snap: snap || snapshot(), before: snap ? null : new Uint8ClampedArray(l.img.data) };
  Object.assign(prefs.text, { font: l.text.font, size: l.text.size, bold: l.text.bold, italic: l.text.italic, align: l.text.align, pixel: l.text.pixel });
  $('tText').value = l.text.s;
  showTextPane();
  // Фокус после обработки нажатия, иначе холст заберёт его обратно.
  setTimeout(() => $('tText').focus());
}
function textAt(p) {
  const near = 4;
  for (const l of [...doc.layers].reverse()) {
    if (!l.text || !l.visible || l.locked || groupOf(l)?.locked) continue;
    const r = alphaBounds(l.img.data, doc.w, doc.h);
    if (p.x > r.x0 - near && p.x < r.x1 + near && p.y > r.y0 - near && p.y < r.y1 + near) return l;
  }
}
function textDown(e) {
  const p = toDoc(e.clientX, e.clientY), hit = textAt(p);
  if (hit) { selectLayer(hit); return startText(hit); }
  if (!insideDoc(p.x, p.y)) return;
  const snap = snapshot(), l = makeLayer(doc.w, doc.h, 'Текст');
  l.text = { ...prefs.text, s: '', x: Math.round(p.x), y: Math.round(p.y), color: rgbToHex(rgb()) };
  insertLayer(l);
  startText(l, snap);
  renderLayers();
}
function editText(patch) {
  Object.assign(prefs.text, Object.fromEntries(Object.entries(patch).filter(([k]) => k in prefs.text)));
  savePrefs();
  if (tx) {
    tx.l.text = { ...tx.l.text, ...patch };
    if (patch.s !== undefined) tx.l.name = patch.s.split('\n')[0].slice(0, 24) || 'Текст';
    renderText(tx.l);
  }
  showTextPane();
}
function textColorChanged() { if (tx) { tx.l.text = { ...tx.l.text, color: rgbToHex(rgb()) }; renderText(tx.l); } }
function endText() {
  const { l, snap, before } = tx;
  tx = null;
  $('tText').value = ''; $('tText').blur();
  showTextPane();
  if (!l.text.s.trim()) {
    if (before) { l.img.data.set(before); flushLayer(l); }
    restore(snap); renderLayers();
  } else if (!before || snap.layers.find(x => x.ref === l).props.text !== l.text) commitItems(before ? [{ t: l, before }] : [], null, snap);
}

/* ---------- Направляющие и линейки ---------- */

const RULER = 20;
function drawGuides(c, o, W, H) {
  const line = (v, pos) => {
    c.beginPath();
    if (v) { c.moveTo(o.x + pos * cam.z, 0); c.lineTo(o.x + pos * cam.z, view.height); }
    else { c.moveTo(o.x - view.width, o.y + pos * cam.z); c.lineTo(o.x + W + view.width, o.y + pos * cam.z); }
    c.stroke();
  };
  c.lineWidth = dpr;
  if (prefs.aux && prefs.auxStep * cam.z > 3) {
    c.strokeStyle = 'rgb(60 130 220 / .45)';
    c.beginPath();
    for (let x = prefs.auxStep; x < doc.w; x += prefs.auxStep) { const X = Math.round(o.x + x * cam.z) + 0.5; c.moveTo(X, o.y); c.lineTo(X, o.y + H); }
    for (let y = prefs.auxStep; y < doc.h; y += prefs.auxStep) { const Y = Math.round(o.y + y * cam.z) + 0.5; c.moveTo(o.x, Y); c.lineTo(o.x + W, Y); }
    c.stroke();
  }
  if (prefs.center) { c.strokeStyle = 'rgb(220 60 90 / .8)'; line(true, doc.w / 2); line(false, doc.h / 2); }
  if (prefs.guides) { c.strokeStyle = '#2aa7c9'; for (const g of doc.guides) line(g.v, g.pos); }
}
function drawRulers(c, o) {
  const R = RULER * dpr, W = view.width, H = view.height;
  c.fillStyle = '#2e2e2e'; c.fillRect(0, 0, W, R); c.fillRect(0, 0, R, H);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(s => s * cam.z >= 50 * dpr) || 2000;
  c.fillStyle = '#b4b4b4'; c.font = `${10 * dpr}px system-ui, sans-serif`; c.textBaseline = 'top'; c.textAlign = 'left';
  for (const v of [true, false]) {
    const size = v ? doc.w : doc.h, from = v ? o.x : o.y;
    for (let k = 0; k * step <= size * 5; k++) {
      const at = (k * step) / 5;
      if (at > size) break;
      const s = Math.round(from + (v && cam.flip ? size - at : at) * cam.z), big = k % 5 === 0, len = (big ? 9 : 4) * dpr;
      if (s < R || s > (v ? W : H)) continue;
      if (v) c.fillRect(s, R - len, dpr, len); else c.fillRect(R - len, s, len, dpr);
      if (!big) continue;
      if (v) c.fillText(at, s + 3 * dpr, 2 * dpr);
      else { c.save(); c.translate(2 * dpr, s - 3 * dpr); c.rotate(-Math.PI / 2); c.fillText(at, 0, 0); c.restore(); }
    }
  }
  if (hover) {
    c.fillStyle = '#f0c24b';
    const hx = cam.flip ? doc.w - hover.x : hover.x;
    c.fillRect(Math.max(R, o.x + hx * cam.z), 0, dpr, R); c.fillRect(0, Math.max(R, o.y + hover.y * cam.z), R, dpr);
  }
}
const inRuler = e => adv() && prefs.rulers && (e.clientX - vrect.left < RULER ? 'v' : e.clientY - vrect.top < RULER ? 'h' : null);
function guideNear(p) {
  if (!adv() || !prefs.guides) return -1;
  return doc.guides.findIndex(g => Math.abs((g.v ? p.x : p.y) - g.pos) * cam.z < 5 * dpr);
}
function guideAction(v, index) {
  const snap = snapshot(), rest = doc.guides.filter((_, i) => i !== index);
  if (!prefs.guides) { prefs.guides = true; syncView(); }
  let drop = true;
  return {
    move(ev) {
      const q = toDoc(ev.clientX, ev.clientY), pos = Math.round(v ? q.x : q.y);
      drop = inRuler(ev) || pos < 0 || pos > (v ? doc.w : doc.h);
      doc.guides = drop ? rest : [...rest, { v, pos }];
      redraw();
    },
    up() { if (doc.guides.length !== snap.guides.length || !drop) commitStructure(snap); },
    cancel() { doc.guides = snap.guides; redraw(); },
  };
}

/* ---------- Перемещение вида ---------- */

function panAction(e) {
  let x = e.clientX, y = e.clientY;
  view.dataset.cur = 'pan';
  return {
    move(ev) {
      cam.x += (ev.clientX - x) * dpr; cam.y += (ev.clientY - y) * dpr;
      x = ev.clientX; y = ev.clientY;
      cam.auto = false; clampCam(); redraw();
    },
    up: updateCursor, cancel: updateCursor,
  };
}
function scrubZoomAction(e) {
  const z = cam.z, x = e.clientX;
  return { move(ev) { setZoom(z * Math.exp((ev.clientX - x) / 140), x, e.clientY); }, up() {}, cancel() {} };
}
function pinchAction() {
  const get = () => {
    const [a, b] = [...touches.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };
  let last = get();
  return {
    pinch: true,
    move() {
      if (touches.size < 2) return;
      const n = get();
      cam.x += (n.x - last.x) * dpr; cam.y += (n.y - last.y) * dpr;
      setZoom((cam.z * n.d) / last.d, n.x, n.y);
      last = n;
    },
    up: viewChanged, cancel() {},
  };
}

/* ---------- События указателя ---------- */

function beginAction(e) {
  const t = prefs.tool, flipped = e.button === 5 || (e.buttons & 32) !== 0, alt = altDown || e.altKey;
  if (e.button === 1 || spaceDown || t === 'hand' || (e.pointerType === 'touch' && pen.seen)) return panAction(e);
  if (zoomDown) return scrubZoomAction(e);
  if (cmp) return compareAction(e);
  const side = inRuler(e);
  if (side) return guideAction(side === 'v', -1);
  if (xf) return xfAction(e);
  if (flipped) return paintAction(e, 'eraser');
  if (t === 'clone' && (alt || cloneArmed)) { setCloneSource(toDoc(e.clientX, e.clientY)); return null; }
  if (t === 'pick' || (alt && !SELECTS.includes(t) && t !== 'move')) return pickAction(e);
  if (t === 'move') {
    const g = guideNear(toDoc(e.clientX, e.clientY));
    return g >= 0 ? guideAction(doc.guides[g].v, g) : moveAction(e);
  }
  if (t === 'fill') { doFill(e); return null; }
  if (t === 'text') { textDown(e); return null; }
  if (t === 'gradient') return gradientAction(e);
  if (SELECTS.includes(t)) return selectAction(e, t);
  if (SHAPES.includes(t)) return shapeAction(e, t);
  return paintAction(e, t);
}
view.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (document.activeElement !== document.body) document.activeElement.blur();
  try { view.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
  showPen(e);
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (action && !action.pinch && touches.size === 1) return; // ладонь во время работы пером
    if (touches.size === 2) {
      action?.cancel();
      action = pinchAction(); owner = null;
      return;
    }
    if (touches.size > 2) return;
  }
  if (action) {
    // Перо важнее: касание ладонью не должно мешать начать мазок.
    if (e.pointerType !== 'pen' || owner === e.pointerId) return;
    action.cancel(); action = null;
  }
  if (e.button === 2) return openQuick(e.clientX, e.clientY);
  if (tx) endText();
  owner = e.pointerId;
  action = beginAction(e);
});
view.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    hover = null;
  } else {
    hover = toDoc(e.clientX, e.clientY);
    hover.pen = penData(e);
    redraw();
  }
  if (action && (action.pinch || e.pointerId === owner)) action.move(e);
  showPen(e);
});
function endPointer(e, cancelled) {
  touches.delete(e.pointerId);
  if (action && (action.pinch ? touches.size < 2 : e.pointerId === owner)) {
    const a = action;
    action = null; owner = null; // до up(): он меняет структуру, а она заперта, пока действие идёт
    if (cancelled) a.cancel(); else a.up(e);
    redraw();
  }
  showPen(e);
}
view.addEventListener('pointerup', e => endPointer(e, false));
view.addEventListener('pointercancel', e => endPointer(e, true));
view.addEventListener('pointerleave', () => { hover = null; redraw(); });
document.addEventListener('contextmenu', e => { if (!e.target.closest('input[type=text], textarea')) e.preventDefault(); });

let wheelAcc = 0;
view.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.shiftKey) return bumpSize((e.deltaY || e.deltaX) < 0 ? 1 : -1);
  const k = e.deltaMode ? 40 : 1;
  if (prefs.wheel === 'pan' && !e.ctrlKey) {
    cam.x -= e.deltaX * k * dpr; cam.y -= e.deltaY * k * dpr;
    cam.auto = false; clampCam(); return redraw();
  }
  wheelAcc += e.deltaY * k * (e.ctrlKey ? 4 : 1); // щипок на тачпаде приходит как Ctrl + мелкое колесо
  if (Math.abs(wheelAcc) < 40) return;
  zoomStep(-Math.sign(wheelAcc), e.clientX, e.clientY);
  wheelAcc = 0;
}, { passive: false });
