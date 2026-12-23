'use strict';
/* Меню, окна, режимы интерфейса, клавиатура и запуск. */

/* Переключатель из нескольких кнопок. Возвращает функцию обновления. */
function segment(id, options, get, set) {
  const box = $(id);
  box.replaceChildren(...options.map(([v, text, title]) => {
    const b = el('button', { textContent: text, title: title || '', onclick: () => { set(v); refresh(); } });
    b.dataset.v = v;
    return b;
  }));
  const refresh = () => { for (const b of box.children) press(b, b.dataset.v === get()); };
  refresh();
  return refresh;
}
const setPref = k => v => { prefs[k] = v; savePrefs(); redraw(); };
function bindCheck(id, k) { $(id).checked = prefs[k]; $(id).onchange = e => setPref(k)(e.target.checked); }

/* ---------- Окна ---------- */

let sizeMode = 'new';
const PRESETS = [[32, 32], [64, 64], [128, 128], [256, 256], [384, 256], [512, 512], [1024, 768], [1920, 1080]];
$('presets').append(...PRESETS.map(([w, h]) =>
  el('button', { type: 'button', className: 'btn', textContent: `${w}×${h}`, onclick: () => { $('dW').value = w; $('dH').value = h; } })));
function openSize(mode) {
  sizeMode = mode;
  const isNew = mode === 'new';
  $('sizeTitle').textContent = isNew ? 'Новый рисунок' : 'Размер холста';
  $('sizeOk').textContent = isNew ? 'Создать' : 'Изменить';
  $('dBgRow').hidden = !isNew;
  $('sizeNote').textContent = !isNew ? 'Рисунок останется по центру и не растянется. Это можно отменить.'
    : doc.touched ? 'Откроется на новой вкладке, текущий рисунок останется.' : 'Маленький холст даёт крупные пиксели. До 2048 по каждой стороне.';
  $('dW').value = doc.w; $('dH').value = doc.h;
  $('sizeDlg').returnValue = '';
  $('sizeDlg').showModal();
}
$('sizeDlg').addEventListener('close', () => {
  if ($('sizeDlg').returnValue !== 'ok') return;
  const w = clamp(Math.round(+$('dW').value) || 1, 1, MAX_SIDE), h = clamp(Math.round(+$('dH').value) || 1, 1, MAX_SIDE);
  if (sizeMode === 'new') newDoc(w, h, $('dBg').checked);
  else if (w !== doc.w || h !== doc.h) resizeDoc(w, h);
});
function openExport() {
  settle();
  const opts = [1, 2, 3, 4, 6, 8, 10, 16, 20, 32].filter(k => k === 1 || Math.max(doc.w, doc.h) * k <= 8192);
  $('xScale').replaceChildren(...opts.map(k => el('option', { value: k, textContent: `×${k}, ${doc.w * k}×${doc.h * k}` })));
  $('xScale').value = opts.findLast(k => Math.max(doc.w, doc.h) * k <= 2048) || 1;
  $('exportDlg').returnValue = '';
  $('exportDlg').showModal();
}
$('exportBtn').onclick = openExport;
$('exportDlg').addEventListener('close', async () => {
  if ($('exportDlg').returnValue !== 'ok') return;
  const k = +$('xScale').value, { cv: c, ctx: x } = makeCanvas(doc.w * k, doc.h * k);
  composite(fullRect());
  x.imageSmoothingEnabled = false;
  x.drawImage(comp, 0, 0, c.width, c.height);
  try { download(await toBlob(c), `${fileName()}-${stamp()}.png`); } catch { toast('Не хватило памяти. Выберите увеличение поменьше.'); }
});

/* ---------- Стена ---------- */

