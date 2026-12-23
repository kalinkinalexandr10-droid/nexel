'use strict';
/* Проекты: вкладки, формат .nexel (раньше .nazhim), автосохранение, версии, импорт картинок. */

const FORMAT = 2;
const MAX_PROJECTS = 8;
let projects = []; // открытые; у ещё не загруженных есть только { id, name, stub: true }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function makeProject(w, h, layers, active, extra) {
  return {
    id: newId(), name: 'Рисунок', w, h, layers, active: clamp(active | 0, 0, layers.length - 1), space: 'srgb',
    multi: [], sel: null, editMask: false, guides: [], refs: [], versions: [], rec: { on: false, frames: [] },
    hist: new History(), cam: newCam(), touched: false, dirty: false, ...extra,
  };
}
function freeName() {
  let n = 1;
  while (projects.some(p => p.name === `Рисунок ${n}`)) n++;
  return `Рисунок ${n}`;
}
/* Делает проект активным. Всё состояние холста живёт в самом проекте. */
function activate(p) {
  action = null; owner = null; lastPoint = null;
  doc = p; cam = p.cam; workSpace = p.space;
  setupBuffers();
  if (!cam.z || cam.auto) fit(); else viewChanged();
  press($('flipBtn'), cam.flip);
  closeCompare();
  renderLayers(); renderTabs(); renderRefs(); renderPalette(); colorChanged();
  panelsChanged();
}
function addProject(p) {
  // Нетронутый чистый лист уступает место, а рисунок с работой остаётся на своей вкладке.
  const blank = projects.indexOf(doc);
  if (blank >= 0 && !doc.touched && !doc.versions.length) { forget(doc); projects.splice(blank, 1, p); } else projects.push(p);
  activate(p);
  scheduleSave();
}
const room = () => {
  if (projects.length < MAX_PROJECTS || !doc.touched) return true;
  toast(`Открыто уже ${MAX_PROJECTS} проектов. Закройте один из них.`);
  return false;
};
async function switchTo(p) {
  if (p === doc || action) return;
  settle();
  await autosave();
  if (p.stub) {
    try {
      const d = await store('readonly', s => s.get('p:' + p.id));
      const full = await loadData(d);
      full.id = p.id;
      projects.splice(projects.indexOf(p), 1, full);
      p = full;
      loadFrames(p);
    } catch { return toast('Этот проект не удалось прочитать из памяти браузера'); }
  }
  activate(p);
  saveIndex();
}
function closeProject(p) {
  if (action) return;
  if (p === doc) settle();
  if ((p.stub || p.touched) && !confirm(`Закрыть «${p.name}»? Он удалится из памяти браузера. Чтобы сохранить его, скачайте проект файлом.`)) return;
  const i = projects.indexOf(p);
  projects.splice(i, 1);
  forget(p);
  if (p !== doc) { renderTabs(); return saveIndex(); }
  const next = projects[Math.min(i, projects.length - 1)];
  if (next) switchTo(next); else newDoc(384, 256, true);
}
function forget(p) {
  store('readwrite', s => s.delete('p:' + p.id)).catch(() => {});
  store('readwrite', s => s.delete(IDBKeyRange.bound(`f:${p.id}:`, `f:${p.id}:~`))).catch(() => {});
}
function renderTabs() {
  $('tabs').hidden = projects.length < 2;
  $('tabs').replaceChildren(...projects.map(p => {
    const name = el('button', { textContent: p.name, title: 'Двойное нажатие, чтобы переименовать', onclick: () => switchTo(p) });
    name.setAttribute('aria-pressed', p === doc);
    name.ondblclick = () => renameProject();
    return el('div', { className: 'tab' + (p === doc ? ' cur' : '') }, name, iconButton('close', `Закрыть «${p.name}»`, () => closeProject(p)));
  }));
}
function renameProject() {
  const v = prompt('Название рисунка', doc.name)?.trim();
  if (!v) return;
  doc.name = v.slice(0, 60);
  renderTabs(); scheduleSave(); saveIndex();
}

/* ---------- Создание и размер ---------- */

