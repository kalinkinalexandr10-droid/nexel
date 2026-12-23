'use strict';
/* Плавающие панели: навигатор, проба кисти, диагностика пера, версии, запись. Плюс референсы на столе. */

/* Перетаскивание элемента внутри рабочей области. done(x, y) вызывается по отпусканию. */
function draggable(node, handle, start, done) {
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button, input, select')) return;
    e.preventDefault();
    const st = start(e);
    if (!st) return;
    handle.setPointerCapture(e.pointerId);
    const x0 = e.clientX, y0 = e.clientY;
    const move = ev => st(ev.clientX - x0, ev.clientY - y0);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      done?.();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

/* Первое место панели: справа сверху вниз, потом следующей колонкой левее, чтобы не закрывать открытые. */
function freeSpot(node, W, H) {
  const gap = 10, w = node.offsetWidth, h = node.offsetHeight;
  const busy = [...$('floats').children].filter(n => n !== node && !n.hidden).map(n => ({ x: n.offsetLeft, y: n.offsetTop, r: n.offsetLeft + n.offsetWidth, b: n.offsetTop + n.offsetHeight }));
  const hits = (x, y) => busy.some(p => x < p.r + gap && x + w + gap > p.x && y < p.b + gap && y + h + gap > p.y);
  for (let x = W - w - 14; x > 0; x -= 20)
    for (const y of [30, ...busy.map(p => p.b + gap)]) if (y + h < H && !hits(x, y)) return { x, y };
  return { x: W - w - 14 - busy.length * 18, y: 30 + busy.length * 26 };
}

const panels = {};
/* build(body) вызывается один раз при первом открытии и возвращает { refresh?, close? } */
function definePanel(id, title, width, build) {
  let node, api = {};
  const st = () => (prefs.float[id] ??= {});
  const place = () => {
    const s = st(), W = $('stage').clientWidth, H = $('stage').clientHeight;
    if (s.x === undefined) Object.assign(s, freeSpot(node, W, H));
    s.x = clamp(s.x, 0, Math.max(0, W - 80));
    s.y = clamp(s.y, 0, Math.max(0, H - 40));
    node.style.left = s.x + 'px'; node.style.top = s.y + 'px';
  };
  const p = panels[id] = {
    title,
    get open() { return !!node && !node.hidden; },
    show() {
      if (!node) {
        const body = el('div', { className: 'body' }), head = el('header', {}, el('h2', { textContent: title }), iconButton('close', 'Закрыть панель', () => p.hide()));
        node = el('section', { className: 'float adv' }, head, body);
        node.style.width = width + 'px';
        node.setAttribute('aria-label', title);
        $('floats').append(node);
        draggable(node, head, () => {
          const { x, y } = st();
          $('floats').append(node); // поверх остальных
          return (dx, dy) => { Object.assign(st(), { x: x + dx, y: y + dy }); place(); };
        }, savePrefs);
        api = build(body) || {};
      }
      node.hidden = false; st().open = true;
      api.refresh?.(); place(); savePrefs();
    },
    hide() { node.hidden = true; st().open = false; api.close?.(); savePrefs(); },
    toggle() { p.open ? p.hide() : p.show(); },
    refresh() { if (p.open) api.refresh?.(); },
    place() { if (p.open) place(); },
  };
}
const panelsChanged = () => { for (const k in panels) panels[k].refresh(); };
new ResizeObserver(() => { for (const k in panels) panels[k].place(); }).observe($('stage'));

/* Вызывается в конце каждого кадра. fresh: менялась ли сама картинка. */
let navTimer = 0;
function afterFrame(fresh) {
  if (frameWanted && !action && !xf && !compDirty) { frameWanted = false; captureFrame(); }
  if (panels.nav.open && !navTimer) navTimer = setTimeout(() => { navTimer = 0; panels.nav.refresh(); }, action ? 250 : 60);
}

/* ---------- Навигатор ---------- */

definePanel('nav', 'Навигатор', 220, body => {
  const cv = el('canvas', { className: 'navcv' }), c = cv.getContext('2d');
  body.append(cv);
  const zoom = slider(body, {
    label: 'Масштаб', min: 0, max: 1, steps: 200, fmt: () => Math.round((cam.z / dpr) * 100) + '%',
    from: () => Math.log(cam.z / 0.05) / Math.log(128 / 0.05), to: t => t,
    get: () => cam.z, set: t => setZoom(0.05 * Math.pow(128 / 0.05, t)),
  });
  let k = 1;
  const go = e => {
    const r = cv.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * doc.w, y = ((e.clientY - r.top) / r.height) * doc.h;
    cam.x = -((cam.flip ? doc.w - x : x) - doc.w / 2) * cam.z; cam.y = -(y - doc.h / 2) * cam.z;
    cam.auto = false; viewChanged();
  };
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); go(e); };
  cv.onpointermove = e => { if (e.buttons) go(e); };
  return {
    refresh() {
      if (!comp) return;
      k = Math.min((204 * dpr) / doc.w, (160 * dpr) / doc.h);
      cv.width = Math.max(1, Math.round(doc.w * k)); cv.height = Math.max(1, Math.round(doc.h * k));
      cv.style.width = cv.width / dpr + 'px'; cv.style.height = cv.height / dpr + 'px';
      c.fillStyle = checker; c.fillRect(0, 0, cv.width, cv.height);
      c.imageSmoothingEnabled = k < 1;
      c.drawImage(comp, 0, 0, cv.width, cv.height);
      const a = toDoc(vrect.left, vrect.top), b = toDoc(vrect.right, vrect.bottom);
      const x0 = clamp(Math.min(a.x, b.x) * k, 0, cv.width), x1 = clamp(Math.max(a.x, b.x) * k, 0, cv.width);
      const y0 = clamp(a.y * k, 0, cv.height), y1 = clamp(b.y * k, 0, cv.height);
      for (const [w, s] of [[4, 'rgb(0 0 0 / .6)'], [2, '#f0c24b']]) { c.lineWidth = w * dpr; c.strokeStyle = s; c.strokeRect(x0, y0, x1 - x0, y1 - y0); }
      zoom();
    },
  };
});

