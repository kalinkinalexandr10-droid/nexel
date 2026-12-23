'use strict';
/* Страница стены. */
const $ = id => document.getElementById(id);

const date = d => new Date(d + 'T12:00:00').toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' });
/* Маленькие рисунки увеличиваются чёткими пикселями, большие сглаживаются. */
function picture(img, p) {
  img.src = p.src; img.width = p.w; img.height = p.h;
  img.alt = `${p.title}, автор ${p.author}`;
  img.classList.toggle('pixel', Math.max(p.w, p.h) <= 640);
}
function frame(p) {
  const btn = document.createElement('button'), img = new Image(), cap = document.createElement('span'), t = document.createElement('strong'), a = document.createElement('span');
  btn.className = 'art';
  btn.style.setProperty('--k', Math.min(3, Math.max(0.4, p.w / p.h)));
  img.loading = 'lazy';
  picture(img, p);
  t.textContent = p.title; a.textContent = p.author; a.className = 'hint';
  cap.className = 'cap'; cap.append(t, a);
  btn.append(img, cap);
  btn.onclick = () => { show(shown.indexOf(p)); $('big').showModal(); };
  return btn;
}

const shown = []; // всё, что уже висит на странице, по порядку
let current = 0;
function show(i) {
  const p = shown[i];
  if (!p) return;
  current = i;
  picture($('bigImg'), p);
  $('bigImg').style.width = `min(100vw - 56px, ${p.w * Math.max(1, Math.floor(1100 / p.w))}px, calc((100dvh - var(--rest)) * ${p.w / p.h}))`;
  $('bigTitle').textContent = p.title; $('bigAuthor').textContent = `${p.author}, ${date(p.date)}`;
  $('bigSave').href = p.src;
  $('bigSave').download = `${p.title} - ${p.author}`.replace(/[\\/:*?"<>|]/g, '_') + (p.name.endsWith('.webp') ? '.webp' : '.png');
  $('prev').disabled = !shown[i - 1]; $('next').disabled = !shown[i + 1];
}
$('prev').onclick = () => show(current - 1);
$('next').onclick = () => show(current + 1);
$('big').onkeydown = e => {
  if (e.key === 'ArrowLeft') show(current - 1);
  if (e.key === 'ArrowRight') show(current + 1);
};
$('big').onclick = e => { if (e.target === $('big')) $('big').close(); };

let page = 0;
async function load() {
  $('more').disabled = true;
  try {
    const r = await fetch(`/api/wall?page=${page}`);
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    shown.push(...d.items);
    $('wall').append(...d.items.map(frame));
    page++;
    $('count').textContent = d.total ? `картин: ${d.total}` : '';
    $('note').textContent = d.total ? '' : 'Здесь пока пусто. Ваш рисунок может стать первым.';
    $('more').hidden = !d.more;
  } catch {
    $('note').textContent = 'Стена сейчас не открывается. Обновите страницу чуть позже.';
  }
  $('more').disabled = false;
}
$('more').onclick = load;
load();