function newDoc(w, h, white) {
  if (!room()) return;
  settle();
  workSpace = 'srgb';
  const layers = [];
  if (white) {
    const bg = makeLayer(w, h, 'Фон');
    bg.img.data.fill(255);
    flushLayer(bg);
    layers.push(bg);
  }
  layers.push(makeLayer(w, h, 'Слой 1'));
  addProject(makeProject(w, h, layers, layers.length - 1, { name: freeName() }));
}
function resizeDoc(w, h) {
  structural(() => {
    const dx = Math.round((w - doc.w) / 2), dy = Math.round((h - doc.h) / 2), bottom = doc.layers[0];
    // Белый фон должен закрывать и новые края.
    const white = bottom.img?.data.every(v => v === 255);
    const old = doc.layers, act = doc.active;
    doc.layers = cloneNodes(old, w, h, dx, dy);
    if (white) { doc.layers[0].img.data.fill(255); flushLayer(doc.layers[0]); }
    old.forEach((l, i) => { doc.layers[i].collapsed = l.collapsed; });
    Object.assign(doc, { w, h, active: act, sel: null, multi: [], guides: doc.guides.map(g => ({ v: g.v, pos: g.pos + (g.v ? dx : dy) })) });
    setupBuffers();
  });
  fit();
}
function setSpace(space) {
  if (space === doc.space) return;
  structural(() => {
    workSpace = space;
    const act = doc.active;
    doc.layers = cloneNodes(doc.layers);
    doc.active = act; doc.multi = []; doc.space = space;
    setupBuffers();
  });
  colorChanged(); renderPalette();
}

/* ---------- Формат ----------
   v1: { w, h, active, layers: [{ name, visible, opacity, blend, lock, png }] }
   v2 добавляет группы, маски, текст, направляющие, референсы, версии и запись.
   В файле картинки лежат в общем списке blobs, на них ссылаются { $b: номер }. */

const blobCache = new WeakMap();
const toBlob = (cv, type = 'image/png', q) => new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('toBlob'))), type, q));
async function layerBlob(l) {
  const c = blobCache.get(l);
  if (c?.ver === l.ver) return c.blob;
  const ver = l.ver, blob = await toBlob(l.cv);
  blobCache.set(l, { ver, blob });
  return blob;
}
async function serializeLayers(p) {
  // Структуру снимаем сразу: пока пишутся картинки, человек может рисовать дальше.
  const list = p.layers.map(l => ({ l, props: copyProps({}, l) }));
  const out = [];
  for (const { l, props } of list) {
    const { mask, parent, ...rest } = props;
    out.push({
      ...rest, kind: l.kind, id: l.id, parent, collapsed: !!l.collapsed,
      png: l.img ? await layerBlob(l) : null, mask: mask ? await layerBlob(mask) : null,
    });
  }
  return out;
}
async function serialize(p = doc) {
  const { w, h, active, space, name, guides, refs, versions } = p;
  return { app: 'nazhim', v: FORMAT, name, w, h, space, active, touched: p.touched, guides, refs, versions: [...versions], layers: await serializeLayers(p) };
}

const BLENDS = new Set([...$('lBlend').options].map(o => o.value));
const okSide = n => Number.isInteger(n) && n > 0 && n <= MAX_SIDE;
const num = (v, a, b, d) => (Number.isFinite(v) ? clamp(v, a, b) : d);
const dataUrl = s => { if (!/^data:image\/(png|webp|jpeg|gif);base64,/.test(s)) throw new Error('формат'); return fetch(s).then(r => r.blob()); };
const asBlob = v => (typeof v === 'string' ? dataUrl(v) : v instanceof Blob ? v : Promise.reject(new Error('формат')));