/* ---------- Проба кисти ---------- */

definePanel('test', 'Проба кисти', 300, body => {
  const W = 284, H = 150, cv = el('canvas', { className: 'testcv', width: W, height: H }), c = cv.getContext('2d');
  const s = new Surface(W, H), img = c.createImageData(W, H);
  let base = new Uint8ClampedArray(img.data), st = null;
  const clear = () => { img.data.fill(255); base.set(img.data); c.putImageData(img, 0, 0); };
  const draw = () => {
    if (isEmpty(s.dirty)) return;
    const b = curBrush(), erase = prefs.tool === 'eraser';
    applyMask(img.data, base, s, erase ? [255, 255, 255] : rgb(), 'paint', false, s.dirty, { lut: b.pSat && !erase ? toneTable() : null });
    c.putImageData(img, 0, 0);
    s.dirty = emptyRect();
  };
  const at = e => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  cv.onpointerdown = e => {
    cv.setPointerCapture(e.pointerId);
    base.set(img.data); s.clear();
    st = new Stroke(s, { ...curBrush() });
    st.begin(...at(e), pressureOf(e, true), penData(e)); draw(); showPen(e);
  };
  cv.onpointermove = e => {
    if (!st) return;
    const list = e.getCoalescedEvents?.() || [];
    for (const q of list.length ? list : [e]) st.move(...at(q), pressureOf(q), penData(q));
    draw(); showPen(e);
  };
  cv.onpointerup = cv.onpointercancel = () => { if (st) { st.end(); draw(); st = null; } };
  body.append(cv, el('div', { className: 'row' },
    el('p', { className: 'hint grow', textContent: 'Рисуйте здесь: на картинку это не попадёт.' }), el('button', { className: 'btn', textContent: 'Очистить', onclick: clear })));
  clear();
});

/* ---------- Диагностика пера: только то, что прислал браузер ---------- */