const WALL_BYTES = 300 * 1024; // столько же принимает api/wall.js
const SHARE_NOTE = 'Регистрация не нужна. Картина появится на стене после проверки, её увидят и смогут скачать все посетители.';
function hasWall() {
  if (location.protocol.startsWith('http')) return true;
  toast('Стена работает только на опубликованном сайте');
  return false;
}
function openShare() {
  if (!hasWall()) return;
  settle();
  composite(fullRect());
  const k = Math.min(1, 640 / Math.max(doc.w, doc.h)), cv = $('sPreview');
  cv.width = Math.max(1, Math.round(doc.w * k)); cv.height = Math.max(1, Math.round(doc.h * k));
  cv.getContext('2d').drawImage(comp, 0, 0, cv.width, cv.height);
  $('sTitle').value = /^Рисунок \d+$/.test(doc.name) ? '' : doc.name;
  $('sAuthor').value = prefs.author || '';
  $('sNote').textContent = SHARE_NOTE;
  $('shareDlg').showModal();
}
/* PNG без потерь, а если он не влезает, WebP: чем больше рисунок, тем сильнее сжатие. */
async function wallFile() {
  composite(fullRect());
  const { cv, ctx: x } = makeCanvas(doc.w, doc.h);
  x.drawImage(comp, 0, 0);
  for (const [type, q] of [['image/png'], ['image/webp', 0.95], ['image/webp', 0.85], ['image/webp', 0.7], ['image/webp', 0.5]]) {
    const b = await toBlob(cv, type, q);
    if (b.type === type && b.size <= WALL_BYTES) return b;
  }
  return null;
}
async function openWall() {
  if (!hasWall()) return;
  settle();
  await autosave();
  location.href = 'wall.html';
}
$('shareBtn').onclick = openShare;
$('wallBtn').onclick = e => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  openWall();
};
$('sCancel').onclick = () => $('shareDlg').close();
$('shareDlg').querySelector('form').onsubmit = async e => {
  e.preventDefault();
  const title = $('sTitle').value.trim(), author = $('sAuthor').value.trim(), say = t => { $('sNote').textContent = t; };
  if (!title || !author) return say('Впишите название и автора');
  $('sSend').disabled = true;
  say('Отправляю…');
  try {
    const file = await wallFile();
    if (!file) return say('Рисунок слишком большой для стены. Уменьшите холст и попробуйте ещё раз.');
    const form = new FormData();
    form.append('title', title); form.append('author', author); form.append('file', file, 'art');
    const r = await fetch('/api/wall', { method: 'POST', headers: { 'x-nexel': '1' }, body: form });
    if (!r.ok) return say((await r.json().catch(() => ({}))).error || 'Стена сейчас не отвечает. Попробуйте позже.');
    prefs.author = author; savePrefs();
    $('shareDlg').close();
    toast('Картина отправлена. Она появится на стене после проверки.');
  } catch {
    say('Не получилось отправить. Проверьте интернет и попробуйте ещё раз.');
  } finally {
    $('sSend').disabled = false;
  }
};

/* ---------- Меню ---------- */

function menu(id, btn, attr, ops, onopen) {
  const m = $(id);
  m.addEventListener('click', e => {
    const op = e.target.closest(`[data-${attr}]`)?.dataset[attr];
    if (op) { m.hidePopover(); ops[op](); }
  });
  anchor(m, $(btn), onopen);
}
function anchor(m, btn, onopen) {
  m.addEventListener('beforetoggle', e => { if (e.newState === 'open') onopen?.(); });
  m.addEventListener('toggle', e => {
    if (e.newState !== 'open') return;
    const b = btn.getBoundingClientRect(), h = m.offsetHeight;
    m.style.top = clamp(b.bottom + 4, 6, Math.max(6, innerHeight - h - 6)) + 'px';
    m.style.left = clamp(b.left, 6, innerWidth - m.offsetWidth - 6) + 'px';
  });
}
menu('fileMenu', 'fileBtn', 'file', {
  new: () => openSize('new'), resize: () => openSize('resize'), save: saveProject, clear: layerOps.clear, rename: renameProject,
  open: () => chooseFile('.nexel,.nazhim,application/json', openProject), import: () => chooseFile('image/*', importImage),
  ref: () => chooseFile('image/*', addRef), share: openShare, wall: openWall,
});
menu('brushMenu', 'brushMenuBtn', 'brush', {
  test: () => panels.test.show(), export: () => exportBrushes([curBrush()], curBrush().name), exportAll: () => exportBrushes(brushes, 'Кисти'),
  import: () => chooseFile('.nbrush,application/json', importBrushes),
});
menu('palMenu', 'palMenuBtn', 'pal', {
  import: () => chooseFile('.gpl,.hex,.pal,.txt', importPalette), gpl: () => exportPalette('gpl'), hex: () => exportPalette('hex'),
  del: () => { delete prefs.palettes[prefs.pal.slice(2)]; prefs.pal = 'main'; renderPalSelect(); renderPalette(); savePrefs(); },
}, () => { $('palMenu').querySelector('[data-pal=del]').disabled = !prefs.pal.startsWith('u:'); });

