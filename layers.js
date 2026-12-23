'use strict';
/* Слои: дерево, сборка изображения, операции, список на панели, история.
   doc.layers — плоский список снизу вверх. Группа стоит сразу над своими слоями. */

const kidsOf = id => doc.layers.filter(l => l.parent === id);
const groupOf = l => (l?.parent ? doc.layers.find(g => g.id === l.parent) : null);

/* ---------- Сборка изображения ----------
   Промежуточные холсты берутся из стопки, чтобы не создавать их каждый кадр. */

const scratch = [];
let scratchTop = 0;
function takeBuf(r) {
  let b = scratch[scratchTop];
  if (!b || b.cv.width !== doc.w || b.cv.height !== doc.h || b.space !== workSpace)
    b = scratch[scratchTop] = { ...makeCanvas(doc.w, doc.h), space: workSpace };
  scratchTop++;
  b.ctx.globalAlpha = 1; b.ctx.globalCompositeOperation = 'source-over';
  b.ctx.clearRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
  return b;
}
function lay(ctx, cv, r, alpha = 1, op = 'source-over') {
  const w = r.x1 - r.x0, h = r.y1 - r.y0;
  ctx.globalAlpha = alpha; ctx.globalCompositeOperation = op;
  // destination-in стирает всё вне рисуемой области, поэтому ограничиваем его прямоугольником.
  if (op === 'destination-in') { ctx.save(); ctx.beginPath(); ctx.rect(r.x0, r.y0, w, h); ctx.clip(); }
  ctx.drawImage(cv, r.x0, r.y0, w, h, r.x0, r.y0, w, h);
  if (op === 'destination-in') ctx.restore();
}
/* Картинка слоя или группы вместе с маской, но без своей прозрачности и режима. */
function nodeImage(n, r) {
  const masked = n.mask && n.maskOn;
  if (n.kind !== 'group' && !masked) return n.cv;
  const b = takeBuf(r);
  if (n.kind === 'group') composeList(b.ctx, kidsOf(n.id), r); else lay(b.ctx, n.cv, r);
  if (masked) lay(b.ctx, n.mask.cv, r, 1, 'destination-in');
  return b.cv;
}
function composeList(ctx, list, r) {
  for (let i = 0; i < list.length; i++) {
    const n = list[i], clips = [];
    while (list[i + 1]?.clip) clips.push(list[++i]);
    if (!n.visible || !n.opacity) continue;
    const top = scratchTop, shown = clips.filter(c => c.visible && c.opacity);
    let img = nodeImage(n, r);
    if (shown.length) {
      const b = takeBuf(r);
      lay(b.ctx, img, r);
      for (const c of shown) {
        const t = scratchTop, ci = nodeImage(c, r);
        if (c.blend === 'source-over') lay(b.ctx, ci, r, c.opacity, 'source-atop');
        else {
          const m = takeBuf(r);
          lay(m.ctx, ci, r); lay(m.ctx, img, r, 1, 'destination-in');
          lay(b.ctx, m.cv, r, c.opacity, c.blend);
        }
        scratchTop = t;
      }
      img = b.cv;
    }
    lay(ctx, img, r, n.opacity, n.blend);
    scratchTop = top;
  }
}

/* ---------- Структура и история ---------- */

/* Собирает плоский список так, чтобы слои групп лежали сразу под своей группой. */
function normalize(list) {
  const ids = new Set(list.filter(l => l.kind === 'group').map(l => l.id)), out = [];
  for (const l of list) if (l.parent && (!ids.has(l.parent) || l.kind === 'group')) l.parent = 0;
  for (const l of list) {
    if (l.parent) continue;
    if (l.kind === 'group') out.push(...list.filter(k => k.parent === l.id));
    out.push(l);
  }
  return out;
}
function setLayers(list, activeNode) {
  doc.layers = normalize(list);
  doc.active = Math.max(0, doc.layers.indexOf(activeNode));
  doc.multi = [];
}