const diag = { last: null, times: [], graph: [], seen: {}, raf: 0 };
const PEN_BUTTONS = [[1, 'касание'], [2, 'нижняя кнопка'], [4, 'средняя кнопка'], [32, 'ластик']];
function diagEvent(e) {
  if (!panels.diag.open) return;
  const list = e.type === 'pointermove' && e.getCoalescedEvents ? e.getCoalescedEvents() : [], all = list.length ? list : [e];
  const s = diag.seen[e.pointerType] ??= { n: 0, contact: 0, p: new Set(), tilt: false, twist: false, tang: false, coalesced: 0, buttons: 0 };
  for (const q of all) {
    diag.times.push(q.timeStamp || e.timeStamp);
    diag.graph.push(q.pressure || 0);
    s.n++;
    if (e.buttons) { s.contact++; if (s.p.size < 64) s.p.add(q.pressure); }
    if (q.tiltX || q.tiltY) s.tilt = true;
    if (q.twist) s.twist = true;
    if (q.tangentialPressure) s.tang = true;
  }
  s.coalesced = Math.max(s.coalesced, list.length);
  s.buttons |= e.buttons;
  if (diag.graph.length > 400) diag.graph.splice(0, diag.graph.length - 400);
  diag.last = e;
  diag.at = performance.now();
  if (!diag.raf) diag.raf = requestAnimationFrame(() => { diag.raf = 0; panels.diag.refresh(); });
}
for (const t of ['pointerdown', 'pointermove', 'pointerup']) addEventListener(t, diagEvent, { capture: true, passive: true });