async function decodeInto(t, png, w, h) {
  const bmp = await createImageBitmap(await asBlob(png));
  t.ctx.clearRect(0, 0, w, h);
  t.ctx.drawImage(bmp, 0, 0);
  t.img = t.ctx.getImageData(0, 0, w, h);
  t.ver++;
}
async function loadLayers(list, w, h) {
  const ids = new Map(), out = [];
  for (const s of list) {
    const l = s.kind === 'group' ? makeGroup('') : makeLayer(w, h, '');
    if (l.img) await decodeInto(l, s.png, w, h);
    if (s.mask) { l.mask = makeMask(w, h); await decodeInto(l.mask, s.mask, w, h); }
    if (Number.isFinite(s.id)) ids.set(s.id, l.id);
    Object.assign(l, {
      name: String(s.name || 'Слой').slice(0, 40), visible: s.visible !== false, lock: !!s.lock, locked: !!s.locked, clip: !!s.clip,
      maskOn: s.maskOn !== false, opacity: num(s.opacity, 0, 1, 1), blend: BLENDS.has(s.blend) ? s.blend : 'source-over',
      label: s.label in LABELS ? s.label : '', parent: s.parent || 0, collapsed: !!s.collapsed, text: l.img ? cleanText(s.text) : null,
    });
    out.push(l);
  }
  for (const l of out) l.parent = ids.get(l.parent) || 0;
  if (!out.some(l => l.kind === 'layer')) throw new Error('формат');
  return normalize(out);
}
function cleanText(t) {
  if (!t || typeof t.s !== 'string') return null;
  return {
    s: t.s.slice(0, 5000), font: FONTS.includes(t.font) ? t.font : 'system-ui', size: num(t.size, 4, 400, 24), x: num(t.x, -1e4, 1e4, 0), y: num(t.y, -1e4, 1e4, 0),
    color: hexToRgb(t.color || '') ? t.color : '#000000', bold: !!t.bold, italic: !!t.italic, pixel: !!t.pixel,
    align: ['left', 'center', 'right'].includes(t.align) ? t.align : 'left',
  };
}
/* Читает проект любой версии. Возвращает готовый проект и ничего не меняет в открытом. */
async function loadData(d) {
  if (d?.app !== 'nazhim' || !okSide(d.w) || !okSide(d.h) || !Array.isArray(d.layers) || !d.layers.length) throw new Error('формат');
  if (d.v > FORMAT) throw new Error('новее');
  const keep = workSpace, space = d.space === 'display-p3' && canP3 ? 'display-p3' : 'srgb';
  try {
    workSpace = space;
    const p = makeProject(d.w, d.h, await loadLayers(d.layers, d.w, d.h), d.active, { space, touched: d.touched !== false });
    p.name = String(d.name || freeName()).slice(0, 60);
    p.guides = (d.guides || []).filter(g => Number.isFinite(g?.pos)).map(g => ({ v: !!g.v, pos: g.pos }));
    for (const r of d.refs || []) p.refs.push({ id: newId(), blob: await asBlob(r.blob), x: num(r.x, -4000, 8000, 20), y: num(r.y, -4000, 8000, 20), w: num(r.w, 40, 4000, 240), op: num(r.op, 0.1, 1, 1) });
    for (const v of d.versions || []) {
      if (!okSide(v?.state?.w) || !okSide(v.state.h)) continue;
      p.versions.push({ t: num(v.t, 0, 1e14, 0), name: String(v.name || 'Версия').slice(0, 60), flat: await asBlob(v.flat), state: v.state });
    }
    return p;
  } finally { workSpace = keep; }
}

/* ---------- Автосохранение в IndexedDB этого браузера ---------- */

let dbp;
function store(mode, fn) {
  dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open('nazhim', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp.then(db => new Promise((ok, no) => {
    const tx = db.transaction('kv', mode), rq = fn(tx.objectStore('kv'));
    tx.oncomplete = () => ok(rq.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  }));
}
let saveTimer, saving = null, saveFailed = false, ready = false;
let mayStore = true; // false во втором окне: два окна затирали бы рисунки друг друга
function scheduleSave() {
  if (!ready || !mayStore) return;
  doc.dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autosave, 1200);
}
async function autosave() {
  while (saving) await saving;
  const p = doc;
  if (!p.dirty || !mayStore) return;
  if (action || xf) { clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 600); return; }
  p.dirty = false;
  saving = (async () => {
    try {
      const d = await serialize(p);
      await store('readwrite', s => s.put(d, 'p:' + p.id));
      await saveIndex();
      saveFailed = false;
    } catch {
      p.dirty = true;
      if (!saveFailed) toast('Автосохранение не работает в этом браузере. Сохраняйте проект файлом: Ctrl+S.');
      saveFailed = true;
    }
  })();
  await saving;
  saving = null;
}
function saveIndex() {
  if (!mayStore || !ready) return;
  const index = { cur: doc.id, list: projects.map(p => ({ id: p.id, name: p.name })) };
  return store('readwrite', s => s.put(index, 'index'));
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { writePrefs(); autosave(); } });
addEventListener('beforeunload', e => { writePrefs(); if (mayStore ? doc.dirty || saving : doc.touched) e.preventDefault(); });