function snapshot() {
  const { w, h, active, sel, guides, refs, space } = doc;
  return { w, h, active, sel, guides, refs, space, layers: doc.layers.map(ref => ({ ref, props: copyProps({}, ref) })) };
}
function restore(s) {
  const rebuilt = s.w !== doc.w || s.h !== doc.h || s.space !== doc.space, resized = s.w !== doc.w || s.h !== doc.h;
  const { w, h, active, sel, guides, refs, space } = s;
  Object.assign(doc, { w, h, active, sel, guides, refs, space, multi: [] });
  doc.layers = s.layers.map(({ ref, props }) => copyProps(ref, props));
  if (!layer().mask) doc.editMask = false;
  if (rebuilt) { workSpace = doc.space; setupBuffers(); colorChanged(); renderPalette(); }
  if (resized) fit();
  redrawAll();
  renderRefs();
}
function nodeBytes(l) { return l.img ? l.img.data.length * 2 : 0; }
function commitStructure(before) {
  const after = snapshot(), refs = s => new Set(s.layers.flatMap(l => [l.ref, l.props.mask || l.ref]));
  const a = refs(before), b = refs(after);
  let bytes = 500 + (before.sel !== after.sel ? doc.w * doc.h : 0);
  for (const l of new Set([...a, ...b])) if (!a.has(l) || !b.has(l)) bytes += nodeBytes(l);
  doc.hist.push({ bytes, undo: () => restore(before), redo: () => restore(after) });
  redrawAll();
  changed();
}
function structural(fn) {
  if (action) return;
  settle();
  const before = snapshot();
  fn();
  commitStructure(before);
}

let uiTimer;
function changed() {
  doc.touched = true;
  syncHistory();
  wantFrame();
  // Миниатюры не нужны в тот же кадр, когда человек уже начинает следующий мазок.
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => { if (!$('layers').querySelector('input, .drag')) renderLayers(); }, 60);
  scheduleSave();
}
function syncHistory() {
  $('undoBtn').disabled = !doc.hist.done.length;
  $('redoBtn').disabled = !doc.hist.undone.length;
  $('selBar').hidden = !doc.sel;
}
function undo() {
  if (action) return;
  if (xf) return cancelXf();
  if (tx) endText();
  if (doc.hist.undo()) changed();
}
function redo() { if (!action && !xf && !tx && doc.hist.redo()) changed(); }
$('undoBtn').onclick = undo;
$('redoBtn').onclick = redo;

/* ---------- Операции ---------- */

/* Выбранные узлы в порядке списка. Активный всегда среди них. */
function selected() {
  const m = doc.layers.filter(l => doc.multi.includes(l));
  return m.includes(layer()) ? m : [layer()];
}
function withKids(nodes) {
  const set = new Set(nodes);
  for (const n of nodes) if (n.kind === 'group') for (const k of kidsOf(n.id)) set.add(k);
  return doc.layers.filter(l => set.has(l));
}
function nextName(word = 'Слой') {
  let n = 1;
  while (doc.layers.some(l => l.name === `${word} ${n}`)) n++;
  return `${word} ${n}`;
}
/* Новый слой встаёт над активным и в ту же группу. */
function insertLayer(l) {
  const at = doc.active, cur = layer(), list = [...doc.layers];
  l.parent = cur.kind === 'group' ? 0 : cur.parent;
  list.splice(at + 1, 0, l);
  setLayers(list, l);
}
/* Копия слоёв в рисунок w×h (для вставки в другой проект) со сдвигом. */
function cloneNodes(nodes, w = doc.w, h = doc.h, dx = 0, dy = 0) {
  const ids = new Map();
  const copyPix = (to, from, fillEdge) => {
    if (fillEdge) { to.ctx.fillStyle = '#000'; to.ctx.fillRect(0, 0, w, h); to.ctx.clearRect(dx, dy, from.cv.width, from.cv.height); }
    to.ctx.drawImage(from.cv, dx, dy);
    if (!dx && !dy && from.img.width === w && from.img.height === h && from.img.colorSpace === to.img.colorSpace) { to.img.data.set(from.img.data); flushLayer(to); }
    else to.img = to.ctx.getImageData(0, 0, w, h);
    to.ver++;
  };
  const out = nodes.map(s => {
    const n = copyProps(s.kind === 'group' ? makeGroup('') : makeLayer(w, h, ''), s);
    ids.set(s.id, n.id);
    if (s.img) copyPix(n, s);
    if (s.mask) { n.mask = { isMask: true, img: makeImage(w, h), ...makeCanvas(w, h), ver: 0 }; copyPix(n.mask, s.mask, true); }
    if (n.text && (dx || dy)) n.text = { ...n.text, x: n.text.x + dx, y: n.text.y + dy };
    return n;
  });
  for (const n of out) n.parent = ids.get(n.parent) || n.parent;
  return out;
}
const lockedNow = nodes => {
  const l = nodes.find(n => n.locked || groupOf(n)?.locked);
  if (l) toast(`Слой «${l.name}» заблокирован. Снимите блокировку в меню слоя.`);
  return !!l;
};
/* Рисует узлы в новый слой как они выглядят. */
function flatten(nodes, name) {
  const l = makeLayer(doc.w, doc.h, name);
  composeList(l.ctx, nodes, fullRect());
  l.ctx.globalAlpha = 1; l.ctx.globalCompositeOperation = 'source-over';
  l.img = l.ctx.getImageData(0, 0, doc.w, doc.h);
  return l;
}
function replaceNodes(old, l) {
  const gone = new Set(withKids(old)), list = doc.layers.flatMap(n => (n === old[old.length - 1] ? [l] : gone.has(n) ? [] : [n]));
  l.parent = old[0].parent;
  setLayers(list, l);
}