/* Вывод о параметре делается по полученным событиям, а не по обещаниям браузера. */
function diagSupport(type, s) {
  const enough = s.contact > 30, none = 'у этого устройства нет';
  if (type !== 'pen') return [['Нажим', none, 0], ['Наклон', none, 0], ['Вращение', none, 0], ['Боковое колесо', none, 0]];
  const wait = 'пока неизвестно, порисуйте', vals = [...s.p];
  const verdict = (ok, no) => (ok ? ['работает', 1] : enough ? [no, 0] : [wait, 2]);
  return [
    ['Нажим', ...verdict(s.p.size > 2, `не меняется, всегда ${pct(vals[0] || 0)}`)],
    ['Наклон', ...verdict(s.tilt, 'не передаётся')],
    ['Вращение', ...verdict(s.twist, 'не передаётся')],
    ['Боковое колесо', ...verdict(s.tang, 'не передаётся')],
  ];
}
definePanel('diag', 'Диагностика пера', 300, body => {
  const bar = el('i'), graph = el('canvas', { width: 284, height: 80, className: 'graph' }), g = graph.getContext('2d');
  const tilt = el('canvas', { width: 80, height: 80, className: 'tilt' }), t = tilt.getContext('2d');
  const rows = {}, dl = el('dl', { className: 'facts' }), sup = el('dl', { className: 'facts' });
  for (const k of ['Устройство', 'Нажим', 'Наклон X', 'Наклон Y', 'Вращение', 'Кнопки', 'Частота']) dl.append(el('dt', { textContent: k }), rows[k] = el('dd', { textContent: '—' }));
  body.append(el('div', { className: 'bigmeter' }, bar), graph, el('div', { className: 'row top' }, dl, tilt),
    el('h3', { textContent: 'Что передаёт устройство' }), sup);
  const names = { mouse: 'Мышь (Mouse)', pen: 'Перо (Pen)', touch: 'Палец (Touch)' };
  const deg = v => `${Math.round(v)}°`;
  let idle;
  const refresh = () => {
    const e = diag.last;
    sup.replaceChildren();
    const add = (k, v, state) => sup.append(el('dt', { textContent: k }), el('dd', { textContent: v, className: ['bad', 'good', ''][state] }));
    add('Промежуточные точки', 'getCoalescedEvents' in PointerEvent.prototype ? (diag.seen[e?.pointerType]?.coalesced > 1 ? 'приходят' : 'браузер умеет') : 'браузер не умеет', 'getCoalescedEvents' in PointerEvent.prototype ? 1 : 0);
    if (!e) { rows['Устройство'].textContent = 'проведите пером по холсту'; return; }
    const s = diag.seen[e.pointerType], list = diagSupport(e.pointerType, s), ok = Object.fromEntries(list.map(r => [r[0], r[2]]));
    const isPen = e.pointerType === 'pen', p = isPen ? e.pressure : 0;
    for (const r of list) add(...r);
    const tm = diag.times, end = tm[tm.length - 1];
    while (tm.length && tm[0] < end - 1000) tm.shift();
    const still = performance.now() - diag.at > 300;
    rows['Устройство'].textContent = names[e.pointerType] || e.pointerType || 'неизвестно';
    rows['Нажим'].textContent = isPen ? pct(p) : 'недоступен';
    rows['Наклон X'].textContent = ok['Наклон'] === 1 ? deg(e.tiltX) : 'недоступен';
    rows['Наклон Y'].textContent = ok['Наклон'] === 1 ? deg(e.tiltY) : 'недоступен';
    rows['Вращение'].textContent = ok['Вращение'] === 1 ? deg(e.twist) : 'недоступно';
    rows['Кнопки'].textContent = isPen ? PEN_BUTTONS.filter(b => e.buttons & b[0]).map(b => b[1]).join(', ') || 'не нажаты' : e.buttons ? `код ${e.buttons}` : 'не нажаты';
    rows['Частота'].textContent = still ? 'нет движения' : `${tm.length} в секунду`;
    clearTimeout(idle);
    if (!still) idle = setTimeout(() => panels.diag.refresh(), 400);
    bar.style.transform = `scaleX(${p})`;
    const W = graph.width, H = graph.height;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#484848'; g.lineWidth = 1;
    g.beginPath(); for (const y of [0.25, 0.5, 0.75]) { g.moveTo(0, H * y); g.lineTo(W, H * y); } g.stroke();
    if (isPen) {
      g.strokeStyle = '#f0c24b'; g.lineWidth = 1.5; g.beginPath();
      diag.graph.forEach((v, i) => g.lineTo(W - (diag.graph.length - i) * (W / 400), H - 2 - v * (H - 4)));
      g.stroke();
    } else { g.fillStyle = '#b4b4b4'; g.font = '12px system-ui'; g.fillText('График появится, когда будете рисовать пером', 8, H / 2 + 16); }
    t.clearRect(0, 0, 80, 80);
    t.strokeStyle = '#5c5c5c'; t.lineWidth = 1;
    t.beginPath(); t.arc(40, 40, 36, 0, 7); t.moveTo(40, 4); t.lineTo(40, 76); t.moveTo(4, 40); t.lineTo(76, 40); t.stroke();
    if (ok['Наклон'] === 1) {
      const x = 40 + (e.tiltX / 90) * 36, y = 40 + (e.tiltY / 90) * 36;
      t.strokeStyle = t.fillStyle = '#f0c24b'; t.lineWidth = 2;
      t.beginPath(); t.moveTo(40, 40); t.lineTo(x, y); t.stroke();
      t.beginPath(); t.arc(x, y, 4, 0, 7); t.fill();
    }
  };
  return { refresh, close() { clearTimeout(idle); Object.assign(diag, { last: null, times: [], graph: [], seen: {} }); } };
});

/* ---------- Версии ---------- */