const LAYER_MENU = {
  locked: () => layerOps.toggle('locked'), clip: layerOps.clip, raster: layerOps.raster, ungroup: layerOps.ungroup,
  maskAdd: layerOps.maskAdd, maskOn: () => layerOps.toggle('maskOn'), maskInvert: layerOps.maskInvert, maskApply: layerOps.maskApply, maskDel: layerOps.maskDel,
  copy: copyLayers, paste: pasteLayers, multi: () => { multiMode = !multiMode; toast(multiMode ? 'Нажимайте на слои, чтобы выбрать несколько' : 'Выбирается один слой'); },
};
menu('layerMenu', 'lMenuBtn', 'layer', LAYER_MENU, () => {
  const l = layer(), b = k => $('layerMenu').querySelector(`[data-layer=${k}]`), group = l.kind === 'group';
  b('locked').textContent = l.locked ? 'Разблокировать слой' : 'Заблокировать слой';
  b('clip').textContent = l.clip ? 'Не обрезать по нижнему слою' : 'Обрезать по нижнему слою';
  b('maskOn').textContent = l.maskOn ? 'Временно отключить маску' : 'Включить маску';
  b('multi').textContent = multiMode ? 'Выбирать один слой' : 'Выбирать несколько слоёв';
  b('raster').hidden = !l.text; b('ungroup').hidden = !group; b('maskAdd').hidden = !!l.mask;
  for (const k of ['maskOn', 'maskInvert', 'maskDel']) b(k).hidden = !l.mask;
  b('maskApply').hidden = !l.mask || group;
  b('paste').disabled = clip?.kind !== 'layers';
  $('labels').replaceChildren(...Object.entries(LABELS).map(([c, name]) => {
    const x = el('button', { title: name, onclick: () => { $('layerMenu').hidePopover(); layerOps.label(c); } });
    x.setAttribute('aria-label', name);
    if (c) x.style.background = c; else { setIcon(x, 'close'); x.className = 'ic'; }
    press(x, l.label === c);
    return x;
  }));
});

$('selBar').parentElement.addEventListener('click', onSelButton);
$('dock').addEventListener('click', onSelButton);
function onSelButton(e) {
  const op = e.target.closest('[data-sel]')?.dataset.sel;
  if (op) ({ ...selOps, copy: () => copySelection(false), cut: () => copySelection(true), clear: layerOps.clear, xf: () => setTool('transform') })[op]();
}
$('cmpClose').onclick = closeCompare;

/* ---------- Файлы кистей и палитр ---------- */

