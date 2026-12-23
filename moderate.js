'use strict';
/* Проверка картин перед показом. Решения копятся и уходят одним запросом: так тратится одна запись, а не по одной на картину. */
const $ = id => document.getElementById(id);
const KEY = 'nexel-wall-pass', CHUNK = 60;
let pass = sessionStorage.getItem(KEY) || '', data = null, shownCount = 0;
const verdicts = new Map(); // имя → 'approve' | 'remove'

const token = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
async function api(body) {
  const r = await fetch('/api/wall?admin=1', {
    method: body ? 'POST' : 'GET', cache: 'no-store', body: body && JSON.stringify(body),
    headers: { authorization: `Bearer ${token(pass)}`, ...(body && { 'content-type': 'application/json' }) },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Сервер не ответил. Попробуйте ещё раз.'), { status: r.status });
  return d;
}
function sync() {
  const n = verdicts.size;
  $('apply').disabled = !n;
  $('apply').textContent = n ? `Применить: ${n}` : 'Применить';
}
function card(p, options) {
  const box = document.createElement('div'), img = new Image(), cap = document.createElement('span'), t = document.createElement('strong'), a = document.createElement('span'), row = document.createElement('div');
  box.className = 'art';
  box.style.setProperty('--k', Math.min(3, Math.max(0.7, p.w / p.h)));
  img.loading = 'lazy'; img.src = p.src; img.width = p.w; img.height = p.h; img.alt = p.title;
  img.classList.toggle('pixel', Math.max(p.w, p.h) <= 640);
  t.textContent = p.title; a.textContent = `${p.author}, ${p.w}×${p.h}`; a.className = 'hint';
  cap.className = 'cap'; cap.append(t, a);
  row.className = 'verdict';
  for (const [v, text] of options) {
    const b = document.createElement('button');
    b.className = v === 'remove' ? 'btn del' : 'btn'; b.textContent = text;
    b.setAttribute('aria-pressed', 'false');
    b.onclick = () => {
      if (verdicts.get(p.name) === v) verdicts.delete(p.name); else verdicts.set(p.name, v);
      const now = verdicts.get(p.name);
      [...row.children].forEach((x, i) => x.setAttribute('aria-pressed', options[i][0] === now));
      box.classList.toggle('del', now === 'remove');
      sync();
    };
    row.append(b);
  }
  box.append(img, cap, row);
  return box;
}
function moreShown() {
  const part = data.shown.slice(shownCount, shownCount + CHUNK);
  $('shown').append(...part.map(p => card(p, [['remove', 'Снять и удалить']])));
  shownCount += part.length;
  $('more').hidden = shownCount >= data.shown.length;
}
async function load() {
  $('note').textContent = 'Загружаю…';
  try {
    data = await api();
    sessionStorage.setItem(KEY, pass);
    verdicts.clear(); shownCount = 0;
    $('login').hidden = true; $('desk').hidden = $('apply').hidden = false;
    $('waitingHead').textContent = data.waiting.length ? `Ждут проверки: ${data.waiting.length}` : 'Новых картин нет';
    $('shownHead').textContent = `На стене: ${data.shown.length}`;
    $('waiting').replaceChildren(...data.waiting.map(p => card(p, [['approve', 'На стену'], ['remove', 'Удалить']])));
    $('shown').replaceChildren();
    moreShown(); sync();
    $('note').textContent = '';
  } catch (e) {
    if (e.status === 401) { sessionStorage.removeItem(KEY); $('login').hidden = false; }
    $('note').textContent = e.message;
  }
}
$('login').onsubmit = e => { e.preventDefault(); pass = $('pass').value; load(); };
$('more').onclick = moreShown;
$('apply').onclick = async () => {
  const names = v => [...verdicts].filter(x => x[1] === v).map(x => x[0]), remove = names('remove');
  if (remove.length && !confirm(`Удалить навсегда картин: ${remove.length}?`)) return;
  $('apply').disabled = true;
  try { await api({ approve: names('approve'), remove }); await load(); $('note').textContent ||= 'Сохранено. Посетители увидят изменения через одну-две минуты.'; } catch (e) { $('note').textContent = e.message; sync(); }
};
if (pass) load();