definePanel('versions', 'Версии рисунка', 270, body => {
  const list = el('ul', { className: 'versions' });
  body.append(el('button', { className: 'btn primary', textContent: 'Сохранить текущую версию', onclick: saveVersion }), list);
  let urls = [];
  return {
    refresh() {
      for (const u of urls) URL.revokeObjectURL(u);
      urls = [];
      if (!doc.versions?.length) return list.replaceChildren(el('li', { className: 'hint', textContent: 'Сохраните версию, прежде чем пробовать что-то смелое. Потом её можно сравнить с текущим рисунком или вернуть целиком, со слоями.' }));
      list.replaceChildren(...[...doc.versions].reverse().map(v => {
        const src = URL.createObjectURL(v.flat);
        urls.push(src);
        return el('li', {}, el('img', { src, alt: '' }), el('div', { className: 'grow' }, el('span', { textContent: v.name }),
          el('div', { className: 'row' },
            el('button', { className: 'btn', textContent: 'Сравнить', onclick: () => openCompare(v) }),
            el('button', { className: 'btn', textContent: 'Вернуть', onclick: () => restoreVersion(v) }),
            iconButton('trash', 'Удалить версию', () => { doc.versions.splice(doc.versions.indexOf(v), 1); scheduleSave(); panelsChanged(); }))));
      }));
    },
  };
});

/* ---------- Запись процесса ----------
   Кадр снимается после каждого завершённого действия. Во время мазка запись ничего не делает. */

