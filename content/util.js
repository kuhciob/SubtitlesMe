/* SubtitlesMe — shared helpers for content scripts (isolated world). */
(() => {
  const SM = (globalThis.SM = globalThis.SM || {});
  if (SM.__util) return;
  SM.__util = true;

  SM.DEFAULTS = {
    enabled: true,
    disabledSites: [],
    targetLang: 'uk',
    ruMode: 'replace',          // 'replace' — тільки український переклад; 'english' — EN зверху + UA знизу
    ukMode: 'asis',             // 'asis' — залишити; 'english' — додати EN зверху
    origDisplay: 'show',        // show | blur | hide
    transDisplay: 'show',       // show | blur | hide
    pauseOnHover: true,
    autoPause: false,
    keepLastLine: false,
    fontSize: 26,
    transScale: 0.82,
    origColor: '#ffffff',
    transColor: '#ffd54a',
    bgOpacity: 0.55,
    bottomOffset: 9,
    highlightSaved: true,
    hotkeys: true,
    useCaptured: true,
    hideNative: true,
    preferSiteSubs: true,       // брати українські (та англійські) субтитри сайту, якщо вони є
    toolbarCollapsed: false,    // панель керування над відео згорнута до значка
    panelPush: true,            // транскрипт зсуває відео, а не накриває
    panelWidth: 360,            // ширина транскрипту, px
    speakRate: 0.95,
  };

  SM.settings = { ...SM.DEFAULTS };
  SM.settingsListeners = new Set();
  SM.ready = (async () => {
    try {
      const r = await chrome.storage.local.get('settings');
      SM.settings = { ...SM.DEFAULTS, ...(r.settings || {}) };
    } catch (e) { /* context invalidated */ }
  })();

  SM.saveSettings = async (patch) => {
    SM.settings = { ...SM.settings, ...patch };
    try {
      const r = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...(r.settings || {}), ...patch } });
    } catch (e) { /* ignore */ }
  };

  /* ---------- saved words (for highlighting) ---------- */
  SM.saved = new Map();
  SM.savedListeners = new Set();
  let savedLoaded = false;
  function setSaved(words) {
    SM.saved.clear();
    for (const w of Object.values(words || {})) SM.saved.set(w.lemma, w.status);
    SM.savedListeners.forEach((f) => f());
  }
  SM.loadSaved = async () => {
    if (savedLoaded) return;
    savedLoaded = true;
    try { const r = await chrome.storage.local.get('words'); setSaved(r.words); } catch (e) { /* ignore */ }
  };

  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch.settings) {
        SM.settings = { ...SM.DEFAULTS, ...(ch.settings.newValue || {}) };
        SM.settingsListeners.forEach((f) => { try { f(SM.settings); } catch (e) { /* ignore */ } });
      }
      if (ch.words && savedLoaded) setSaved(ch.words.newValue);
    });
  } catch (e) { /* ignore */ }

  SM.alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };

  SM.send = (msg) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; resolve(r == null ? null : r); });
    } catch (e) { resolve(null); }
  });

  /* ---------- page / site helpers ---------- */
  SM.isYouTube = /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);
  SM.isNetflix = /(^|\.)netflix\.com$/.test(location.hostname);
  SM.topHost = (() => {
    try {
      const ao = location.ancestorOrigins;
      if (ao && ao.length) return new URL(ao[ao.length - 1]).hostname;
    } catch (e) { /* ignore */ }
    return location.hostname;
  })();
  SM.siteDisabled = () => (SM.settings.disabledSites || []).includes(SM.topHost.replace(/^www\./, ''));
  SM.pageKey = () => {
    if (SM.isYouTube) {
      try {
        const u = new URL(location.href);
        return 'yt:' + (u.searchParams.get('v') || u.pathname);
      } catch (e) { /* ignore */ }
    }
    return location.pathname;
  };
  SM.ytVideoId = () => { try { return new URL(location.href).searchParams.get('v') || (location.pathname.match(/\/(?:embed|shorts)\/([\w-]+)/) || [])[1] || ''; } catch (e) { return ''; } };

  /* ---------- text helpers ---------- */
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
  SM.decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m;
  });

  SM.cleanText = (t) => {
    if (!t) return '';
    let s = String(t)
      .replace(/\\N/g, '\n').replace(/\\n/g, '\n')
      .replace(/\{\\[^}]*\}/g, '')            // ASS override tags
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '');              // html / vtt tags
    s = SM.decodeEntities(s)
      .replace(/\u200B|\u200E|\u200F/g, '')
      .replace(/[ \t\u00A0]+/g, ' ')
      .split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
    return s.trim();
  };

  SM.tkey = (t) => String(t || '').replace(/\s+/g, ' ').trim();

  // returns 'ru' | 'uk' | 'cyr' (ambiguous cyrillic) | 'latin' | null
  SM.detectScript = (text) => {
    const t = String(text || '').toLowerCase();
    const cyr = (t.match(/[а-яёіїєґ]/g) || []).length;
    const lat = (t.match(/[a-z\u00e0-\u024f]/g) || []).length;
    if (!cyr && !lat) return null;
    if (cyr >= lat) {
      const uk = (t.match(/[іїєґ]/g) || []).length;
      const ru = (t.match(/[ыэъё]/g) || []).length;
      if (uk > ru) return 'uk';
      if (ru > uk) return 'ru';
      return 'cyr';
    }
    return 'latin';
  };
  SM.isLatinLang = (l) => !!l && !['ru', 'uk', 'be', 'bg', 'sr', 'mk', 'kk', 'ja', 'zh', 'zh-CN', 'zh-TW', 'ko', 'ar', 'he', 'hi', 'th', 'el', 'ka', 'hy'].includes(l);

  SM.WORD_RE = /([A-Za-z\u00C0-\u024F]+(?:['’][A-Za-z\u00C0-\u024F]+)*)/;
  SM.tokenize = (line) => line.split(SM.WORD_RE); // odd indices are words

  SM.normWord = (w) => String(w || '').toLowerCase().replace(/’/g, "'").replace(/'s$/, '').trim();

  // naive English inflection candidates (for highlighting saved words)
  SM.wordForms = (w) => {
    const n = SM.normWord(w);
    const f = new Set([n]);
    if (n.endsWith('ies')) f.add(n.slice(0, -3) + 'y');
    if (n.endsWith('es')) f.add(n.slice(0, -2));
    if (n.endsWith('s') && !n.endsWith('ss')) f.add(n.slice(0, -1));
    if (n.endsWith('ied')) f.add(n.slice(0, -3) + 'y');
    if (n.endsWith('ed')) { f.add(n.slice(0, -2)); f.add(n.slice(0, -1)); if (/(.)\1ed$/.test(n)) f.add(n.slice(0, -3)); }
    if (n.endsWith('ing')) { const b = n.slice(0, -3); f.add(b); f.add(b + 'e'); if (/(.)\1$/.test(b)) f.add(b.slice(0, -1)); }
    if (n.endsWith('er')) f.add(n.slice(0, -2));
    if (n.endsWith('est')) f.add(n.slice(0, -3));
    if (n.endsWith("n't")) f.add(n.slice(0, -3));
    return [...f];
  };
  SM.savedStatus = (w) => {
    for (const f of SM.wordForms(w)) { const s = SM.saved.get(f); if (s) return s; }
    return null;
  };

  SM.fmtTime = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
  };

  SM.similar = (a, b) => {
    const x = SM.tkey(a).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');
    const y = SM.tkey(b).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');
    if (!x || !y) return false;
    return x === y || x.includes(y) || y.includes(x);
  };

  /* ---------- binary search over cues ---------- */
  SM.cueIndexAt = (cues, t) => {
    let lo = 0, hi = cues.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (cues[mid].start <= t + 0.001) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans; // last cue that started (may already be over)
  };
  SM.cueAt = (cues, t) => {
    const i = SM.cueIndexAt(cues, t);
    return i >= 0 && t < cues[i].end ? i : -1;
  };

  // text of cues overlapping [start, end] (aligning a second language track by time)
  SM.alignText = (cues, start, end) => {
    if (!cues || !cues.length) return null;
    const i0 = Math.max(0, SM.cueIndexAt(cues, start) - 2);
    const out = [];
    for (let i = i0; i < cues.length && cues[i].start < end; i++) {
      const c = cues[i];
      const ov = Math.min(end, c.end) - Math.max(start, c.start);
      if (ov <= 0) continue;
      const dur = Math.max(0.1, c.end - c.start), len = Math.max(0.1, end - start);
      if (ov >= 0.45 * Math.min(dur, len) || ov >= 0.8) out.push(c.text);
    }
    return out.length ? out.join(' ').replace(/\s*\n\s*/g, ' ') : null;
  };

  // language of a <video> text track: 'uk' | 'en' | 'ru' | other code | ''
  SM.trackLangOf = (t) => {
    const l = String(t.language || '').toLowerCase().split(/[-_]/)[0];
    if (l) return l === 'ua' ? 'uk' : l;
    const label = String(t.label || '');
    if (/укр|ukr|україн|ukrain/i.test(label)) return 'uk';
    if (/eng|англ/i.test(label)) return 'en';
    if (/рус|russ|рос/i.test(label)) return 'ru';
    return '';
  };

  /* ---------- translation cache (content side) ---------- */
  SM.T = {
    mem: new Map(),
    inflight: new Map(),
    key: (t, sl, tl) => sl + '|' + tl + '|' + SM.tkey(t),
    peek(t, sl, tl) { return this.mem.get(this.key(t, sl, tl)); },
    get(t, sl, tl) {
      const k = this.key(t, sl, tl);
      if (this.mem.has(k)) return Promise.resolve(this.mem.get(k));
      if (this.inflight.has(k)) return this.inflight.get(k);
      const p = SM.send({ type: 'translate', texts: [SM.tkey(t)], sl, tl, priority: true }).then((r) => {
        this.inflight.delete(k);
        const v = Array.isArray(r) && r[0] ? r[0] : null;
        if (v && v.text != null) { this.mem.set(k, v.text); if (v.detected) SM.T.lastDetected = v.detected; return v.text; }
        SM.T.failures = (SM.T.failures || 0) + 1;
        return null;
      });
      this.inflight.set(k, p);
      return p;
    },
    async prefetch(texts, sl, tl) {
      const miss = [...new Set(texts.map(SM.tkey))].filter((t) => t && !this.mem.has(this.key(t, sl, tl)) && !this.inflight.has(this.key(t, sl, tl)));
      if (!miss.length) return;
      const p = SM.send({ type: 'translate', texts: miss, sl, tl }).then((r) => {
        miss.forEach((t, i) => {
          const k = this.key(t, sl, tl);
          this.inflight.delete(k);
          const v = Array.isArray(r) ? r[i] : null;
          if (v && v.text != null) this.mem.set(k, v.text);
        });
      });
      miss.forEach((t, i) => {
        const k = this.key(t, sl, tl);
        this.inflight.set(k, p.then(() => this.mem.has(k) ? this.mem.get(k) : null));
      });
      await p;
    },
  };

  /* ---------- speech ---------- */
  SM.speak = (text, lang = 'en-US', audioUrl) => {
    try {
      if (audioUrl) { const a = new Audio(audioUrl); a.play().catch(() => SM.speak(text, lang)); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.rate = SM.settings.speakRate || 0.95;
      const voices = speechSynthesis.getVoices();
      const v = voices.find((x) => x.lang === lang && /Google|Natural|Online/i.test(x.name)) || voices.find((x) => x.lang === lang);
      if (v) u.voice = v;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  };
})();
