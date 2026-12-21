/* SubtitlesMe — background service worker: translation, dictionary, storage, stats. */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const DAY = 86400000;

/* ======================= IndexedDB cache ======================= */
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('subtitlesme', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('tr'); d.createObjectStore('dict'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { dbp = null; rej(r.error); };
    });
  }
  return dbp;
}
async function idbGetMany(store, keys) {
  const d = await db();
  return new Promise((res) => {
    const out = new Array(keys.length);
    let n = keys.length;
    if (!n) return res(out);
    const os = d.transaction(store, 'readonly').objectStore(store);
    keys.forEach((k, i) => {
      const rq = os.get(k);
      rq.onsuccess = () => { out[i] = rq.result; if (--n === 0) res(out); };
      rq.onerror = () => { if (--n === 0) res(out); };
    });
  });
}
async function idbPutMany(store, entries) {
  if (!entries.length) return;
  const d = await db();
  return new Promise((res) => {
    const tx = d.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const [k, v] of entries) os.put(v, k);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
}
async function idbClear() {
  const d = await db();
  return new Promise((res) => {
    const tx = d.transaction(['tr', 'dict'], 'readwrite');
    tx.objectStore('tr').clear();
    tx.objectStore('dict').clear();
    tx.oncomplete = () => res();
    tx.onerror = () => res();
  });
}

/* ======================= request limiter ======================= */
const limiter = {
  max: 3, active: 0, queue: [],
  run(fn, priority) {
    return new Promise((resolve, reject) => {
      const job = { fn, resolve, reject };
      if (priority) this.queue.unshift(job); else this.queue.push(job);
      this.next();
    });
  },
  next() {
    while (this.active < this.max && this.queue.length) {
      const job = this.queue.shift();
      this.active++;
      Promise.resolve().then(job.fn).then(job.resolve, job.reject).finally(() => { this.active--; this.next(); });
    }
  },
};

/* ======================= Google Translate ======================= */
const GT = 'https://translate.googleapis.com/translate_a/single';

async function gtRequestRaw(q, sl, tl, extra) {
  const params = `client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t${extra || ''}`;
  const body = 'q=' + encodeURIComponent(q);
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = body.length < 1800
        ? await fetch(`${GT}?${params}&${body}`)
        : await fetch(`${GT}?${params}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body });
      if (res.status === 429 || res.status >= 500) { lastErr = new Error('HTTP ' + res.status); await sleep(900 * (attempt + 1)); continue; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) { lastErr = e; await sleep(400 * (attempt + 1)); }
  }
  throw lastErr || new Error('translate failed');
}
function gtRequest(q, sl, tl, extra, priority) {
  return limiter.run(() => gtRequestRaw(q, sl, tl, extra), priority);
}
const joinTr = (j) => ((j && j[0]) || []).map((s) => (s && s[0]) || '').join('');

async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  });
  await Promise.all(workers);
}

async function translateMany(texts, sl, tl, priority) {
  const out = new Array(texts.length).fill(null);
  let detected = null;
  let i = 0;
  while (i < texts.length) {
    let j = i, len = 0;
    while (j < texts.length && (j === i || len + texts[j].length < 1400) && j - i < 50) { len += texts[j].length + 1; j++; }
    const chunk = texts.slice(i, j);
    const base = i;
    try {
      const res = await gtRequest(chunk.join('\n'), sl, tl, '', priority);
      detected = detected || res[2] || null;
      const parts = joinTr(res).split('\n');
      if (parts.length === chunk.length) parts.forEach((p, k) => { out[base + k] = p.trim(); });
      else {
        await pool(chunk, 3, async (t, k) => {
          try { out[base + k] = joinTr(await gtRequest(t, sl, tl, '', priority)).trim(); } catch (e) { /* skip */ }
        });
      }
    } catch (e) { /* leave nulls */ }
    i = j;
  }
  return { out, detected };
}

/* ======================= Chrome built-in (on-device) Translator ======================= */
let bgSettings = {};
chrome.storage.local.get('settings').then((r) => { bgSettings = r.settings || {}; });
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.settings) bgSettings = ch.settings.newValue || {}; });

const BUILTIN_LANGS = new Set(['en', 'uk', 'ru', 'es', 'de', 'fr', 'it', 'pl', 'pt', 'nl', 'tr', 'cs', 'ja', 'ko', 'zh', 'ar', 'hi', 'sv', 'da', 'fi', 'no', 'ro', 'hu', 'bg', 'el', 'he', 'id', 'vi', 'th', 'hr', 'sk', 'sl', 'lt', 'lv', 'et', 'bn', 'kn', 'mr', 'ta', 'te']);
const btState = new Map(); // "sl|tl" -> { state: 'ok' | 'blocked' | 'unavailable', at }
let offscreenP = null;

async function ensureOffscreen() {
  const url = chrome.runtime.getURL('offscreen/offscreen.html');
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
  if (ctx.length) return;
  if (!offscreenP) {
    offscreenP = chrome.offscreen.createDocument({
      url: 'offscreen/offscreen.html',
      reasons: ['IFRAME_SCRIPTING'],
      justification: 'Run Chrome built-in on-device Translator for subtitles (window-only API).',
    }).finally(() => { offscreenP = null; });
  }
  await offscreenP;
}

function builtinWanted(sl, tl) {
  if ((bgSettings.translateEngine || 'google') !== 'auto') return false;
  if (!BUILTIN_LANGS.has(sl) || !BUILTIN_LANGS.has(tl) || sl === tl) return false;
  const st = btState.get(sl + '|' + tl);
  if (st && st.state !== 'ok') {
    const ttl = st.state === 'unavailable' ? 3600e3 : 120e3; // retry later (e.g. after the user enables the model)
    if (Date.now() - st.at < ttl) return false;
  }
  return true;
}

async function builtinTranslate(texts, sl, tl, priority) {
  const pair = sl + '|' + tl;
  try { await ensureOffscreen(); } catch (e) { btState.set(pair, { state: 'unavailable', at: Date.now() }); return null; }
  let r = null;
  try {
    r = await Promise.race([
      chrome.runtime.sendMessage({ target: 'offscreen', type: 'bt-translate', texts, sl, tl, priority }),
      new Promise((res) => setTimeout(() => res(null), 20000 + texts.length * 4000)),
    ]);
  } catch (e) { r = null; }
  if (r && Array.isArray(r.out) && texts.length && r.out.every((x) => !x)) r = { error: 'all failed', name: 'NotSupportedError' };
  if (!r || r.error || !Array.isArray(r.out)) {
    btState.set(pair, { state: r && r.name === 'NotAllowedError' ? 'blocked' : 'unavailable', at: Date.now() });
    return null;
  }
  btState.set(pair, { state: 'ok', at: Date.now() });
  return r.out;
}

async function handleTranslate({ texts, sl, tl, priority }) {
  texts = (texts || []).map((t) => String(t || '').replace(/\s+/g, ' ').trim());
  const useBuiltin = builtinWanted(sl, tl);
  const engineKey = (eng) => (t) => (eng === 'builtin' ? 'B|' : '') + `${sl}|${tl}|${t}`;
  const keys = texts.map(engineKey(useBuiltin ? 'builtin' : 'google'));
  let cached = [];
  try { cached = await idbGetMany('tr', keys); } catch (e) { cached = []; }
  const engine0 = useBuiltin ? 'builtin' : 'google';
  const result = texts.map((t, i) => (!t ? { text: '' } : cached[i] != null ? { text: cached[i], engine: engine0 } : null));
  const uniq = [...new Set(texts.filter((t, i) => !result[i]))];
  if (uniq.length) {
    const got = new Map();
    let detected = null;
    if (useBuiltin) {
      const out = await builtinTranslate(uniq, sl, tl, priority);
      if (out) {
        const puts = [];
        uniq.forEach((t, k) => { if (out[k]) { got.set(t, { text: out[k], engine: 'builtin' }); puts.push([engineKey('builtin')(t), out[k]]); } });
        idbPutMany('tr', puts).catch(() => {});
      }
    }
    const rest = uniq.filter((t) => !got.has(t));
    if (rest.length) {
      // Google: first its own cache, then the network
      let gc = [];
      try { gc = await idbGetMany('tr', rest.map(engineKey('google'))); } catch (e) { gc = []; }
      const net = rest.filter((t, k) => { if (gc[k] != null) { got.set(t, { text: gc[k], engine: 'google' }); return false; } return true; });
      if (net.length) {
        const tr = await translateMany(net, sl, tl, priority);
        detected = tr.detected;
        const puts = [];
        net.forEach((t, k) => { if (tr.out[k]) { got.set(t, { text: tr.out[k], engine: 'google', detected }); puts.push([engineKey('google')(t), tr.out[k]]); } });
        idbPutMany('tr', puts).catch(() => {});
      }
    }
    result.forEach((r, i) => { if (!r && got.has(texts[i])) result[i] = got.get(texts[i]); });
  }
  return result;
}

async function handleDetect({ text }) {
  try { const j = await gtRequest(String(text || '').slice(0, 1200), 'auto', 'uk', '', true); return { lang: j[2] || null }; }
  catch (e) { return { lang: null }; }
}

/* ======================= dictionary lookup ======================= */
const POS_UK = {
  noun: 'іменник', verb: 'дієслово', adjective: 'прикметник', adverb: 'прислівник', pronoun: 'займенник',
  preposition: 'прийменник', conjunction: 'сполучник', interjection: 'вигук', abbreviation: 'абревіатура',
  phrase: 'фраза', article: 'артикль', prefix: 'префікс', suffix: 'суфікс', particle: 'частка', exclamation: 'вигук',
};

async function fetchDictApi(word) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word), { signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; } finally { clearTimeout(t); }
}

async function handleLookup({ word, sl = 'en', tl = 'uk' }) {
  word = String(word || '').trim();
  if (!word) return null;
  const key = `${sl}|${tl}|${word.toLowerCase()}`;
  try { const [c] = await idbGetMany('dict', [key]); if (c) return c; } catch (e) { /* ignore */ }

  const [g, d] = await Promise.allSettled([
    gtRequest(word, sl, tl, '&dt=bd', true),
    sl === 'en' ? fetchDictApi(word.toLowerCase()) : Promise.resolve(null),
  ]);
  const res = { word, translation: '', alts: [], phonetic: '', audio: '', defs: [] };
  if (g.status === 'fulfilled' && g.value) {
    res.translation = joinTr(g.value).trim();
    const bd = g.value[1];
    if (Array.isArray(bd)) {
      res.alts = bd.slice(0, 4).map((e) => ({ pos: POS_UK[e[0]] || e[0], terms: (e[1] || []).slice(0, 6) })).filter((a) => a.terms.length);
    }
  }
  if (d.status === 'fulfilled' && Array.isArray(d.value) && d.value[0]) {
    const e = d.value[0];
    const ph = (e.phonetics || []).find((p) => p.audio && /-us\.mp3$/.test(p.audio)) || (e.phonetics || []).find((p) => p.audio) || null;
    res.phonetic = e.phonetic || ((e.phonetics || []).find((p) => p.text) || {}).text || '';
    res.audio = ph ? ph.audio : '';
    for (const m of e.meanings || []) {
      for (const df of (m.definitions || []).slice(0, 2)) {
        res.defs.push({ pos: POS_UK[m.partOfSpeech] || m.partOfSpeech, def: df.definition, ex: df.example || '' });
        if (res.defs.length >= 4) break;
      }
      if (res.defs.length >= 4) break;
    }
  }
  if (res.translation || res.defs.length) idbPutMany('dict', [[key, res]]).catch(() => {});
  return res;
}

/* ======================= storage (single writer) ======================= */
let writeQ = Promise.resolve();
function mutate(keys, fn) {
  const p = writeQ.then(async () => {
    const data = await chrome.storage.local.get(keys);
    const result = await fn(data);
    const toSet = {};
    for (const k of keys) if (data[k] !== undefined) toSet[k] = data[k];
    await chrome.storage.local.set(toSet);
    return result;
  });
  writeQ = p.catch(() => {});
  return p;
}
function bump(stats, field, n = 1) {
  stats.daily = stats.daily || {};
  const d = (stats.daily[today()] = stats.daily[today()] || { watch: 0, added: 0, reviews: 0, correct: 0 });
  d[field] = (d[field] || 0) + n;
}

function videoKey(url) {
  try {
    const u = new URL(url);
    if (/youtube\.com$/.test(u.hostname) && u.searchParams.get('v')) return 'yt:' + u.searchParams.get('v');
    if (u.hostname === 'youtu.be') return 'yt:' + u.pathname.slice(1);
    return u.origin + u.pathname;
  } catch (e) { return String(url || ''); }
}
function withTime(url, time) {
  try {
    const u = new URL(url);
    if (/youtube\.com$/.test(u.hostname) && u.searchParams.get('v') && time > 0) {
      u.searchParams.set('t', Math.floor(time) + 's');
      return u.toString();
    }
    return url;
  } catch (e) { return url; }
}
function sourceFrom(entry, sender) {
  const tab = sender && sender.tab;
  const url = (tab && tab.url) || entry.frameUrl || '';
  return { url: withTime(url, entry.time || 0), title: (tab && tab.title) || entry.title || '', time: entry.time || 0, key: videoKey(url) };
}

async function saveWord({ entry }, sender) {
  const src = sourceFrom(entry, sender);
  return mutate(['words', 'stats', 'history'], (d) => {
    d.words = d.words || {}; d.stats = d.stats || {}; d.history = d.history || {};
    const now = Date.now();
    const lemma = String(entry.lemma || entry.word || '').toLowerCase().trim();
    if (!lemma) return null;
    const ctx = entry.context ? { text: entry.context, trans: entry.contextTrans || '', url: src.url, title: src.title, time: src.time, at: now } : null;
    const ex = d.words[lemma];
    if (ex) {
      if (!ex.translation && entry.translation) ex.translation = entry.translation;
      if (ctx && !(ex.contexts || []).some((c) => c.text === ctx.text)) { ex.contexts = [ctx, ...(ex.contexts || [])].slice(0, 6); }
      ex.updatedAt = now;
      return ex;
    }
    d.words[lemma] = {
      id: lemma, word: entry.word || lemma, lemma,
      translation: entry.translation || '', alts: entry.alts || [], phonetic: entry.phonetic || '', audio: entry.audio || '',
      defs: (entry.defs || []).slice(0, 3), contexts: ctx ? [ctx] : [], lang: entry.lang || 'en', tags: [], note: '',
      status: 'new', srs: { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now },
      createdAt: now, updatedAt: now,
    };
    bump(d.stats, 'added');
    if (src.key && d.history[src.key]) d.history[src.key].words = (d.history[src.key].words || 0) + 1;
    return d.words[lemma];
  });
}

async function savePhrase({ entry }, sender) {
  const src = sourceFrom(entry, sender);
  return mutate(['phrases', 'stats'], (d) => {
    d.phrases = d.phrases || {}; d.stats = d.stats || {};
    const text = String(entry.text || '').trim();
    if (!text) return null;
    const id = 'p' + Math.abs(hash(text)).toString(36);
    if (!d.phrases[id]) {
      d.phrases[id] = { id, text, translation: entry.translation || '', lang: entry.lang || 'en', source: src, createdAt: Date.now(), status: 'new', srs: { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() } };
      bump(d.stats, 'added');
    }
    return d.phrases[id];
  });
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

function srsReview(item, grade) {
  // grade: 0 = again, 1 = hard, 2 = good, 3 = easy (SM-2 inspired)
  const s = item.srs || { ease: 2.5, interval: 0, reps: 0, lapses: 0 };
  const now = Date.now();
  if (grade === 0) {
    s.reps = 0; s.lapses = (s.lapses || 0) + 1; s.ease = Math.max(1.3, s.ease - 0.2); s.interval = 0; s.due = now + 10 * 60000;
  } else {
    if (s.reps === 0) s.interval = grade === 3 ? 4 : grade === 2 ? 1 : 0.5;
    else if (s.reps === 1) s.interval = grade === 3 ? 7 : grade === 2 ? 3 : 1.5;
    else s.interval = Math.max(1, s.interval * (grade === 1 ? 1.2 : grade === 2 ? s.ease : s.ease * 1.35));
    s.ease = Math.min(3.2, Math.max(1.3, s.ease + (grade === 1 ? -0.15 : grade === 3 ? 0.15 : 0)));
    s.reps += 1;
    s.due = now + s.interval * DAY;
  }
  s.last = now;
  item.srs = s;
  item.status = s.interval >= 21 ? 'known' : 'learning';
}

async function reviewItem({ id, kind = 'words', grade }) {
  return mutate([kind, 'stats'], (d) => {
    d.stats = d.stats || {};
    const it = d[kind] && d[kind][id];
    if (!it) return null;
    srsReview(it, grade);
    bump(d.stats, 'reviews');
    if (grade > 0) bump(d.stats, 'correct');
    return it;
  });
}

async function updateItem({ id, kind = 'words', patch }) {
  return mutate([kind], (d) => {
    const it = d[kind] && d[kind][id];
    if (!it) return null;
    Object.assign(it, patch, { updatedAt: Date.now() });
    if (patch.status === 'known') { it.srs = Object.assign(it.srs || {}, { interval: Math.max(21, (it.srs && it.srs.interval) || 0), due: Date.now() + 30 * DAY }); }
    if (patch.status === 'new') { it.srs = { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: Date.now() }; }
    return it;
  });
}

async function deleteItem({ id, kind = 'words' }) {
  return mutate([kind], (d) => { if (d[kind]) delete d[kind][id]; return true; });
}

async function trackWatch(msg, sender) {
  const tab = sender && sender.tab;
  const url = (tab && tab.url) || msg.frameUrl || '';
  const key = videoKey(url);
  return mutate(['history', 'stats'], (d) => {
    d.history = d.history || {}; d.stats = d.stats || {};
    const now = Date.now();
    const h = (d.history[key] = d.history[key] || { key, url, title: '', site: '', seconds: 0, words: 0, firstSeen: now });
    try { h.site = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
    h.url = url;
    if (tab && tab.title) h.title = tab.title;
    h.seconds += Math.max(0, Math.min(120, msg.seconds || 0));
    h.lastTime = msg.time || 0;
    h.duration = msg.duration || h.duration || 0;
    h.lang = msg.lang || h.lang || '';
    h.lastSeen = now;
    bump(d.stats, 'watch', Math.max(0, Math.min(120, msg.seconds || 0)));
    // keep history bounded
    const keys = Object.keys(d.history);
    if (keys.length > 400) keys.sort((a, b) => d.history[a].lastSeen - d.history[b].lastSeen).slice(0, keys.length - 400).forEach((k) => delete d.history[k]);
    return true;
  });
}

async function addManual({ word }) {
  const w = String(word || '').trim();
  if (!w) return null;
  const info = await handleLookup({ word: w });
  return saveWord({ entry: { word: w, lemma: w.toLowerCase(), translation: info && info.translation, alts: info && info.alts, phonetic: info && info.phonetic, audio: info && info.audio, defs: info && info.defs } }, null);
}

async function importData({ data, merge }) {
  const keys = ['words', 'phrases', 'history', 'stats', 'settings', 'profile'];
  return mutate(keys, (d) => {
    for (const k of keys) {
      if (!data || data[k] === undefined) continue;
      if (merge && typeof data[k] === 'object' && !Array.isArray(data[k]) && k !== 'settings') {
        if (k === 'stats') { d.stats = d.stats || {}; d.stats.daily = Object.assign({}, data.stats.daily || {}, (d.stats && d.stats.daily) || {}); }
        else d[k] = Object.assign({}, data[k], d[k] || {});
      } else d[k] = data[k];
    }
    return true;
  });
}

async function clearData({ what }) {
  if (what === 'cache') { await idbClear(); return true; }
  if (what === 'all') { await chrome.storage.local.clear(); await idbClear(); return true; }
  return mutate([what], (d) => { d[what] = {}; return true; });
}

/* ======================= context menu ======================= */
chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'sm-add', title: 'SubtitlesMe: додати «%s» до словника', contexts: ['selection'] });
  });
  if (details.reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html#welcome') });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'sm-add') return;
  const text = String(info.selectionText || '').trim().slice(0, 300);
  if (!text) return;
  const sender = { tab };
  try {
    if (text.split(/\s+/).length <= 3) {
      const l = await handleLookup({ word: text });
      await saveWord({ entry: { word: text, lemma: text.toLowerCase(), translation: l && l.translation, alts: l && l.alts, phonetic: l && l.phonetic, audio: l && l.audio, defs: l && l.defs } }, sender);
    } else {
      const [t] = await handleTranslate({ texts: [text], sl: 'auto', tl: 'uk', priority: true });
      await savePhrase({ entry: { text, translation: t && t.text } }, sender);
    }
    flashBadge('+1', '#22a06b');
  } catch (e) { flashBadge('!', '#d64545'); }
});

function flashBadge(text, color) {
  try {
    chrome.action.setBadgeBackgroundColor({ color });
    chrome.action.setBadgeText({ text });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 1800);
  } catch (e) { /* ignore */ }
}

/* ======================= message router ======================= */
const handlers = {
  translate: handleTranslate,
  detect: handleDetect,
  lookup: handleLookup,
  saveWord,
  savePhrase,
  review: reviewItem,
  update: updateItem,
  delete: deleteItem,
  trackWatch,
  addManual,
  importData,
  clearData,
  openDashboard: async ({ hash }) => { await chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html' + (hash || '')) }); return true; },
  wordSaved: async () => { flashBadge('+1', '#22a06b'); return true; },
  builtinReset: async () => {
    btState.clear();
    try { await chrome.runtime.sendMessage({ target: 'offscreen', type: 'bt-reset' }); } catch (e) { /* no offscreen yet */ }
    return true;
  },
  builtinState: async () => Object.fromEntries(btState),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = msg && handlers[msg.type];
  if (!h) return false;
  Promise.resolve()
    .then(() => h(msg, sender))
    .then((r) => sendResponse(r), (e) => sendResponse({ error: String((e && e.message) || e) }));
  return true;
});