const REC_SIDE = 800, REC_MAX = 1500;
let frameWanted = false;
const wantFrame = () => { if (doc.rec?.on) { frameWanted = true; redraw(); } };
function captureFrame() {
  const p = doc, k = Math.min(1, REC_SIDE / Math.max(p.w, p.h));
  if (!p.rec.on) return;
  const c = el('canvas', { width: Math.max(1, Math.round(p.w * k)), height: Math.max(1, Math.round(p.h * k)) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(comp, 0, 0, c.width, c.height);
  const slot = { blob: null };
  // Место в очереди занимаем сразу: кодирование асинхронное, а порядок важен.
  (p.rec.queue ??= []).push(slot);
  const done = b => {
    slot.blob = b; slot.ready = true;
    while (p.rec.queue[0]?.ready) {
      const s = p.rec.queue.shift();
      if (!s.blob) continue;
      const n = p.rec.frames.push(s.blob) - 1;
      if (mayStore) store('readwrite', st => st.put(s.blob, frameKey(p, n))).catch(() => {});
    }
    if (p.rec.frames.length > REC_MAX) {
      p.rec.frames = p.rec.frames.filter((_, i) => i % 2 === 1 || i === 0);
      saveFrames(p);
    }
    panels.rec.refresh();
  };
  toBlob(c, 'image/webp', 0.92).then(done, () => done(null));
}
const frameKey = (p, n) => `f:${p.id}:${String(n).padStart(6, '0')}`;
const frameRange = p => IDBKeyRange.bound(`f:${p.id}:`, `f:${p.id}:~`);
function saveFrames(p) {
  if (!mayStore) return;
  store('readwrite', s => {
    const r = s.delete(frameRange(p));
    p.rec.frames.forEach((b, i) => s.put(b, frameKey(p, i)));
    return r;
  }).catch(() => toast('Запись процесса не поместилась в память браузера. Скачайте видео или проект.'));
}
async function loadFrames(p) {
  try { p.rec.frames = [...await store('readonly', s => s.getAll(frameRange(p))), ...p.rec.frames]; } catch { /* записи нет */ }
  panels.rec.refresh();
}

definePanel('rec', 'Запись процесса', 300, body => {
  const cv = el('canvas', { className: 'reccv', width: 284, height: 180 }), c = cv.getContext('2d');
  const info = el('p', { className: 'hint' }), recBtn = el('button', { className: 'btn primary grow' });
  const play = iconButton('play', 'Воспроизвести', () => (playing ? stop() : start()));
  const seek = el('input', { type: 'range', min: 0, max: 0, value: 0 });
  seek.setAttribute('aria-label', 'Кадр');
  const speed = el('select', {}, ...[4, 8, 15, 30].map(v => el('option', { value: v, textContent: `${v} действий в секунду` })));
  speed.value = 8;
  speed.setAttribute('aria-label', 'Скорость');
  const video = el('button', { className: 'btn', textContent: 'Скачать видео' });
  const wipe = el('button', { className: 'btn', textContent: 'Стереть запись' });
  const keep = el('input', { type: 'checkbox', checked: prefs.recSave, onchange: () => { prefs.recSave = keep.checked; savePrefs(); } });
  body.append(el('div', { className: 'row' }, recBtn), cv, el('div', { className: 'row' }, play, seek), speed, info,
    el('div', { className: 'row' }, video, wipe), el('label', { className: 'check' }, keep, ' Сохранять запись в файле проекта'));
  let playing = false, busy = false, at = 0, shown = null;
  const paint = async (i, ctx = c, W = cv.width, H = cv.height) => {
    const b = doc.rec.frames[i];
    if (!b) return ctx.clearRect(0, 0, W, H);
    const bmp = await createImageBitmap(b), k = Math.min(W / bmp.width, H / bmp.height), w = bmp.width * k, h = bmp.height * k;
    ctx.fillStyle = '#232323'; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = k < 2;
    ctx.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
    bmp.close();
  };
  const show = async i => { at = i; seek.value = i; await paint(i); };
  const stop = () => { playing = false; setIcon(play, 'play'); play.title = 'Воспроизвести'; };
  const start = async () => {
    const p = doc;
    if (!p.rec.frames.length) return;
    playing = true; setIcon(play, 'pause'); play.title = 'Пауза';
    if (at >= p.rec.frames.length - 1) at = -1;
    while (playing && doc === p && at < p.rec.frames.length - 1) {
      const t = performance.now();
      await show(at + 1);
      await new Promise(r => setTimeout(r, Math.max(0, 1000 / speed.value - (performance.now() - t))));
    }
    stop();
  };
  const type = window.MediaRecorder && ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  /* Таймлапс пишется в реальном времени: так устроен MediaRecorder. */
  const makeVideo = async () => {
    const p = doc, n = p.rec.frames.length, first = await createImageBitmap(p.rec.frames[n - 1]);
    const k = Math.max(1, Math.floor(1080 / Math.max(first.width, first.height)));
    const out = el('canvas', { width: Math.ceil((first.width * k) / 2) * 2, height: Math.ceil((first.height * k) / 2) * 2 }), x = out.getContext('2d');
    await paint(0, x, out.width, out.height);
    const mr = new MediaRecorder(out.captureStream(30), { mimeType: type, videoBitsPerSecond: 8e6 }), parts = [];
    mr.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    const ended = new Promise((ok, no) => { mr.onstop = ok; mr.onerror = no; });
    const t0 = performance.now(), gap = 1000 / speed.value;
    mr.start(500);
    for (let i = 0; i < n && busy; i++) {
      await paint(i, x, out.width, out.height);
      video.textContent = `Отменить, готово ${Math.round((i / n) * 100)}%`;
      await new Promise(r => setTimeout(r, Math.max(0, t0 + (i + 1) * gap - performance.now())));
    }
    if (busy) { await paint(n - 1, x, out.width, out.height); await new Promise(r => setTimeout(r, 1200)); }
    mr.stop();
    await ended;
    if (busy) download(new Blob(parts, { type: mr.mimeType }), `${fileName()}-timelapse.${type.includes('mp4') ? 'mp4' : 'webm'}`);
  };
  video.onclick = async () => {
    if (busy) { busy = false; return; }
    busy = true; stop();
    try { await makeVideo(); } catch { toast('Видео не получилось записать в этом браузере'); }
    busy = false;
    refresh();
  };
  wipe.onclick = () => {
    if (!confirm('Стереть запись процесса? Сам рисунок останется.')) return;
    doc.rec.frames = []; doc.rec.on = false; saveFrames(doc); refresh();
  };
  recBtn.onclick = () => { doc.rec.on = !doc.rec.on; if (doc.rec.on) wantFrame(); refresh(); };
  seek.oninput = () => { stop(); show(+seek.value); };
  const refresh = () => {
    if (!doc.rec) return;
    const n = doc.rec.frames.length;
    recBtn.textContent = doc.rec.on ? 'Остановить запись' : n ? 'Продолжить запись' : 'Начать запись';
    recBtn.classList.toggle('rec', doc.rec.on);
    seek.max = Math.max(0, n - 1);
    info.textContent = n ? `Кадров: ${n}. Видео займёт ${Math.max(1, Math.round(n / speed.value))} с.` : 'Каждое законченное действие станет кадром таймлапса.';
    play.disabled = seek.disabled = wipe.disabled = !n || busy;
    video.disabled = n < 2 || !type;
    if (!type) video.title = 'Этот браузер не умеет записывать видео';
    if (!busy) video.textContent = 'Скачать видео';
    if (!playing && !busy && (shown !== doc || at >= n - 2)) { shown = doc; show(Math.max(0, n - 1)); }
    $('recDot').hidden = !doc.rec.on;
  };
  speed.onchange = refresh;
  return { refresh, close: stop };
});

/* ---------- Референсы: картинки на столе рядом с холстом ---------- */

const refUrls = new WeakMap();
function refUrl(b) { let u = refUrls.get(b); if (!u) refUrls.set(b, u = URL.createObjectURL(b)); return u; }
async function addRef(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return toast('Не удалось прочитать картинку. Подойдут PNG, JPG, WebP и GIF.'); }
  const w = Math.min(280, bmp.width), n = doc.refs.length;
  structural(() => { doc.refs = [...doc.refs, { id: newId(), blob: file, x: 24 + n * 20, y: 24 + n * 20, w, op: 1 }]; });
  renderRefs();
}
/* Объекты в doc.refs не меняются на месте, поэтому история хранит их ссылками. */
function patchRef(id, patch) {
  structural(() => { doc.refs = doc.refs.flatMap(r => (r.id !== id ? [r] : patch ? [{ ...r, ...patch }] : [])); });
  renderRefs();
}
function renderRefs() {
  const box = $('refs'), old = new Map([...box.children].map(n => [n.dataset.id, n]));
  box.replaceChildren(...(doc.refs || []).map(r => {
    const n = old.get(r.id) || makeRef(r.id);
    n.querySelector('img').src = refUrl(r.blob);
    n.style.cssText = `left:${clamp(r.x, 40 - r.w, $('stage').clientWidth - 40)}px;top:${clamp(r.y, 0, $('stage').clientHeight - 40)}px;width:${r.w}px`;
    n.querySelector('img').style.opacity = r.op;
    n.querySelector('input').value = r.op * 100;
    return n;
  }));
}
function makeRef(id) {
  const img = el('img', { alt: 'Референс', draggable: false }), op = el('input', { type: 'range', min: 10, max: 100, title: 'Прозрачность' });
  op.setAttribute('aria-label', 'Прозрачность референса');
  const grip = el('i', { className: 'grip', title: 'Изменить размер' });
  const n = el('figure', {}, img, el('div', { className: 'refbar' }, op, iconButton('close', 'Убрать референс', () => patchRef(id, null))), grip);
  n.dataset.id = id;
  const cur = () => doc.refs.find(r => r.id === id);
  let next = null;
  const finish = () => { if (next) patchRef(id, next); next = null; };
  op.oninput = () => { img.style.opacity = op.value / 100; };
  op.onchange = () => patchRef(id, { op: op.value / 100 });
  draggable(n, img, e => {
    if (altDown || e.altKey || prefs.tool === 'pick') { pickRef(img, e); return null; }
    const { x, y } = cur();
    return (dx, dy) => { next = { x: x + dx, y: y + dy }; n.style.left = next.x + 'px'; n.style.top = next.y + 'px'; };
  }, finish);
  draggable(n, grip, () => { const { w } = cur(); return dx => { next = { w: clamp(w + dx, 60, 2000) }; n.style.width = next.w + 'px'; }; }, finish);
  return n;
}
function pickRef(img, e) {
  const r = img.getBoundingClientRect(), c = el('canvas', { width: 1, height: 1 }).getContext('2d');
  c.drawImage(img, -Math.floor(((e.clientX - r.left) / r.width) * img.naturalWidth), -Math.floor(((e.clientY - r.top) / r.height) * img.naturalHeight));
  const d = c.getImageData(0, 0, 1, 1).data;
  if (d[3]) setRgb([d[0], d[1], d[2]]);
}