/* Восстанавливает прошлую работу, в том числе сохранённую первой версией сайта под ключом 'doc'. */
async function restoreSession() {
  const index = await store('readonly', s => s.get('index'));
  if (index?.list?.length) {
    projects = index.list.map(p => ({ id: String(p.id), name: String(p.name), stub: true }));
    const order = [...projects].sort((a, b) => (b.id === index.cur) - (a.id === index.cur));
    for (const p of order) {
      try {
        const full = await loadData(await store('readonly', s => s.get('p:' + p.id)));
        full.id = p.id;
        projects.splice(projects.indexOf(p), 1, full);
        activate(full);
        loadFrames(full);
        return;
      } catch { /* пробуем следующий проект, этот останется вкладкой */ }
    }
    projects = [];
    toast('Сохранённые рисунки не прочитались. Они остались в памяти браузера.');
    return;
  }
  const old = await store('readonly', s => s.get('doc'));
  if (!old) return;
  const p = await loadData(old);
  p.name = 'Рисунок 1';
  projects = [p];
  activate(p);
  // Старую запись убираем только после успешной записи новой.
  await store('readwrite', s => s.put({ ...old, name: p.name }, 'p:' + p.id));
  await store('readwrite', s => s.put({ cur: p.id, list: [{ id: p.id, name: p.name }] }, 'index'));
  await store('readwrite', s => s.delete('doc'));
}

/* ---------- Файлы ---------- */

function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const stamp = () => {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};
const readAsDataURL = b => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result); r.onerror = () => no(r.error);
  r.readAsDataURL(b);
});
/* Заменяет картинки внутри объекта ссылками. Одинаковые картинки (слои в версиях) пишутся один раз. */
async function pack(d) {
  const index = new Map();
  const walk = v => {
    if (v instanceof Blob) { if (!index.has(v)) index.set(v, index.size); return { $b: index.get(v) }; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const out = walk(d);
  out.blobs = [];
  for (const b of index.keys()) out.blobs.push(await readAsDataURL(b));
  return JSON.stringify(out);
}
async function unpack(text) {
  const d = JSON.parse(text);
  if (!d.blobs) return d;
  const blobs = await Promise.all(d.blobs.map(asBlob));
  const walk = v => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Number.isInteger(v.$b) ? blobs[v.$b] : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  delete d.blobs;
  return walk(d);
}
async function projectText() {
  settle();
  const d = await serialize();
  if (prefs.recSave && doc.rec.frames.length) d.frames = [...doc.rec.frames];
  return pack(d);
}
const fileName = () => (doc.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'risunok');
async function saveProject() {
  if (action) return;
  try {
    download(new Blob([await projectText()], { type: 'application/json' }), `${fileName()}-${stamp()}.nexel`);
    toast('Проект сохранён файлом в загрузки');
  } catch { toast('Не удалось собрать файл: не хватило памяти. Попробуйте отключить запись процесса в файле.'); }
}
async function openProject(file) {
  if (!room()) return;
  try {
    const d = await unpack(await file.text()), p = await loadData(d);
    if (!d.name) p.name = file.name.replace(/\.\w+$/, '').slice(0, 60) || p.name;
    if (Array.isArray(d.frames)) p.rec.frames = d.frames.filter(b => b instanceof Blob);
    settle();
    addProject(p);
    saveFrames(p);
  } catch (e) {
    toast(e.message === 'новее' ? 'Проект создан в более новой версии Nexel. Обновите страницу и попробуйте снова.'
      : 'Файл не открылся. Нужен проект .nexel или .nazhim.');
  }
}
async function importImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return toast('Не удалось прочитать картинку. Подойдут PNG, JPG, WebP и GIF.'); }
  const k = Math.min(1, doc.w / bmp.width, doc.h / bmp.height);
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  structural(() => {
    const l = makeLayer(doc.w, doc.h, (file.name || 'Картинка').replace(/\.\w+$/, '').slice(0, 40));
    l.ctx.drawImage(bmp, Math.round((doc.w - w) / 2), Math.round((doc.h - h) / 2), w, h);
    l.img = l.ctx.getImageData(0, 0, doc.w, doc.h);
    insertLayer(l);
  });
}
function openFile(f) {
  if (/\.nbrush$/i.test(f.name)) return importBrushes(f);
  if (/\.(gpl|hex|pal|npal)$/i.test(f.name)) return importPalette(f);
  if (/\.(nexel|nazhim)$/i.test(f.name) || f.type === 'application/json') return openProject(f);
  return importImage(f);
}
function chooseFile(accept, fn) {
  const inp = $('fileInput');
  inp.accept = accept; inp.value = '';
  inp.onchange = () => { if (inp.files[0]) fn(inp.files[0]); };
  inp.click();
}
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !action) openFile(f); });

