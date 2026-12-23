/* Стена рисунков: одна функция Vercel поверх закрытого хранилища Blob.

   GET  ?page=N          одобренные картины, новые первыми
   GET  ?img=имя&s=подпись  сама картинка
   POST                  новая картина (форма: title, author, file)
   GET  ?admin=1         очередь и опубликованное (нужен пароль)
   POST ?admin=1         { approve: [имена], remove: [имена] } (нужен пароль)

   Бесплатный тариф даёт 2000 записей в месяц, поэтому название и автор лежат прямо в имени файла,
   а список одобренного хранится одним файлом index.json. */
import { put, get, list, del } from '@vercel/blob';

const DAILY = 30;        // новых картин в сутки на весь сайт
const PER_IP = 5;        // с одного адреса в сутки
const MAX_BYTES = 300 * 1024;
const MAX_SIDE = 2048;
const PAGE = 48;
const DIR = 'art/', INDEX = 'index.json';
const NAME = /^\d{4}-\d\d-\d\d-[0-9a-f]{20}\.\d{1,4}x\d{1,4}\.[\w-]{4,700}\.(png|webp)$/;

const json = (data, status = 200, cache = 'no-store') => Response.json(data, { status, headers: { 'Cache-Control': cache } });
const fail = (status, error) => json({ error }, status);
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const utf8 = s => new TextEncoder().encode(s);
const b64 = s => btoa(String.fromCharCode(...utf8(s))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)));

/* ---------- Список одобренного ---------- */

/* key подписывает адреса картинок. Адрес неодобренной картины знает только проверяющий,
   а запросы с выдуманными именами отсекаются без обращения к хранилищу. */
let cached = null; // { data: { key, items }, etag, at }

async function readIndex(maxAge) {
  if (cached && Date.now() - cached.at < maxAge) return cached;
  const r = await get(INDEX, { access: 'private', useCache: false });
  cached = r ? { data: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag, at: Date.now() } : null;
  return cached;
}
/* Запись пройдёт, только если файл не изменился с момента чтения. */
async function writeIndex(data, etag) {
  const r = await put(INDEX, JSON.stringify(data), {
    access: 'private', contentType: 'application/json', cacheControlMaxAge: 60, ...(etag ? { allowOverwrite: true, ifMatch: etag } : {}),
  });
  cached = { data, etag: r.etag, at: Date.now() };
  return cached;
}
async function sign(key, name) {
  const k = await crypto.subtle.importKey('raw', utf8(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, utf8(name))).slice(0, 24);
}
async function describe(key, name) {
  const [head, size, meta] = name.split('.'), [w, h] = size.split('x').map(Number), [title, author] = JSON.parse(unb64(meta));
  return { name, title, author, w, h, date: head.slice(0, 10), src: `/api/wall?img=${name}&s=${await sign(key, name)}` };
}

/* ---------- Показ ---------- */

