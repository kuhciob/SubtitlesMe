/* SubtitlesMe — subtitle sources: network captures, native text tracks, DOM-rendered captions. */
(() => {
  const SM = globalThis.SM;
  if (SM.__sources) return;
  SM.__sources = true;

  /* ======================= 1. Network-captured subtitles ======================= */
  class NetPool {
    constructor() { this.tracks = new Map(); this.activeKey = null; this.version = 0; this.page = SM.pageKey(); }

    trackKey(url) {
      try {
        const u = new URL(url, location.href);
        const p = u.searchParams;
        if (/timedtext/.test(u.pathname)) return 'yt|' + [p.get('v'), p.get('lang'), p.get('tlang'), p.get('kind'), p.get('name')].join('|');
        return u.host + u.pathname.replace(/\d+/g, '#') + '|' + (p.get('lang') || p.get('language') || '');
      } catch (e) { return String(url).replace(/\d+/g, '#'); }
    }

    checkPage() {
      const k = SM.pageKey();
      if (k !== this.page) { this.page = k; this.tracks.clear(); this.activeKey = null; this.version++; }
    }

    addCapture(url, text, passive, lang) {
      this.checkPage();
      const cues = SM.parseSubtitles(text);
      if (!cues.length) return;
      // Netflix file addresses say nothing about the title or language: identify a file by its content
      const key = SM.isNetflix ? 'nf|' + cues.length + '|' + cues[0].start.toFixed(2) + '|' + cues[0].text.slice(0, 40) + '|' + cues[cues.length - 1].text.slice(0, 40) : this.trackKey(url);
      let tr = this.tracks.get(key);
      if (!tr) {
        let v = '', ytLang = '', tlang = '', hint = '';
        try {
          const u = new URL(url, location.href);
          v = u.searchParams.get('v') || '';
          if (/timedtext/.test(u.pathname)) { ytLang = (u.searchParams.get('lang') || '').toLowerCase().split('-')[0]; tlang = u.searchParams.get('tlang') || ''; }
          const m = (u.searchParams.get('lang') || u.searchParams.get('language') || '').toLowerCase() || ((u.pathname.match(/[\/_.-](uk|ukr|ua|en|eng)[\/_.-]/i) || [])[1] || '').toLowerCase();
          hint = { ukr: 'uk', ua: 'uk', eng: 'en' }[m] || m.split('-')[0];
        } catch (e) { /* ignore */ }
        tr = { key, url, v, cues: [], seen: new Set(), script: null, ytLang, tlang, hint, passive: true };
        this.tracks.set(key, tr);
      }
      // same URL pattern but another whole file (next episode, other release): replace, don't merge.
      // HLS subtitle segments cover new time ranges, so they keep being merged.
      if (tr.cues.length && url !== tr.url && cues.length >= 8) {
        const lo = cues[0].start, hi = cues[cues.length - 1].end;
        const inRange = tr.cues.filter((c) => c.start >= lo && c.start <= hi).length;
        const same = cues.filter((c) => tr.seen.has(c.start.toFixed(2) + '|' + c.text)).length;
        if (inRange >= 8 && same / cues.length < 0.3) { tr.cues = []; tr.seen = new Set(); }
      }
      tr.url = url;
      if (lang) tr.hint = lang;
      let added = 0;
      for (const c of cues) {
        const id = c.start.toFixed(2) + '|' + c.text;
        if (!tr.seen.has(id)) { tr.seen.add(id); tr.cues.push(c); added++; }
      }
      if (added) {
        tr.cues = SM.normalizeCues(tr.cues);
        tr.script = SM.detectScript(tr.cues.slice(0, 120).map((c) => c.text).join(' '));
      }
      // language usable as a reference track (never machine auto-translations)
      tr.refLang = tr.tlang ? null
        : tr.script === 'uk' || (tr.script === 'cyr' && (tr.ytLang === 'uk' || tr.hint === 'uk')) ? 'uk'
        : tr.script === 'latin' && (tr.ytLang === 'en' || tr.hint === 'en') ? 'en'
        : null;
      if (!passive || (!this.activeKey && lang !== 'uk')) { this.activeKey = key; tr.passive = false; }
      this.version++;
    }

    // the player preloads several languages: follow the file whose text the player is showing now
    pickByText(text, t) {
      const cur = this.active();
      const hit = (tr) => {
        const i = SM.cueAt(tr.cues, t), j = SM.cueIndexAt(tr.cues, t);
        return (i >= 0 && SM.similar(tr.cues[i].text, text)) || (j >= 0 && SM.similar(tr.cues[j].text, text));
      };
      if (cur && hit(cur)) return cur;
      for (const tr of this.tracks.values()) {
        if (tr === cur || !tr.cues.length || (SM.isYouTube && tr.tlang)) continue;
        if (hit(tr)) { this.activeKey = tr.key; tr.passive = false; this.version++; return tr; }
      }
      return null;
    }

    active() {
      this.checkPage();
      let tr = this.activeKey ? this.tracks.get(this.activeKey) : null;
      if (tr && SM.isYouTube && tr.v) {
        const vid = SM.ytVideoId();
        if (vid && tr.v !== vid) {
          tr = [...this.tracks.values()].reverse().find((t) => t.v === vid && !t.passive) || null;
        }
      }
      return tr && tr.cues.length ? tr : null;
    }
  }
  SM.net = new NetPool();

  /* ======================= 2. Native <video> text tracks ======================= */
  class TextTrackWatcher {
    constructor(video) { this.video = video; this.track = null; this.cues = []; this.sig = ''; }

    poll(hideNative) {
      const tracks = this.video.textTracks;
      if (!tracks) return;
      let showing = null;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        if ((t.kind === 'subtitles' || t.kind === 'captions') && t.mode === 'showing') { showing = t; break; }
      }
      if (showing && showing !== this.track) { this.release(false); this.track = showing; }
      if (this.track && ![...tracks].includes(this.track)) { this.track = null; this.cues = []; this.sig = ''; } // removed by the player
      if (this.track && this.track.mode === 'disabled') { this.track = null; this.cues = []; this.sig = ''; }
      if (!this.track) return;
      if (hideNative && this.track.mode === 'showing') this.track.mode = 'hidden';
      if (!hideNative && this.track.mode === 'hidden') this.track.mode = 'showing';
      const list = this.track.cues;
      const n = list ? list.length : 0;
      const sig = n + ':' + (n ? list[n - 1].startTime : 0) + ':' + (n ? list[0].startTime : 0);
      if (sig !== this.sig) {
        this.sig = sig;
        const arr = [];
        for (let i = 0; i < n; i++) { const c = list[i]; const t = SM.cleanText(c.text || ''); if (!SM.isJunkCue(t)) arr.push({ start: c.startTime, end: c.endTime, text: t }); }
        this.cues = SM.normalizeCues(arr);
      }
    }

    release(restore = true) {
      if (this.track && restore && this.track.mode === 'hidden') { try { this.track.mode = 'showing'; } catch (e) { /* ignore */ } }
      this.track = null; this.cues = []; this.sig = '';
    }

    get lang() { return (this.track && this.track.language) || ''; }
    get label() { return (this.track && (this.track.label || this.track.language)) || ''; }
  }
  SM.TextTrackWatcher = TextTrackWatcher;

  /* ======================= 3. DOM-rendered captions ======================= */
  const KNOWN = [
    { host: /(^|\.)youtube(-nocookie)?\.com$/, sel: '.ytp-caption-window-container .caption-window' },
    { host: /(^|\.)netflix\.com$/, sel: '.player-timedtext-text-container' },
    { host: /(^|\.)primevideo\.com$|(^|\.)amazon\.[a-z.]+$/, sel: '.atvwebplayersdk-captions-text' },
    { host: /(^|\.)disneyplus\.com$/, sel: '.dss-subtitle-renderer-cue-window' },
    { host: /(^|\.)(max|hbomax)\.com$/, sel: '[data-testid="CueBoxContainer"]' },
    { host: /(^|\.)hulu\.com$/, sel: '.CaptionBox' },
    { host: /(^|\.)udemy\.com$/, sel: '[data-purpose="captions-cue-text"]' },
    { host: /(^|\.)vimeo\.com$/, sel: '.vp-captions' },
    { host: /(^|\.)coursera\.org$/, sel: '.vjs-text-track-display' },
    { host: /(^|\.)ted\.com$/, sel: '[class*="Subtitles"], [class*="subtitles"]' },
  ];
  const GENERIC = [
    '.vjs-text-track-display', '.vjs-subs-cards', '.jw-captions', '.jw-text-track-container', '.plyr__captions', '.shaka-text-container',
    '.bmpui-ui-subtitle-overlay', '.fp-captions', '.mejs__captions-layer', '.mejs-captions-layer', '.playkit-subtitles',
    '.dplayer-subtitle', '.art-subtitle', '.xgplayer-subtitles', '.vds-captions', 'media-captions', '.media-captions',
    '.clappr-subtitle', '.vjs-captions', '.theoplayer-texttracks', '.rmp-captions', '.kaltura-captions',
  ].join(',');
  const HEUR_INCLUDE = /(subtitle|caption|timedtext|\bcue\b|cue-|\bsubs?\b|-sub-|_sub_|\bsrt\b)/i;
  const HEUR_EXCLUDE = /(button|btn|menu|setting|toggle|icon|control|select|option|list|title-bar|switch|tooltip|popup|panel|dialog|modal|thumb|search)/i;

  const knownFor = (host) => KNOWN.filter((k) => k.host.test(host)).map((k) => k.sel).join(',');

  // global style that hides native captions while our overlay is active
  let hideStyleEl = null;
  SM.setHideNative = (on) => {
    const html = document.documentElement;
    if (!html) return;
    if (on) {
      if (!hideStyleEl || !hideStyleEl.isConnected) {
        hideStyleEl = document.createElement('style');
        hideStyleEl.id = 'subtitlesme-hide';
        const sels = [...KNOWN.map((k) => k.sel), GENERIC, '[data-sm-hidden]'].join(',').split(',').map((s) => 'html[data-sm-hide] ' + s.trim()).join(',\n');
        hideStyleEl.textContent = sels + '{opacity:0 !important;}\nhtml[data-sm-hide] video::cue{opacity:0 !important;color:transparent !important;background:transparent !important;}';
        (document.head || html).appendChild(hideStyleEl);
      }
      html.setAttribute('data-sm-hide', '');
    } else {
      html.removeAttribute('data-sm-hide');
    }
  };

  function outermost(els) {
    return els.filter((el) => !els.some((o) => o !== el && o.contains(el)));
  }

  class DomWatcher {
    constructor(video, onText) {
      this.video = video; this.onText = onText; this.root = null; this.mo = null;
      this.text = ''; this.lastActive = 0; this.pending = false; this.heur = []; this.heurAt = 0;
      this.known = knownFor(location.hostname);
    }

    findRoot() {
      if (SM.isYouTube) { const r = this.video.closest('#movie_player, .html5-video-player'); if (r) return r; }
      if (this.known && !SM.isYouTube) return document.body || document.documentElement;
      const vr = this.video.getBoundingClientRect();
      let el = this.video, best = this.video.parentElement;
      for (let i = 0; i < 7 && el.parentElement && el.parentElement !== document.body && el.parentElement !== document.documentElement; i++) {
        el = el.parentElement;
        const r = el.getBoundingClientRect();
        if (vr.width && (r.width > vr.width * 1.6 + 60 || r.height > vr.height * 1.9 + 160)) break;
        best = el;
      }
      return best || document.body || document.documentElement;
    }

    poll() {
      if (!this.root || !this.root.isConnected || (this.root === document.body && !this.known)) this.attach();
    }

    attach() {
      this.detach();
      this.root = this.findRoot();
      if (!this.root) return;
      this.mo = new MutationObserver(() => this.schedule());
      this.mo.observe(this.root, { childList: true, subtree: true, characterData: true });
      this.schedule();
    }

    detach() { if (this.mo) this.mo.disconnect(); this.mo = null; }

    schedule() {
      if (this.pending) return;
      this.pending = true;
      setTimeout(() => { this.pending = false; this.scan(); }, 70);
    }

    collect() {
      let els = [];
      if (this.known) els = [...document.querySelectorAll(this.known)];
      if (!els.length && this.root) els = [...this.root.querySelectorAll(GENERIC)];
      if (!els.length && !this.known) els = this.heuristic();
      return outermost(els);
    }

    heuristic() {
      const now = Date.now();
      if (now - this.heurAt < 1000 && this.heur.every((e) => e.isConnected)) return this.heur;
      this.heurAt = now;
      const vr = this.video.getBoundingClientRect();
      const out = [];
      if (!this.root || !vr.width) return (this.heur = out);
      for (const el of this.root.querySelectorAll('[class],[id]')) {
        if (el === this.video || el.contains(this.video) || el.localName === 'video') continue;
        const name = (typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '')) + ' ' + el.id;
        if (!HEUR_INCLUDE.test(name) || HEUR_EXCLUDE.test(name)) continue;
        if (el.closest('button,select,input,[role="menu"],[role="dialog"],[role="listbox"],[role="button"],[aria-haspopup]')) continue;
        if (el.querySelector('button,input,select,video,img,svg')) continue;
        const r = el.getBoundingClientRect();
        if (r.width && (r.bottom < vr.top || r.top > vr.bottom || r.right < vr.left || r.left > vr.right)) continue;
        out.push(el);
      }
      return (this.heur = out);
    }

    readText(el) {
      const t = (el.innerText || '').replace(/[ \t\u00A0]+/g, ' ').split('\n').map((s) => s.trim()).filter(Boolean).join('\n');
      return t.length > 400 ? '' : t;
    }

    scan() {
      const els = this.collect();
      for (const el of els) if (!el.hasAttribute('data-sm-hidden')) el.setAttribute('data-sm-hidden', '');
      const text = els.map((el) => this.readText(el)).filter((t) => t && !SM.isJunkCue(t)).join('\n').trim();
      if (text) this.lastActive = Date.now();
      if (text !== this.text) { this.text = text; try { this.onText(text); } catch (e) { console.warn('[SubtitlesMe]', e); } }
    }

    recent(ms) { return !!this.text || Date.now() - this.lastActive < ms; }

    // hide unknown player's own rendering of the cue we display (network mode)
    hideMatching(text) {
      if (!this.root || !text) return;
      const target = SM.tkey(text).toLowerCase();
      const first = target.split(' ').slice(0, 3).join(' ');
      for (const el of this.root.querySelectorAll('div,span,p')) {
        if (el.hasAttribute('data-sm-hidden') || el.childElementCount > 6 || el.contains(this.video)) continue;
        const t = SM.tkey(el.textContent || '').toLowerCase();
        if (!t || t.length > target.length + 20 || !t.includes(first)) continue;
        if (SM.similar(t, target)) {
          let top = el;
          while (top.parentElement && top.parentElement !== this.root && !top.parentElement.contains(this.video) && SM.similar(top.parentElement.textContent || '', target)) top = top.parentElement;
          top.setAttribute('data-sm-hidden', '');
          break;
        }
      }
    }
  }
  SM.DomWatcher = DomWatcher;
})();