const layerOps = {
  add: () => structural(() => insertLayer(makeLayer(doc.w, doc.h, nextName()))),
  dup: () => {
    // С выделением копируется только выделенное.
    if (doc.sel) { copySelection(false); if (clip?.kind === 'px') pasteClip(); return; }
    structural(() => {
      const src = withKids(selected()), copies = cloneNodes(src), at = doc.layers.indexOf(src[src.length - 1]);
      const tops = new Set(selected());
      src.forEach((s, i) => { if (tops.has(s)) copies[i].name = `${s.name} копия`.slice(0, 40); });
      const list = [...doc.layers];
      list.splice(at + 1, 0, ...copies);
      setLayers(list, copies[copies.length - 1]);
    });
  },
  del: () => {
    const gone = withKids(selected()), rest = doc.layers.filter(l => !gone.includes(l));
    if (lockedNow(gone)) return;
    if (!rest.some(l => l.kind === 'layer')) return toast('Последний слой удалить нельзя. Его можно очистить клавишей Delete.');
    structural(() => {
      const below = rest.filter(l => doc.layers.indexOf(l) < doc.layers.indexOf(gone[0])).pop() || rest[0];
      doc.editMask = false;
      setLayers(rest, below);
    });
  },
  shift: d => {
    const l = layer(), sib = kidsOf(l.parent), to = sib[sib.indexOf(l) + d], group = groupOf(l);
    if (!to && !group) return;
    structural(() => {
      const list = [...doc.layers];
      if (to) { const a = list.indexOf(l), b = list.indexOf(to); list[a] = to; list[b] = l; }
      else { // край группы: слой выходит наружу
        l.parent = 0;
        list.splice(list.indexOf(l), 1);
        const g = list.indexOf(group);
        list.splice(d > 0 ? g + 1 : g - kidsOf(group.id).length, 0, l);
      }
      setLayers(list, l);
    });
  },
  merge: () => {
    const l = layer(), many = selected();
    if (many.length > 1) {
      if (lockedNow(withKids(many))) return;
      if (many.some(n => n.parent !== many[0].parent)) return toast('Объединить можно слои из одной группы');
      return structural(() => replaceNodes(many, flatten(many, many[many.length - 1].name)));
    }
    if (l.kind === 'group') {
      if (lockedNow(withKids([l]))) return;
      return structural(() => {
        const n = flatten(kidsOf(l.id), l.name);
        copyProps(n, { ...l, text: null });
        replaceNodes([l], n);
      });
    }
    const sib = kidsOf(l.parent), low = sib[sib.indexOf(l) - 1];
    if (!low) return toast('Ниже нет слоя, с которым можно объединить');
    if (low.kind === 'group') return toast('Ниже лежит группа. Сначала объедините её в один слой.');
    if (lockedNow([l, low])) return;
    structural(() => {
      // Режим нижнего слоя сохраняется у результата, поэтому сводим его как обычный.
      const { blend, clip: clipped } = low;
      low.blend = 'source-over'; low.clip = false;
      const n = flatten([low, l], low.name);
      Object.assign(low, { blend, clip: clipped });
      Object.assign(n, { blend, clip: clipped, label: low.label });
      replaceNodes([low, l], n);
    });
  },
  clear: () => {
    if (action) return;
    settle();
    if (!canDraw()) return;
    const t = target();
    base.set(t.img.data);
    if (doc.sel) eraseSel(t.img.data, doc.sel); else t.img.data.fill(0);
    flushLayer(t); redrawAll();
    commitPixels(t, doc.sel ? doc.sel.rect : fullRect());
  },
  group: () => {
    const tops = selected().filter(l => l.kind !== 'group');
    structural(() => {
      const g = makeGroup(nextName('Группа')), list = [...doc.layers];
      const at = tops.length ? list.indexOf(tops[tops.length - 1]) : doc.active;
      const outer = groupOf(list[at]);
      list.splice(outer ? list.indexOf(outer) + 1 : at + 1, 0, g);
      for (const l of tops) l.parent = g.id;
      setLayers(list, g);
    });
  },
  ungroup: () => {
    const g = layer();
    if (g.kind !== 'group') return toast('Выберите группу');
    structural(() => {
      const kids = kidsOf(g.id);
      for (const k of kids) k.parent = 0;
      setLayers(doc.layers.filter(l => l !== g), kids[kids.length - 1] || doc.layers.find(l => l !== g));
    });
  },
  /* Переключает свойство у всех выбранных по образцу активного. */
  toggle: k => structural(() => { const v = !layer()[k]; for (const l of selected()) l[k] = v; }),
  clip: () => {
    const l = layer();
    if (!l.clip && kidsOf(l.parent)[0] === l) return toast('Ниже нет слоя, который задаст границы');
    layerOps.toggle('clip');
  },
  label: c => structural(() => { for (const l of selected()) l.label = c; }),
  raster: () => { if (layer().text) structural(() => { layer().text = null; }); },
  maskAdd: () => {
    if (layer().mask) return;
    structural(() => { layer().mask = makeMask(doc.w, doc.h, selMask()); layer().maskOn = true; doc.sel = null; });
    doc.editMask = true;
    renderLayers();
    toast('Маска добавлена. Кисть показывает слой, ластик скрывает.');
  },
  maskDel: () => { if (layer().mask) { doc.editMask = false; structural(() => { layer().mask = null; }); } },
  maskInvert: () => {
    settle();
    const m = layer().mask;
    if (!m || action) return;
    base.set(m.img.data);
    for (let i = 3; i < base.length; i += 4) m.img.data[i] = 255 - base[i];
    flushLayer(m); redrawAll();
    commitPixels(m, fullRect());
  },
  maskApply: () => {
    const l = layer();
    if (!l.mask || !l.img) return toast('Применить маску можно только у слоя, не у группы');
    if (lockedNow([l])) return;
    settle();
    const snap = snapshot(), before = new Uint8ClampedArray(l.img.data), m = l.mask.img.data;
    for (let i = 3; i < before.length; i += 4) l.img.data[i] = (before[i] * m[i]) / 255;
    flushLayer(l);
    l.mask = null; l.text = null; doc.editMask = false;
    commitItems([{ t: l, before }], null, snap);
    redrawAll();
  },
};
$('lAdd').onclick = layerOps.add;
$('lDup').onclick = layerOps.dup;
$('lDel').onclick = layerOps.del;
$('lUp').onclick = () => layerOps.shift(1);
$('lDown').onclick = () => layerOps.shift(-1);
$('lMerge').onclick = layerOps.merge;
$('lGroup').onclick = layerOps.group;
$('lBlend').onchange = e => structural(() => { for (const l of selected()) l.blend = e.target.value; });