/* ---------- Версии и сравнение ---------- */

const MAX_VERSIONS = 20;
async function saveVersion() {
  settle();
  freshComposite();
  const p = doc, flat = await toBlob(comp), { w, h, space, active } = p;
  const state = { w, h, space, active, layers: await serializeLayers(p) };
  const time = new Date();
  p.versions.push({ t: +time, name: time.toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), flat, state });
  if (p.versions.length > MAX_VERSIONS) { p.versions.shift(); toast(`Хранится ${MAX_VERSIONS} последних версий, самая старая удалена`); }
  p.touched = true;
  scheduleSave();
  panelsChanged();
}
async function restoreVersion(v) {
  if (action) return;
  settle();
  const p = doc, keep = workSpace, { w, h, space, active } = v.state;
  let layers;
  try { workSpace = space === 'display-p3' && canP3 ? space : 'srgb'; layers = await loadLayers(v.state.layers, w, h); }
  catch { return toast('Эту версию не удалось прочитать'); } finally { workSpace = keep; }
  if (p !== doc) return;
  closeCompare();
  structural(() => {
    Object.assign(doc, { w, h, space: space === 'display-p3' && canP3 ? space : 'srgb', layers, active: clamp(active | 0, 0, layers.length - 1), multi: [], sel: null, editMask: false });
    workSpace = doc.space;
    setupBuffers();
  });
  fit(); colorChanged(); renderPalette();
  toast('Версия возвращена. Отмена вернёт то, что было.');
}
let cmp = null; // { bmp, at: 0..1, v }
async function openCompare(v) {
  settle();
  cmp = { bmp: await createImageBitmap(v.flat), at: 0.5, v };
  $('cmpBar').hidden = false;
  $('cmpName').textContent = `Слева: ${v.name}. Справа: сейчас.`;
  redraw();
}
function closeCompare() { cmp = null; $('cmpBar').hidden = true; redraw(); }
function drawCompare(c, o, W, H) {
  if (!cmp) return;
  const x = W * cmp.at;
  c.save();
  c.beginPath(); c.rect(o.x, o.y, x, H); c.clip();
  c.fillStyle = checker; c.fillRect(o.x, o.y, W, H);
  c.drawImage(cmp.bmp, o.x, o.y, cmp.bmp.width * cam.z, cmp.bmp.height * cam.z);
  c.restore();
  c.fillStyle = '#f0c24b'; c.fillRect(o.x + x - dpr, o.y, 2 * dpr, H);
}
function compareAction(e) {
  const move = ev => { cmp.at = clamp(toDoc(ev.clientX, ev.clientY).x / doc.w, 0, 1); redraw(); };
  move(e);
  return { move(ev) { if (cmp) move(ev); }, up() {}, cancel() {} };
}