function exportBrushes(list, name) {
  const data = { app: 'nazhim-brushes', v: 1, brushes: list.map(({ id, ...b }) => b) };
  download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `${name.replace(/[\\/:*?"<>|]+/g, ' ')}.nbrush`);
}
async function importBrushes(file) {
  let d;
  try { d = JSON.parse(await file.text()); } catch { /* ниже */ }
  if (d?.app !== 'nazhim-brushes' || !Array.isArray(d.brushes) || !d.brushes.length) return toast('Это не файл кистей Nexel (.nbrush)');
  const add = d.brushes.slice(0, 200).map(b => ({ ...cleanBrush(b), id: newBrushId() }));
  brushes.push(...add);
  renderBrushes();
  selectBrush(add[0].id);
  $('brushes').lastChild.scrollIntoView({ block: 'nearest' });
  toast(add.length === 1 ? `Кисть «${add[0].name}» добавлена в конец списка` : `Добавлено кистей: ${add.length}`);
}
function parsePalette(text) {
  const out = [];
  const add = c => { if (c.every(v => v >= 0 && v <= 255)) { const h = rgbToHex(c); if (!out.includes(h)) out.push(h); } };
  for (const line of text.split(/\r?\n/)) {
    const hex = /^\s*(?:#|FF)?([0-9a-f]{6})\s*$/i.exec(line), dec = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(\s|$)/.exec(line);
    if (hex) add(hexToRgb(hex[1])); else if (dec) add(dec.slice(1, 4).map(Number));
  }
  return out.slice(0, 512);
}
async function importPalette(file) {
  const text = await file.text(), list = parsePalette(text);
  if (!list.length) return toast('В файле не нашлось цветов. Подойдут палитры .gpl, .hex и .pal.');
  const base = (/^Name:\s*(.+)$/m.exec(text)?.[1] || file.name.replace(/\.\w+$/, '')).trim().slice(0, 30) || 'Палитра';
  let name = base, n = 2;
  while (prefs.palettes[name]) name = `${base} ${n++}`;
  prefs.palettes[name] = list;
  prefs.pal = 'u:' + name;
  renderPalSelect(); renderPalette(); savePrefs();
  toast(`Палитра «${name}», цветов: ${list.length}`);
}
function exportPalette(kind) {
  const list = paletteColors(), name = $('palSel').selectedOptions[0].textContent;
  if (!list.length) return toast('В этой палитре пока нет цветов');
  const text = kind === 'hex' ? list.map(h => h.slice(1)).join('\n') + '\n'
    : `GIMP Palette\nName: ${name}\nColumns: 12\n#\n${list.map(h => hexToRgb(h).map(v => String(v).padStart(3)).join(' ') + '\t' + h).join('\n')}\n`;
  download(new Blob([text], { type: 'text/plain' }), `${name}.${kind}`);
}

/* ---------- Перо: отклик и профили планшетов ---------- */

anchor($('penMenu'), $('penBtn'));
function drawCurve() {
  const cv = $('curve'), c = cv.getContext('2d'), { width: w, height: h } = cv, m = 12;
  c.clearRect(0, 0, w, h);
  c.strokeStyle = '#484848'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(m, h - m); c.lineTo(w - m, m); c.stroke();
  c.strokeStyle = '#f0c24b'; c.lineWidth = 2;
  c.beginPath();
  for (let i = 0; i <= 60; i++) c.lineTo(m + ((w - 2 * m) * i) / 60, h - m - (h - 2 * m) * respond(i / 60));
  c.stroke();
}
const PROFILE_KEYS = ['gamma', 'floor', 'left', 'wheel'];
const profile = () => prefs.profiles.find(p => p.name === prefs.profile);
/* Правки настроек пера сразу попадают в выбранный профиль. */
function penPref(k, v) {
  prefs[k] = v;
  if (profile()) profile()[k] = v;
  drawCurve(); savePrefs();
}
const penRefresh = [
  slider($('penSliders'), {
    label: 'Отклик', min: -2, max: 2, fmt: v => (Math.abs(v) < 0.05 ? 'ровный' : `${v < 0 ? 'мягче' : 'жёстче'} ${Math.abs(v).toFixed(1)}`),
    get: () => prefs.gamma, set: v => penPref('gamma', v),
  }),
  slider($('penSliders'), { label: 'Не замечать слабее', min: 0, max: 0.4, fmt: pct, get: () => prefs.floor, set: v => penPref('floor', v) }),
];
function syncPen() {
  $('profSel').replaceChildren(el('option', { value: '', textContent: 'Без профиля' }), ...prefs.profiles.map(p => el('option', { value: p.name, textContent: p.name })));
  $('profSel').value = profile() ? prefs.profile : '';
  $('profDel').disabled = !profile();
  $('leftHand').checked = prefs.left; $('wheelSel').value = prefs.wheel;
  document.body.classList.toggle('left', prefs.left);
  for (const r of penRefresh) r();
  drawCurve();
}
$('profSel').onchange = e => {
  prefs.profile = e.target.value;
  if (profile()) for (const k of PROFILE_KEYS) prefs[k] = profile()[k];
  syncPen(); savePrefs();
};
$('profAdd').onclick = () => {
  const name = prompt('Название профиля, например модель планшета')?.trim().slice(0, 30);
  if (!name) return;
  prefs.profiles = [...prefs.profiles.filter(p => p.name !== name), Object.fromEntries([['name', name], ...PROFILE_KEYS.map(k => [k, prefs[k]])])];
  prefs.profile = name;
  syncPen(); savePrefs();
};
$('profDel').onclick = () => { prefs.profiles = prefs.profiles.filter(p => p !== profile()); prefs.profile = ''; syncPen(); savePrefs(); };
$('simMouse').checked = prefs.sim;
$('simMouse').onchange = e => { prefs.sim = e.target.checked; showPen({ pointerType: 'mouse' }); savePrefs(); };
$('leftHand').onchange = e => { penPref('left', e.target.checked); syncPen(); };

/* ---------- Вид и панели ---------- */

const PANEL_LIST = [['nav', 'Навигатор'], ['diag', 'Диагностика'], ['test', 'Проба кисти'], ['versions', 'Версии'], ['rec', 'Запись']];
$('panelBtns').append(...PANEL_LIST.map(([id, name]) => {
  const b = el('button', { className: 'btn', textContent: name, onclick: () => { panels[id].toggle(); syncView(); } });
  b.dataset.panel = id;
  return b;
}), el('button', { className: 'btn', textContent: 'Референс…', onclick: () => { $('viewMenu').hidePopover(); chooseFile('image/*', addRef); } }));
function syncView() {
  for (const b of document.querySelectorAll('[data-panel]')) press(b, panels[b.dataset.panel].open);
  for (const c of document.querySelectorAll('[data-view]')) c.checked = prefs[c.dataset.view];
  $('guidesClear').disabled = !doc.guides.length;
  $('spaceSel').value = doc.space; $('proofSel').value = prefs.proof;
  $('spaceSel').options[1].disabled = !canP3;
  $('spaceNote').textContent = !canP3 ? 'Этот браузер поддерживает только sRGB.'
    : `Профиль хранится в проекте и встраивается в PNG. ${screenP3 ? 'Ваш экран показывает широкий охват.' : 'Ваш экран показывает только sRGB, часть цветов P3 будет не видна.'}`;
}
anchor($('viewMenu'), $('viewBtn'), syncView);
for (const c of document.querySelectorAll('[data-view]')) c.onchange = () => setPref(c.dataset.view)(c.checked);
slider($('auxStep'), { label: 'Шаг сетки', min: 2, max: 128, steps: 126, fmt: v => `${v} px`, get: () => prefs.auxStep, set: v => { setPref('auxStep')(Math.round(v)); if (!prefs.aux) { setPref('aux')(true); syncView(); } } });
$('guidesClear').onclick = () => { structural(() => { doc.guides = []; }); syncView(); };
$('wheelSel').onchange = e => penPref('wheel', e.target.value);
$('spaceSel').onchange = e => { setSpace(e.target.value); syncView(); };
function applyProof() { view.style.filter = { grey: 'grayscale(1)', protan: 'url(#protan)', deutan: 'url(#deutan)', tritan: 'url(#tritan)' }[prefs.proof] || ''; }
$('proofSel').onchange = e => { prefs.proof = e.target.value; applyProof(); savePrefs(); };

function setMode(m) {
  prefs.mode = m;
  document.body.classList.toggle('advanced', adv());
  refreshMode?.(); redraw(); savePrefs();
}
var refreshMode = segment('modeSeg', [['simple', 'Простой'], ['adv', 'Продвинутый']], () => prefs.mode, setMode);

function toggleZen(on = !document.body.classList.contains('zen')) {
  document.body.classList.toggle('zen', on);
  if (on && !toggleZen.told) { toggleZen.told = true; toast('Чистый холст. Вернуть панели: Shift+F, Esc или кнопка в углу.'); }
}
$('zenBtn').onclick = () => { $('viewMenu').hidePopover(); toggleZen(true); };
$('zenExit').onclick = () => toggleZen(false);

/* ---------- Настройки новых инструментов ---------- */

segment('selSeg', [['new', 'Новое'], ['add', 'Добавить'], ['sub', 'Вычесть']], () => prefs.selMode, setPref('selMode'));
segment('gradSeg', [['linear', 'Линейный'], ['radial', 'Радиальный']], () => prefs.gradType, setPref('gradType'));
segment('gradToSeg', [['second', 'Во второй цвет'], ['clear', 'В прозрачность']], () => prefs.gradTo, setPref('gradTo'));
slider($('gradSliders'), { label: 'Сила', min: 0.01, max: 1, fmt: pct, get: () => prefs.gradOpacity, set: setPref('gradOpacity') });
bindCheck('gradDither', 'gradDither');
bindCheck('cloneAll', 'cloneAll');
bindCheck('xfRatio', 'xfRatio');
bindCheck('xfSmooth', 'xfSmooth');
$('xfSmooth').addEventListener('change', () => { if (xf) changeXf(xf.q); });
$('cloneSet').onclick = () => { armClone(!cloneArmed); if (cloneArmed) toast('Нажмите на холст там, откуда копировать'); };
segment('xfSeg', [['scale', 'Масштаб'], ['distort', 'Искажение']], () => xfMode, v => { xfMode = v; });
for (const b of document.querySelectorAll('[data-xf]')) b.onclick = () => { if (xf) xfOps[b.dataset.xf](); };

$('tFont').append(...FONTS.map(f => el('option', { value: f, textContent: f === 'system-ui' ? 'Системный' : f })));
const refreshTextSize = slider($('tSliders'), {
  label: 'Кегль', min: 6, max: 200, steps: 194, fmt: v => `${v} px`, get: () => prefs.text.size, set: v => editText({ size: Math.round(v) }),
});
const refreshAlign = segment('tAlign', [['left', 'Влево'], ['center', 'По центру'], ['right', 'Вправо']], () => prefs.text.align, v => editText({ align: v }));
function showTextPane() {
  const t = prefs.text;
  $('tText').disabled = !tx; $('tDone').disabled = !tx;
  $('tText').placeholder = tx ? 'Введите текст' : 'Сначала нажмите на холст';
  $('tFont').value = t.font; $('tPixel').checked = t.pixel;
  press($('tBold'), t.bold); press($('tItalic'), t.italic);
  refreshTextSize(); refreshAlign();
}
$('tText').oninput = e => editText({ s: e.target.value });
$('tText').onkeydown = e => { if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); settle(); } };
$('tFont').onchange = e => editText({ font: e.target.value });
$('tPixel').onchange = e => editText({ pixel: e.target.checked });
$('tBold').onclick = () => editText({ bold: !prefs.text.bold });
$('tItalic').onclick = () => editText({ italic: !prefs.text.italic });
$('tDone').onclick = settle;