function copyLayers() {
  settle();
  const nodes = withKids(selected());
  // Копия, а не ссылка: исходник могут изменить до вставки.
  clip = { kind: 'layers', w: doc.w, h: doc.h, space: doc.space, nodes: cloneNodes(nodes) };
  const { cv, ctx } = makeCanvas(doc.w, doc.h);
  composeList(ctx, selected().filter(l => !selected().includes(groupOf(l))), fullRect());
  toSystemClipboard(cv);
  toast(nodes.length > 1 ? `Скопировано слоёв: ${nodes.length}. Их можно вставить в другой проект.` : 'Слой скопирован. Его можно вставить в другой проект.');
}
function pasteLayers() {
  if (clip?.kind !== 'layers') return toast('Сначала скопируйте слои');
  structural(() => {
    const copies = cloneNodes(clip.nodes, doc.w, doc.h, Math.round((doc.w - clip.w) / 2), Math.round((doc.h - clip.h) / 2));
    const ids = new Set(copies.map(c => c.id));
    for (const c of copies) if (!ids.has(c.parent)) c.parent = 0;
    const list = [...doc.layers], outer = groupOf(layer()) || layer();
    list.splice(list.indexOf(outer) + 1, 0, ...copies);
    setLayers(list, copies[copies.length - 1]);
  });
}