async function showPage(n) {
  // Минута здесь и минута в общем кэше: одобренное видно через одну-две минуты, а чтений хранилища мало.
  const items = (await readIndex(60e3))?.data.items || [], key = cached?.data.key;
  const part = await Promise.all(items.slice(n * PAGE, (n + 1) * PAGE).map(x => describe(key, x)));
  return json({ items: part, total: items.length, more: items.length > (n + 1) * PAGE }, 200, 'public, max-age=0, s-maxage=60');
}
async function showImage(name, s) {
  const index = NAME.test(name) && (await readIndex(Infinity));
  if (!index || s !== (await sign(index.data.key, name))) return fail(404, 'Такой картины нет');
  const r = await get(DIR + name, { access: 'private' });
  if (!r) return fail(404, 'Такой картины нет');
  return new Response(r.stream, {
    headers: {
      'Content-Type': name.endsWith('.png') ? 'image/png' : 'image/webp', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  });
}

/* ---------- Приём ---------- */

/* Размер картинки из её заголовка. Всё, что не PNG и не WebP, даёт null. */
function imageInfo(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length < 40) return null;
  if (hex(b.subarray(0, 8)) === '89504e470d0a1a0a' && tag(12, 4) === 'IHDR') return { ext: 'png', w: v.getUint32(16), h: v.getUint32(20) };
  if (tag(0, 4) !== 'RIFF' || tag(8, 4) !== 'WEBP') return null;
  const kind = tag(12, 4), u24 = i => v.getUint16(i, true) | (b[i + 2] << 16);
  if (kind === 'VP8X') return { ext: 'webp', w: u24(24) + 1, h: u24(27) + 1 };
  if (kind === 'VP8 ') return { ext: 'webp', w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
  if (kind === 'VP8L') { const x = v.getUint32(21, true); return { ext: 'webp', w: (x & 0x3fff) + 1, h: ((x >> 14) & 0x3fff) + 1 }; }
  return null;
}
const cleanText = (s, max) =>
  [...String(s ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();

/* Счётчики живут в памяти функции. Общий после её перезапуска сверяется с хранилищем, счётчик по адресу начинается заново. */
let day = { date: '', total: 0, ips: new Map() };
async function today() {
  const date = new Date().toISOString().slice(0, 10);
  if (day.date !== date) {
    const { blobs } = await list({ prefix: `${DIR}${date}-`, limit: DAILY });
    if (day.date !== date) day = { date, total: blobs.length, ips: new Map() };
  }
  return day;
}
const ipOf = req => req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '?';

async function upload(req) {
  if (Number(req.headers.get('content-length')) > MAX_BYTES + 8192) return fail(413, 'Картина слишком большая');
  let form;
  try { form = await req.formData(); } catch { return fail(400, 'Не получилось прочитать картину'); }
  const file = form.get('file'), title = cleanText(form.get('title'), 60), author = cleanText(form.get('author'), 40);
  if (!title || !author) return fail(400, 'Нужны название и автор');
  if (!file?.arrayBuffer || file.size > MAX_BYTES) return fail(413, 'Картина слишком большая');
  const bytes = new Uint8Array(await file.arrayBuffer()), info = imageInfo(bytes);
  if (!info || !info.w || !info.h || info.w > MAX_SIDE || info.h > MAX_SIDE) return fail(415, 'Подойдёт только картинка PNG или WebP до 2048 пикселей');

  const d = await today(), ip = ipOf(req), mine = d.ips.get(ip) || 0;
  if (mine >= PER_IP) return fail(429, 'На сегодня это всё: с одного адреса принимаем пять картин в день');
  if (d.total >= DAILY) return fail(429, 'Сегодня стена приняла все картины. Приходите завтра.');
  d.total++; d.ips.set(ip, mine + 1);
  const name = `${d.date}-${hex(crypto.getRandomValues(new Uint8Array(10)))}.${info.w}x${info.h}.${b64(JSON.stringify([title, author]))}.${info.ext}`;
  try {
    await put(DIR + name, new Blob([bytes]), { access: 'private', contentType: `image/${info.ext}` });
  } catch (e) {
    d.total--; d.ips.set(ip, mine);
    throw e;
  }
  return json({ ok: true }, 201);
}

/* ---------- Проверка ---------- */

let misses = { at: 0, ips: new Map() }; // неверные пароли по адресам
async function checkPassword(req) {
  const want = process.env.WALL_PASSWORD || '';
  if (want.length < 10) return fail(503, 'Задайте в Vercel переменную WALL_PASSWORD не короче 10 символов и опубликуйте сайт заново');
  if (Date.now() - misses.at > 10 * 60e3) misses = { at: Date.now(), ips: new Map() };
  const ip = ipOf(req), n = misses.ips.get(ip) || 0;
  if (n >= 20) return fail(429, 'Слишком много неверных паролей. Подождите десять минут.');
  let got = '';
  try { got = unb64((req.headers.get('authorization') || '').replace(/^Bearer /, '')); } catch { /* останется пустым */ }
  const [a, b] = await Promise.all([want, got].map(async s => new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(s)))));
  if (a.reduce((x, v, i) => x | (v ^ b[i]), 0) === 0) return null;
  misses.ips.set(ip, n + 1);
  return fail(401, 'Пароль не подошёл');
}
async function adminList() {
  const index = (await readIndex(0)) || (await writeIndex({ key: hex(crypto.getRandomValues(new Uint8Array(32))), items: [] }));
  const { key, items } = index.data, known = new Set(items), waiting = [];
  let cursor;
  do {
    const r = await list({ prefix: DIR, cursor });
    for (const b of r.blobs) { const n = b.pathname.slice(DIR.length); if (NAME.test(n) && !known.has(n)) waiting.push({ n, at: +new Date(b.uploadedAt) }); }
    cursor = r.hasMore ? r.cursor : null;
  } while (cursor);
  waiting.sort((a, b) => a.at - b.at);
  const all = names => Promise.all(names.map(n => describe(key, n)));
  return json({ waiting: await all(waiting.map(x => x.n)), shown: await all(items) });
}
async function adminApply(req) {
  const body = await req.json().catch(() => null), names = k => [...new Set(body?.[k])].filter(n => typeof n === 'string' && NAME.test(n));
  if (!Array.isArray(body?.approve) || !Array.isArray(body.remove)) return fail(400, 'Непонятный запрос');
  const remove = names('remove'), index = await readIndex(0);
  if (!index) return fail(409, 'Обновите страницу');
  const old = index.data.items, have = new Set(old), gone = new Set(remove);
  const items = [...names('approve').filter(n => !have.has(n)).reverse(), ...old].filter(n => !gone.has(n));
  // Сначала список, потом файлы: на стене не останется ссылок на удалённое.
  if (items.length !== old.length || items.some((n, i) => n !== old[i])) {
    try {
      await writeIndex({ ...index.data, items }, index.etag);
    } catch (e) {
      cached = null;
      if (e?.constructor?.name === 'BlobPreconditionFailedError' || /precondition/i.test(e?.message)) return fail(409, 'Список изменили в другом окне. Обновите страницу.');
      throw e;
    }
  }
  if (remove.length) await del(remove.map(n => DIR + n));
  return json({ ok: true });
}

/* ---------- Вход ---------- */

async function route(req) {
  const q = new URL(req.url).searchParams, keys = [...q.keys()].join();
  if (keys === 'admin') {
    const no = await checkPassword(req);
    if (no) return no;
    if (req.method === 'GET') return adminList();
    if (req.method === 'POST') return adminApply(req);
  }
  // Чужой сайт не сможет поставить этот заголовок без разрешения, которого мы не даём.
  if (req.method === 'POST' && !keys) return req.headers.get('x-nexel') === '1' ? upload(req) : fail(403, 'Отправлять можно только с сайта');
  if (req.method === 'GET') {
    // Лишние параметры запрещены: иначе ими можно обходить кэш и тратить лимиты.
    if (keys === 'page' && /^(0|[1-9]\d{0,2})$/.test(q.get('page'))) return showPage(+q.get('page'));
    if (keys === 'img,s') return showImage(q.get('img'), q.get('s'));
  }
  return fail(400, 'Непонятный запрос');
}
export default {
  async fetch(req) {
    try {
      return await route(req);
    } catch (e) {
      console.error(e);
      return fail(500, 'Стена сейчас не отвечает. Попробуйте позже.');
    }
  },
};