/* ---------- Верхняя полоса ---------- */

function toggleSym(k, btn) { sym[k] = !sym[k]; press(btn, sym[k]); redraw(); }
$('symX').onclick = () => toggleSym('x', $('symX'));
$('symY').onclick = () => toggleSym('y', $('symY'));
function toggleGrid() { prefs.grid = !prefs.grid; press($('gridBtn'), prefs.grid); savePrefs(); redraw(); }
$('gridBtn').onclick = toggleGrid;
function toggleFlip() { if (action) return; cam.flip = !cam.flip; cam.x = -cam.x; press($('flipBtn'), cam.flip); redraw(); }
$('flipBtn').onclick = toggleFlip;
$('zoomIn').onclick = () => zoomStep(1);
$('zoomOut').onclick = () => zoomStep(-1);
$('zoomFit').onclick = fit;
function toggleDock() { document.body.classList.toggle(innerWidth <= 820 ? 'dock-open' : 'bare'); }
$('dockBtn').onclick = toggleDock;

const KEYS = [
  ['1 … 0', 'кисти по порядку'], ['[ и ]', 'размер кисти, также Shift + колесо'], ['S', 'быстро сменить кисть на ластик и обратно'],
  ['Правый клик, Q', 'быстрая палитра под курсором, удобно повесить на кнопку пера'],
  ['B, E, G, I', 'кисть, ластик, заливка, пипетка'], ['L, U, O', 'линия, прямоугольник, эллипс'],
  ['V, H', 'сдвиг слоя, рука'], ['R, A, T', 'выделение рамкой, лассо, трансформация *'], ['D, Y, C', 'градиент, текст, клонирование *'],
  ['Alt', 'временная пипетка'], ['Пробел', 'временная рука'], ['Z и движение', 'плавный масштаб'],
  ['Shift + нажатие', 'прямая от конца прошлого мазка'], ['X', 'поменять цвета местами'],
  ['Колесо, + и −', 'масштаб'], ['Home, Ctrl+0', 'вписать в экран'], ['M', 'отразить вид'],
  ['F, Shift+F', 'скрыть боковые панели, оставить только холст'], ['N, P', 'навигатор, диагностика пера *'],
  ['Ctrl+Z, Ctrl+Shift+Z', 'отменить, вернуть'], ['Ctrl+S', 'сохранить проект файлом'],
  ['Ctrl+A, D, Shift+I', 'выделить всё, снять, инвертировать *'], ['Ctrl+C, X, V', 'копировать, вырезать, вставить'],
  ['Ctrl+J, E, G', 'дублировать, объединить, сгруппировать слои'],
];
$('keys').append(...KEYS.flatMap(([k, d]) => [el('dt', { textContent: k }), el('dd', { textContent: d })]));
$('keys').after(el('p', { className: 'hint', textContent: '* Работает в продвинутом режиме.' }));
const openHelp = () => $('helpDlg').showModal();
$('helpBtn').onclick = openHelp;