/* ---------- Список слоёв ---------- */

const LABELS = { '': 'Без метки', '#e05b5b': 'Красная', '#e8954a': 'Оранжевая', '#e6cf4f': 'Жёлтая', '#6dbb63': 'Зелёная', '#58a6dc': 'Синяя', '#a883d9': 'Фиолетовая' };
const thumbs = new Map();
function drawThumb(l) {
  let t = thumbs.get(l);
  if (!t) thumbs.set(l, t = { cv: el('canvas'), ver: -1 });
  if (t.ver !== l.ver || t.w !== doc.w || t.h !== doc.h) {
    const k = Math.min(1, 92 / doc.w, 72 / doc.h);
    t.cv.width = Math.max(1, Math.round(doc.w * k));
    t.cv.height = Math.max(1, Math.round(doc.h * k));
    t.cv.getContext('2d').drawImage(l.cv, 0, 0, t.cv.width, t.cv.height);
    Object.assign(t, { ver: l.ver, w: doc.w, h: doc.h });
  }
  return t.cv;
}
let multiMode = false; // выбор нескольких касанием, без клавиатуры
function selectLayer(l, e, mask) {
  if (action) return;
  settle();
  const add = e && (e.ctrlKey || e.metaKey || multiMode);
  if (e?.shiftKey) {
    const a = doc.active, b = doc.layers.indexOf(l);
    doc.multi = doc.layers.slice(Math.min(a, b), Math.max(a, b) + 1);
  } else if (add) {
    const cur = selected();
    doc.multi = cur.includes(l) && cur.length > 1 ? cur.filter(x => x !== l) : [...cur, l];
    if (!doc.multi.includes(l)) l = doc.multi[doc.multi.length - 1];
  } else doc.multi = [];
  doc.active = doc.layers.indexOf(l);
  doc.editMask = !!mask;
  renderLayers();
}
function renderLayers() {
  const alive = new Set(doc.layers.flatMap(l => [l, l.mask]));
  for (const l of thumbs.keys()) if (!alive.has(l)) thumbs.delete(l);
  const many = selected(), rows = [];
  for (const l of [...doc.layers].reverse()) {
    const g = groupOf(l), group = l.kind === 'group';
    if (g?.collapsed) continue;
    const eye = iconButton(l.visible ? 'eye' : 'eyeoff', l.visible ? 'Скрыть слой' : 'Показать слой',
      () => structural(() => { l.visible = !l.visible; }));
    const name = el('button', { className: 'name', textContent: l.name, title: 'Двойное нажатие, чтобы переименовать' });
    const li = el('li', { className: [many.includes(l) && 'sel', l === layer() && 'cur', (!l.visible || (g && !g.visible)) && 'hid', g && 'kid', l.clip && 'clipped'].filter(Boolean).join(' ') }, eye);
    li.node = l;
    if (l.clip) li.append(el('span', { className: 'mark', title: 'Обрезан по нижнему слою', innerHTML: `<svg viewBox="0 0 20 20">${ICONS.clip}</svg>` }));
    if (group) {
      const fold = iconButton(l.collapsed ? 'chevr' : 'chevd', l.collapsed ? 'Развернуть группу' : 'Свернуть группу',
        () => { l.collapsed = !l.collapsed; renderLayers(); scheduleSave(); });
      li.append(fold, el('span', { className: 'mark', innerHTML: `<svg viewBox="0 0 20 20">${ICONS.folder}</svg>` }));
    } else {
      const t = drawThumb(l);
      t.className = l === layer() && !inMask() && l.mask ? 'edit' : '';
      li.append(t);
    }
    if (l.mask) {
      const m = drawThumb(l.mask);
      m.className = 'mask' + (l === layer() && inMask() ? ' edit' : '') + (l.maskOn ? '' : ' offmask');
      m.title = 'Маска слоя: нажмите, чтобы рисовать на ней';
      li.append(m);
    }
    if (l.label) { const d = el('i', { className: 'label', title: 'Метка: ' + LABELS[l.label] }); d.style.background = l.label; li.append(d); }
    li.append(name);
    if (l.locked) li.append(iconButton('lock', 'Разблокировать слой', () => structural(() => { l.locked = false; })));
    else if (!group) {
      const a = iconButton('grid', l.lock ? 'Снять защиту прозрачности' : 'Защитить прозрачность: рисовать только по уже закрашенному',
        () => structural(() => { l.lock = !l.lock; }));
      a.classList.add('alpha'); press(a, l.lock);
      li.append(a);
    }
    name.setAttribute('aria-pressed', many.includes(l));
    name.ondblclick = () => rename(l, name);
    li.onclick = e => {
      if (e.target.closest('.ic, input')) return;
      const mask = !!e.target.closest('.mask');
      if (layer() !== l || mask !== inMask() || doc.multi.length || e.ctrlKey || e.metaKey || e.shiftKey || multiMode) selectLayer(l, e, mask);
    };
    li.onpointerdown = e => { if (!e.target.closest('.ic, input') && e.button === 0) dragLayer(e, li, l); };
    rows.push(li);
  }
  $('layers').replaceChildren(...rows);
  const l = layer(), sib = kidsOf(l.parent);
  $('lBlend').value = l.blend;
  refreshLayerOpacity();
  $('lUp').disabled = !l.parent && sib[sib.length - 1] === l;
  $('lDown').disabled = !l.parent && sib[0] === l;
  $('lMerge').disabled = many.length < 2 && l.kind !== 'group' && sib[0] === l;
  $('lMerge').title = many.length > 1 ? 'Объединить выбранные (Ctrl+E)' : l.kind === 'group' ? 'Объединить группу в один слой (Ctrl+E)' : 'Объединить с нижним (Ctrl+E)';
  $('maskNote').hidden = !inMask();
  syncHistory();
}
function rename(l, node) {
  const inp = el('input', { type: 'text', value: l.name, maxLength: 40 });
  inp.setAttribute('aria-label', 'Название слоя');
  let done = false;
  const finish = ok => {
    if (done) return;
    done = true;
    const v = inp.value.trim();
    if (ok && v && v !== l.name) structural(() => { l.name = v; }); else renderLayers();
  };
  inp.onblur = () => finish(true);
  inp.onkeydown = e => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
  node.replaceWith(inp);
  inp.focus(); inp.select();
}
/* Перетаскивание на pointer-событиях: HTML5 drag-and-drop с пером работает плохо. */
function dragLayer(e, li, l) {
  if (e.pointerType === 'touch') return; // пальцем список прокручивается, для порядка есть стрелки
  const y0 = e.clientY;
  let on = false, spot = null;
  const move = ev => {
    if (!on && Math.abs(ev.clientY - y0) < 7) return;
    on = true;
    li.classList.add('drag');
    const rows = [...$('layers').children];
    spot = { row: null, into: false };
    for (const r of rows) {
      const b = r.getBoundingClientRect(), k = (ev.clientY - b.top) / b.height;
      if (r.node.kind === 'group' && l.kind !== 'group' && k > 0.3 && k < 0.8) { spot = { row: r, into: true }; break; }
      if (k < 0.5) { spot = { row: r, into: false }; break; }
    }
    for (const r of rows) {
      r.classList.toggle('over', spot.row === r && !spot.into);
      r.classList.toggle('into', spot.row === r && spot.into);
      r.classList.toggle('over-end', !spot.row && r === rows[rows.length - 1]);
    }
  };
  const up = ev => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    if (!on) return;
    if (ev.type === 'pointerup' && spot) dropLayers(l, spot.row?.node, spot.into); else renderLayers();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}
/* Кладёт слой (или все выбранные) над узлом before либо внутрь группы before. */
function dropLayers(l, before, into) {
  const tops = selected().includes(l) ? selected() : [l], moved = withKids(tops);
  if (before && moved.includes(before)) return renderLayers();
  structural(() => {
    const vis = [...doc.layers].reverse().filter(n => !moved.includes(n)); // сверху вниз, как на экране
    const parent = into ? before.id : before ? before.parent : 0;
    const inner = new Set(tops.filter(n => n.kind === 'group').map(n => n.id));
    for (const n of moved) if (!inner.has(n.parent) && n.kind !== 'group') n.parent = parent;
    let at = before ? vis.indexOf(before) + (into ? 1 : 0) : vis.length;
    vis.splice(at, 0, ...[...moved].reverse());
    const act = layer();
    setLayers(vis.reverse(), act);
    doc.multi = tops.length > 1 ? tops : [];
  });
}