/* ---------- Клавиатура: по физическим клавишам, раскладка не важна ---------- */

let mouseAt = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('pointermove', e => { mouseAt = { x: e.clientX, y: e.clientY }; });
const inAdv = fn => e => (adv() ? fn(e) : toast('Это есть в продвинутом режиме, переключатель вверху'));
const CTRL = {
  KeyZ: e => (e.shiftKey ? redo() : undo()), KeyY: redo, KeyS: saveProject, KeyE: layerOps.merge, KeyJ: layerOps.dup,
  KeyN: e => e.shiftKey && layerOps.add(), KeyC: () => copySelection(false), KeyX: () => doc.sel && copySelection(true),
  KeyA: inAdv(selOps.all), KeyD: selOps.none, KeyI: e => e.shiftKey && inAdv(selOps.invert)(e),
  KeyG: inAdv(e => (e.shiftKey ? layerOps.ungroup() : layerOps.group())), Digit0: fit, Numpad0: fit,
};
const PLAIN = {
  KeyX: swapColors, KeyM: toggleFlip, KeyQ: () => openQuick(mouseAt.x, mouseAt.y), KeyS: toggleEraser,
  KeyF: e => (e.shiftKey ? toggleZen() : toggleDock()), KeyN: inAdv(() => panels.nav.toggle()), KeyP: inAdv(() => panels.diag.toggle()),
  BracketLeft: () => bumpSize(-1), BracketRight: () => bumpSize(1),
  Equal: () => zoomStep(1), Minus: () => zoomStep(-1), NumpadAdd: () => zoomStep(1), NumpadSubtract: () => zoomStep(-1),
  Home: fit, Numpad0: fit, Delete: layerOps.clear, Slash: e => e.shiftKey && openHelp(),
  Enter: () => applyXf(),
};
for (const [id, , key, isAdv] of TOOLS) PLAIN['Key' + key] = isAdv ? inAdv(() => setTool(id)) : () => setTool(id);
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
addEventListener('keydown', e => {
  if (e.target.matches?.('input[type=text], input[type=number], textarea') || document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') {
    closeQuick();
    if (action) { const a = action; action = null; owner = null; a.cancel(); redraw(); }
    else if (xf) cancelXf();
    else if (cmp) closeCompare();
    else toggleZen(false);
    return;
  }
  if (e.key === 'Alt') { altDown = true; e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey) {
    const f = CTRL[e.code];
    if (f) { e.preventDefault(); if (!action) f(e); }
    return;
  }
  const focused = e.target.matches?.('button, summary, input, select');
  if (e.code === 'Space') {
    if (focused) return;
    e.preventDefault();
    if (!spaceDown) { spaceDown = true; updateCursor(); }
    return;
  }
  if (e.code === 'KeyZ') { zoomDown = true; return; }
  if (e.altKey || action || e.target.matches?.('select')) return;
  if (e.code === 'Enter' && focused) return;
  if (e.shiftKey && e.code === 'Digit3') return toggleGrid();
  const d = /^Digit(\d)$/.exec(e.code);
  if (d && !e.shiftKey) {
    const b = brushes[(+d[1] + 9) % 10];
    if (b) selectBrush(b.id);
    return;
  }
  const a = ARROWS[e.code];
  if (a) {
    if (focused || e.target.id === 'sv') return;
    const k = e.shiftKey ? 10 : 1;
    if (xf) changeXf(xf.q.map(p => ({ x: p.x + a[0] * k, y: p.y + a[1] * k })));
    else if (prefs.tool === 'move') nudge(a[0] * k, a[1] * k);
    return;
  }
  const f = PLAIN[e.code];
  if (f) { if (e.code !== 'Enter' || xf) e.preventDefault(); f(e); }
});
addEventListener('keyup', e => {
  if (e.key === 'Alt') { altDown = false; e.preventDefault(); }
  if (e.code === 'KeyZ') zoomDown = false;
  if (e.code === 'Space') { spaceDown = false; if (!action) updateCursor(); }
});
addEventListener('blur', () => { spaceDown = altDown = zoomDown = false; updateCursor(); });
// Нажатая пером кнопка не должна забирать пробел и буквы у холста.
document.addEventListener('click', e => { if (e.detail) e.target.closest?.('button')?.blur(); });
document.addEventListener('change', e => { if (e.target.matches('select, input[type=range], input[type=checkbox]')) e.target.blur(); });

/* ---------- Запуск ---------- */

/* Одно окно пишет в память браузера, второе работает без автосохранения, чтобы не затереть рисунки первого. */
function claimStorage() {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise(ok => {
    navigator.locks.request('nazhim', { ifAvailable: true }, lock => {
      ok(!!lock);
      return lock && new Promise(() => {}); // держим, пока окно открыто
    }).catch(() => ok(true));
  });
}

(async () => {
  document.body.classList.toggle('advanced', adv());
  press($('gridBtn'), prefs.grid);
  syncPen(); applyProof(); showTextPane();
  renderBrushes();
  toolChanged();
  setHsv(prefs.h, prefs.s, prefs.v);
  renderPalette(); renderPins();
  refreshFill();
  showPen({ pointerType: 'mouse' });
  resizeView();
  mayStore = await claimStorage();
  if (mayStore) {
    try { await restoreSession(); } catch { toast('Прошлый рисунок не прочитался. Он остался в памяти браузера.'); }
  }
  if (!doc.w) newDoc(384, 256, true);
  ready = true;
  if (mayStore) saveIndex();
  else toast('Nexel уже открыт в другом окне. Здесь автосохранения нет, сохраняйте проект файлом.');
  for (const [id] of PANEL_LIST) if (prefs.float[id]?.open) panels[id].show();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
