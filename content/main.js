/* SubtitlesMe — controller: finds videos, picks the subtitle source, translates and drives the overlay. */
(() => {
  const SM = globalThis.SM;
  if (SM.__main) return;
  SM.__main = true;

  /* ---------- captures from the page-world hook ---------- */
  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (d && d.__subtitlesme_info__ === 1) { onPageInfo(d); return; }
    if (!d || d.__subtitlesme_capture__ !== 1 || typeof d.text !== 'string') return;
    try { SM.net.addCapture(d.url, d.text, !!d.lang, d.lang); } catch (err) { console.warn('[SubtitlesMe] capture parse failed', err); }
  });

  // what the page-world hook found out about the site's own tracks
  const site = { yt: '', ytTracks: [], nfUk: '', nfPath: '', nfBusy: 0 };
  function onPageInfo(d) {
    if (d.yt && Array.isArray(d.tracks)) { site.yt = String(d.yt); site.ytTracks = d.tracks; }
    if (d.nfUk) { site.nfUk = String(d.nfUk); site.nfPath = d.path; }
    if (d.nfBusy != null) site.nfBusy = d.nfBusy ? performance.now() + 12000 : performance.now() + 700;
  }

  const sessions = new Map();
  let sessionSeq = 0;
  SM.__sessions = sessions; // for debugging
  const alignCache = new WeakMap();
  const SPEEDS = [1, 0.9, 0.75, 0.6, 1.25];

  class Session {
    constructor(video) {
      this.v = video;
      this.tt = new SM.TextTrackWatcher(video);
      this.dom = new SM.DomWatcher(video, (t) => this.onDomText(t));
      this.ov = null;
      this.mode = null; this.ident = ''; this.cues = null; this.cueKey = ''; this.idx = -1;
      this.cur = null; this.view = null; this.hist = []; this.histSrc = ''; this.order = ++sessionSeq;
      this.trackLang = null; this.votes = {}; this.latinDetected = null; this.detecting = false;
      this.userHidden = false; this.lastAutoPauseIdx = -1; this.heldText = null;
      this.boxHover = false; this.hoverPaused = false; this.clickPaused = false;
      this.netAgree = 0; this.watchAcc = 0; this.lastPoll = 0; this.dispGen = 0; this.preGen = 0;
      this.lookCache = new Map();
      this.refs = {}; this.refSig = ''; this.refOwned = new Set(); this.refCache = new Map(); this.probed = new Set();

      this.onTime = () => this.tick();
      for (const ev of ['timeupdate', 'seeked', 'pause']) video.addEventListener(ev, this.onTime);
      this.onSeeked = () => { this.lastAutoPauseIdx = -1; };
      video.addEventListener('seeked', this.onSeeked);
      this.onPlay = () => {
        if (this.heldText != null) { const t = this.heldText; this.heldText = null; this.showDom(t); }
        this.loop();
      };
      video.addEventListener('play', this.onPlay);
      this.onRate = () => this.syncToolbar();
      video.addEventListener('ratechange', this.onRate);
      this.ro = new ResizeObserver(() => this.ov && this.ov.position());
      this.ro.observe(video);
      this.timer = setInterval(() => this.poll(), 400);
      this.poll();
    }

    destroy() {
      clearInterval(this.timer);
      for (const ev of ['timeupdate', 'seeked', 'pause']) this.v.removeEventListener(ev, this.onTime);
      this.v.removeEventListener('seeked', this.onSeeked);
      this.v.removeEventListener('play', this.onPlay);
      this.v.removeEventListener('ratechange', this.onRate);
      this.ro.disconnect();
      this.dom.detach();
      this.tt.release();
      this.releaseRefs();
      if (this.ov) this.ov.destroy();
      this.ov = null;
    }

    // natural size: our transcript squeeze must not make the video look smaller than its neighbours
    area() {
      const r = this.v.getBoundingClientRect();
      const sq = this.ov && this.ov.squeeze && !this.ov.docked ? this.ov.squeeze : 0;
      return (r.width + sq) * r.height;
    }
    // players may keep extra <video> elements (previews, ads) of the same size: one primary only
    score() {
      const v = this.v, a = this.area();
      if (a < 200 * 110) return 0;
      let k = !v.paused ? 3 : v.currentTime > 0 ? 2 : v.readyState >= 2 ? 0.3 : 0.05;
      k *= this.kindFactor();
      return a * k + Math.min(v.currentTime, 1e5) * 1e-3;
    }

    // ads (VAST/VPAID, looping promos) and invisible copies must not take over the main video
    kindFactor() {
      const v = this.v, now = performance.now();
      if (this._kfT && now - this._kfT < 1500) return this._kf;
      let f = 1;
      const AD = /(^|[\s_-])(vast|vpaid|ima|ads?|advert\w*|preroll|midroll|postroll|promo|commercial)([\s_-]|$)|vast|vpaid/i;
      let el = v;
      for (let i = 0; i < 4 && el && el !== document.body; i++, el = el.parentElement) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) { f = 0.01; break; }
        if (AD.test((typeof el.className === 'string' ? el.className : '') + ' ' + (el.id || ''))) f = Math.min(f, 0.02);
      }
      if (f && v.loop) f *= 0.05;
      const d = v.duration;
      if (f && Number.isFinite(d) && d > 0) f *= d < 120 ? 0.3 : d >= 600 ? 1.5 : 1;
      else if (f && d === Infinity) f *= 1.5;
      this._kf = f; this._kfT = now;
      return f;
    }
    // the active one keeps its role unless clearly beaten (no flip-flop, never two at once)
    effScore() { const sc = this.score(); return this.mode ? sc * 1.5 : sc; }
    isPrimary() {
      if (!this.score()) return false;
      const me = this.effScore();
      for (const s of sessions.values()) {
        if (s === this) continue;
        const o = s.effScore();
        if (o > me) return false;
        if (o === me && s.order < this.order) return false;
      }
      return true;
    }

    /* ---------- source selection ---------- */
    poll() {
      if (!SM.alive()) { this.destroy(); sessions.delete(this.v); return; }
      const S = SM.settings;
      const page = SM.pageKey();
      if (this.page && page !== this.page) this.userHidden = false;
      this.page = page;
      if (!S.enabled || SM.siteDisabled() || this.userHidden) {
        if (this.mode) this.setMode(null);
        this.tt.release();
        this.releaseRefs();
        return;
      }
      const r = this.v.getBoundingClientRect();
      const big = r.width >= 200 && r.height >= 110;
      if (big || this.mode) {
        this.tt.poll(S.hideNative);
        this.dom.poll();
      }
      const net = SM.net.active();
      let mode = null;
      if (big) {
        if (this.tt.cues.length) mode = 'tt';
        else if (SM.isYouTube) {
          if (ytCaptionsOn(this.v)) mode = net && this.isPrimary() ? 'net' : (this.isPrimary() && this.dom.recent(this.mode === 'dom' ? 600000 : 8000) ? 'dom' : null);
        } else if (net && this.isPrimary() && (this.netAgree >= 2 || (S.useCaptured && !SM.isNetflix && !this.dom.recent(8000)))) mode = 'net';
        else if (this.isPrimary() && this.dom.recent(this.mode === 'dom' ? 600000 : 8000)) mode = 'dom';
      }
      this.setMode(mode, net);
      this.updateRefs(net);
      if (this.ov) this.ov.position();
      this.trackWatch();
    }

    setMode(mode, net) {
      let ident = mode || '';
      if (mode === 'tt') ident = 'tt:' + this.tt.label;
      if (mode === 'net') ident = 'net:' + net.key;
      if (ident !== this.ident) {
        this.ident = ident; this.mode = mode;
        this.trackLang = null; this.votes = {}; this.latinDetected = null; this.langP = null;
        this.idx = -1; this.cur = null; this.cues = null; this.cueKey = '';
        this.preGen++;
        if (!mode) { this.releaseRefs(); this.deactivate(); return; }
        this.activate();
      }
      if (mode === 'tt' || mode === 'net') {
        const cues = mode === 'tt' ? this.tt.cues : net.cues;
        const key = mode + ':' + cues.length + ':' + (cues.length ? cues[cues.length - 1].start : 0);
        if (key !== this.cueKey) {
          this.cueKey = key; this.cues = cues; this.idx = -1;
          this.prefetch();
          if (this.ov && this.ov.panel) this.ov.setPanelItems(this.cues, (c) => this.panelTrans(c), SM.cueIndexAt(this.cues, this.v.currentTime));
          this.tick(true);
        }
      }
    }

    /* ---------- second-language tracks provided by the site ---------- */
    updateRefs(net) {
      const refs = {};
      if (this.mode && SM.settings.preferSiteSubs) {
        // 1) other <video> text tracks (load them silently in 'hidden' mode)
        const tracks = this.v.textTracks;
        for (let i = 0; tracks && i < tracks.length; i++) {
          const t = tracks[i];
          if (t === this.tt.track || (t.kind !== 'subtitles' && t.kind !== 'captions')) continue;
          const l = SM.trackLangOf(t);
          if ((l !== 'uk' && l !== 'en') || refs[l]) continue;
          if (t.mode === 'disabled') { try { t.mode = 'hidden'; this.refOwned.add(t); } catch (e) { continue; } }
          const list = t.cues;
          const n = list ? list.length : 0;
          if (!n) continue;
          const sig = n + ':' + list[n - 1].startTime;
          let c = this.refCache.get(t);
          if (!c || c.sig !== sig) {
            const arr = [];
            for (let k = 0; k < n; k++) arr.push({ start: list[k].startTime, end: list[k].endTime, text: SM.cleanText(list[k].text || '') });
            c = { sig, cues: SM.normalizeCues(arr) };
            this.refCache.set(t, c);
          }
          if (c.cues.length) refs[l] = { cues: c.cues, src: 'track' };
        }
        // 2) other subtitle files the player (or we) downloaded
        const vid = SM.isYouTube ? SM.ytVideoId() : '';
        // the file does not match what is on screen (e.g. ads shift the timeline): its times cannot be trusted
        const shifted = SM.isNetflix && this.netAgree <= -3;
        for (const tr of shifted ? [] : SM.net.tracks.values()) {
          if ((this.mode === 'net' && tr === net) || !tr.refLang || refs[tr.refLang] || !tr.cues.length) continue;
          if (vid && tr.v && tr.v !== vid) continue;
          refs[tr.refLang] = { cues: tr.cues, src: 'net' };
        }
        // 3) YouTube: ask for the human-made Ukrainian/English track of this video
        if (SM.isYouTube && this.mode === 'net' && net) this.probeYouTube(net, refs);
        if (SM.isNetflix && !refs.uk && this.trackLang !== 'uk') this.probeNetflix();
      }
      const sig = Object.keys(refs).map((k) => k + refs[k].cues.length).join(',');
      this.refs = refs;
      if (sig !== this.refSig) {
        this.refSig = sig;
        this.syncToolbar();
        this.redraw();
        if (this.ov) this.ov.refreshPanel(true);
      }
    }

    probeYouTube(net, refs) {
      // the player's own list of tracks gives the exact address (named tracks, "uk-UA" etc.)
      const listed = site.yt === net.v;
      if (!listed) {
        const c = this.ytAsk && this.ytAsk.v === net.v ? this.ytAsk : (this.ytAsk = { v: net.v, n: 0 });
        if (c.n++ < 8) { window.postMessage({ __subtitlesme_cmd__: 'ytTracks', v: net.v }, '*'); return; }
      }
      for (const lang of ['uk', 'en']) {
        if (refs[lang] || (net.ytLang === lang && !net.tlang)) continue;
        const k = net.v + '|' + lang + '|' + (listed ? 'list' : 'guess');
        if (this.probed.has(k)) continue;
        let u;
        try {
          const cur = new URL(net.url, location.href);
          if (listed) {
            const t = site.ytTracks.find((x) => x.kind !== 'asr' && x.lang.toLowerCase().split('-')[0] === lang);
            if (!t) { this.probed.add(k); continue; } // the video has no such track
            u = new URL(t.url);
            if (u.origin !== location.origin && !/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) continue;
            // playback token, format etc. the player adds to its own requests
            for (const [p, val] of cur.searchParams) if (!u.searchParams.has(p) && !/^(lang|tlang|kind|name)$/.test(p)) u.searchParams.set(p, val);
          } else {
            u = cur;
            u.searchParams.set('lang', lang);
            ['tlang', 'kind', 'name'].forEach((p) => u.searchParams.delete(p));
          }
        } catch (e) { continue; }
        this.probed.add(k);
        const tries = (this.ytTries = this.ytTries || new Map());
        const n = (tries.get(k) || 0) + 1;
        tries.set(k, n);
        fetch(u.toString(), { credentials: 'include' })
          .then((r) => (r.ok ? r.text() : ''))
          .catch(() => '')
          .then((t) => {
            if (t && t.length > 40) SM.net.addCapture(u.toString(), t, true, lang);
            else if (listed && n < 3) setTimeout(() => this.probed.delete(k), 4000 * n);
          });
      }
    }

    probeNetflix() {
      const now = performance.now(), page = SM.pageKey();
      if (!this.nf || this.nf.page !== page) this.nf = { page, n: 0, t: 0 };
      const st = this.nf;
      if (st.n >= 10 || now - st.t < 3000 || this.v.paused || (site.nfPath === page && site.nfUk === 'none' && st.n >= 3)) return;
      st.t = now;
      // the first tries only look at what the player already knows
      window.postMessage({ __subtitlesme_cmd__: 'nfTracks', allowSwitch: ++st.n > 2 }, '*');
    }

    // toolbar button: the site's Ukrainian subtitles <-> translation
    toggleSiteSubs() {
      const on = !!SM.settings.preferSiteSubs;
      if (on && !(this.refs && this.refs.uk)) {
        const page = SM.pageKey();
        const none = (SM.isNetflix && site.nfPath === page && site.nfUk === 'none') || (SM.isYouTube && site.yt === SM.ytVideoId() && !site.ytTracks.some((t) => /^uk\b/i.test(t.lang) && t.kind !== 'asr'));
        const fail = SM.isNetflix && site.nfPath === page && site.nfUk === 'fail';
        this.ov.toast(none ? 'Це відео не має українських субтитрів — показую переклад' : fail ? 'Українські субтитри є, але завантажити їх не вдалося' : 'Українських субтитрів поки не знайдено — показую переклад');
        return;
      }
      SM.saveSettings({ preferSiteSubs: !on });
      this.ov.toast(on ? 'Українська: переклад' : 'Українська: субтитри сайту, якщо вони є');
    }

    releaseRefs() {
      for (const t of this.refOwned) { try { if (t.mode === 'hidden' && t !== this.tt.track) t.mode = 'disabled'; } catch (e) { /* ignore */ } }
      this.refOwned.clear();
      this.refs = {};
      this.refSig = '';
    }

    // translation of a line taken from the site's own track (null if none matches)
    siteText(tl, item) {
      const r = this.refs[tl];
      if (!r || item.start == null) return null;
      if (this.cues) {
        const i = SM.cueIndexAt(this.cues, item.start);
        if (i >= 0 && this.cues[i].start === item.start) {
          if (r.alignFor !== this.cues) { // refs are rebuilt on every poll: keep the result with the cue arrays
            let m = alignCache.get(r.cues);
            if (!m || m.cues !== this.cues || m.n !== this.cues.length) { m = { cues: this.cues, n: this.cues.length, out: SM.alignTrack(this.cues, r.cues) }; alignCache.set(r.cues, m); }
            r.align = m.out; r.alignFor = this.cues;
          }
          return r.align[i] || null;
        }
      }
      const end = item.end != null ? item.end : item.start + 1.5;
      return SM.alignText(r.cues, item.start - (item.end != null ? 0 : 0.3), end);
    }

    activate() {
      if (!this.ov) this.ov = new SM.Overlay(this.v, this.handlers());
      SM.loadSaved();
      updateHideNative();
      setTimeout(updateHideNative, 0); // the session may not be registered yet when the first poll activates it
      this.syncToolbar();
      this.ov.render(null);
      this.loop();
    }

    deactivate() {
      if (this.ov) { this.ov.render(null); this.ov.hideTip(true); if (this.ov.panel) this.ov.togglePanel(); this.ov.destroy(); this.ov = null; }
      updateHideNative();
    }

    /* ---------- time loop (cue modes) ---------- */
    loop() {
      if (this._raf) return;
      const step = () => {
        this._raf = 0;
        if (!this.mode || this.v.paused || !this.cues) return;
        this.tick();
        this._raf = requestAnimationFrame(step);
      };
      this._raf = requestAnimationFrame(step);
    }

    tick(force) {
      if (!this.cues || !this.ov) return;
      const t = this.v.currentTime;
      const S = SM.settings;
      if (S.autoPause && !this.v.paused && this.cur && this.cur.idx != null && this.lastAutoPauseIdx !== this.cur.idx &&
          t >= this.cur.end - 0.12 && t < this.cur.end + 0.8) {
        this.lastAutoPauseIdx = this.cur.idx;
        this.v.pause();
        return;
      }
      const i = S.keepLastLine ? SM.cueIndexAt(this.cues, t) : SM.cueAt(this.cues, t);
      if (i !== this.idx || force) {
        this.idx = i;
        const c = i >= 0 ? this.cues[i] : null;
        this.display(c ? { text: c.text, start: c.start, end: c.end, idx: i } : null);
        if (c && (this.mode === 'net' || this.mode === 'tt') && !SM.isYouTube && S.hideNative) {
          // players that draw cues as their own DOM (not ::cue) would show the line twice
          this.dom.hideMatching(c.text);
          clearTimeout(this._hmT);
          this._hmT = setTimeout(() => { if (this.idx === i) this.dom.hideMatching(c.text); }, 200);
        }
        this.ov.setPanelActive(i);
      }
    }

    /* ---------- DOM mode ---------- */
    onDomText(text) {
      if (SM.isNetflix && performance.now() < site.nfBusy) return; // the track is switched for a moment to load it
      if (text) text = SM.dedupeLines(text);
      if (text && SM.net.active()) {
        const ok = !!SM.net.pickByText(text, this.v.currentTime);
        this.netAgree = Math.max(-5, Math.min(5, this.netAgree + (ok ? 1 : -1)));
      }
      if (this.mode !== 'dom') { if (text && !this.mode && this.isPrimary()) this.recordHist(text, false); return; }
      const prev = this.cur && this.cur.text;
      const growing = prev && text && text.startsWith(prev.slice(0, Math.max(3, prev.length - 2)));
      if (SM.settings.autoPause && prev && text !== prev && !growing && !this.v.paused) {
        this.v.pause();
        this.heldText = text;
        return;
      }
      if (this.v.paused && this.heldText != null) { this.heldText = text; return; }
      this.showDom(text, growing);
    }

    showDom(text, growing) {
      if (text) {
        this.recordHist(text, growing);
        this.domVote(text);
      }
      this.display(text ? { text, start: this.v.currentTime } : (SM.settings.keepLastLine ? this.cur : null));
    }

    // transcript of DOM captions: recorded whether or not the panel is open
    recordHist(text, growing) {
      {
        const src = (this.v.currentSrc || this.v.src || '') + '|' + SM.pageKey();
        if (src !== this.histSrc) { this.histSrc = src; this.hist = []; }
        const t = Math.max(0, this.v.currentTime - 0.25);
        const h = this.hist;
        const last = this.lastHist;
        if (growing && last && h.includes(last)) last.text = text;
        else if (!last || last.text !== text) {
          // keep the transcript in time order; skip a line already recorded around this moment (after seeking back)
          let at = h.length;
          while (at > 0 && h[at - 1].start > t) at--;
          const near = h.slice(Math.max(0, at - 3), at + 3).find((x) => x.text === text && Math.abs(x.start - t) < 6);
          if (near) this.lastHist = near;
          else {
            const item = { text, start: t };
            h.splice(at, 0, item);
            this.lastHist = item;
            if (h.length > 2000) h.shift();
          }
          if (this.ov && this.ov.panel) this.ov.setPanelItems(h, (c) => this.panelTrans(c), h.indexOf(this.lastHist));
        }
      }
    }

    domVote(text) {
      const s = SM.detectScript(text);
      if (s) this.votes[s] = (this.votes[s] || 0) + text.length;
      const v = this.votes;
      const cyr = (v.ru || 0) + (v.uk || 0) + (v.cyr || 0), lat = v.latin || 0;
      const before = this.trackLang;
      if (cyr > lat) this.trackLang = (v.uk || 0) > (v.ru || 0) ? 'uk' : 'ru';
      else if (lat) {
        this.trackLang = this.latinDetected || 'en';
        if (!this.latinDetected && !this.detecting && lat > 80) {
          this.detecting = true;
          const sample = this.hist.slice(-8).map((h) => h.text).join(' ');
          SM.send({ type: 'detect', text: sample }).then((r) => {
            this.detecting = false;
            const l = r && r.lang ? String(r.lang).split('-')[0] : 'en';
            this.latinDetected = SM.isLatinLang(l) ? l : 'en';
            if (this.latinDetected !== this.trackLang) { this.trackLang = this.latinDetected; this.display(this.cur); }
          });
        }
      }
      if (before && before !== this.trackLang) this.syncToolbar();
    }

    /* ---------- language & plan ---------- */
    async ensureLang() {
      if (this.trackLang) return this.trackLang;
      if (this.langP) return this.langP;
      const ident = this.ident;
      this.langP = (async () => {
        const sample = (this.cues || []).slice(0, 80).map((c) => c.text).join(' ').slice(0, 1500);
        const hint = this.mode === 'tt' ? this.tt.lang.slice(0, 2).toLowerCase() : '';
        const s = SM.detectScript(sample);
        let lang = 'en';
        if (s === 'ru' || s === 'uk') lang = s;
        else if (s === 'cyr') lang = hint === 'uk' ? 'uk' : 'ru';
        else if (s === 'latin') {
          if (hint && SM.isLatinLang(hint)) lang = hint;
          else {
            const r = await SM.send({ type: 'detect', text: sample });
            const l = r && r.lang ? String(r.lang).split('-')[0] : 'en';
            lang = SM.isLatinLang(l) ? l : 'en';
          }
        }
        if (ident === this.ident) { this.trackLang = lang; this.syncToolbar(); }
        this.langP = null;
        return lang;
      })();
      return this.langP;
    }

    lineLang(text) {
      const s = SM.detectScript(text);
      const tr = this.trackLang;
      if (s === 'ru' || s === 'uk') return s;
      if (s === 'cyr') return tr === 'uk' || tr === 'ru' ? tr : 'ru';
      if (s === 'latin') return tr && SM.isLatinLang(tr) ? tr : 'en';
      return tr || null;
    }

    plan(lang) {
      const S = SM.settings, tl = S.targetLang || 'uk';
      if (lang === 'ru') {
        return S.ruMode === 'english'
          ? { top: { sl: 'ru', tl: 'en' }, topInteractive: true, topLang: 'en', bottom: { sl: 'ru', tl }, bottomMain: false }
          : { top: null, bottom: { sl: 'ru', tl }, bottomMain: true };
      }
      if (lang === 'uk') {
        return S.ukMode === 'english'
          ? { top: { sl: 'uk', tl: 'en' }, topInteractive: true, topLang: 'en', bottom: 'orig', bottomMain: false }
          : { top: null, bottom: 'orig', bottomMain: true };
      }
      if (lang === 'en' || !lang) return { top: 'orig', topInteractive: true, topLang: 'en', bottom: { sl: lang || 'auto', tl }, bottomMain: false };
      return { top: 'orig', topInteractive: SM.isLatinLang(lang), topLang: lang, bottom: { sl: lang, tl }, bottomMain: false };
    }

    /* ---------- rendering a line ---------- */
    display(item) {
      this.cur = item;
      if (!this.ov) return;
      const gen = ++this.dispGen;
      if (!item || !item.text) { this.view = null; this.ov.render(null); return; }
      const lang = this.lineLang(item.text);
      const plan = this.plan(lang);
      const site = {};
      for (const p of [plan.top, plan.bottom]) if (p && p !== 'orig') site[p.tl] = this.siteText(p.tl, item);
      const val = (p) => (p === 'orig' ? item.text : p ? (site[p.tl] || SM.T.peek(item.text, p.sl, p.tl)) : null);
      const draw = () => {
        if (gen !== this.dispGen || !this.ov) return;
        const top = plan.top ? val(plan.top) : null;
        const bottom = plan.bottom ? val(plan.bottom) : null;
        this.view = { top, bottom, plan, lang, text: item.text, fromSite: Object.keys(site).filter((k) => site[k]) };
        this.ov.render({
          top, topPending: !!plan.top && top == null, topInteractive: plan.topInteractive,
          bottom, bottomPending: !!plan.bottom && bottom == null, bottomMain: plan.bottomMain,
          // a gap in the site's Ukrainian track filled by translation
          bottomMt: !!(bottom && plan.bottom && plan.bottom !== 'orig' && this.refs[plan.bottom.tl] && !site[plan.bottom.tl]),
        });
      };
      draw();
      for (const p of [plan.top, plan.bottom]) {
        if (p && p !== 'orig' && !site[p.tl] && SM.T.peek(item.text, p.sl, p.tl) === undefined) {
          SM.T.get(item.text, p.sl, p.tl).then((r) => {
            if (r == null && this.ov && !this._warned) { this._warned = true; this.ov.toast('Не вдалося отримати переклад. Перевірте інтернет.'); }
            draw();
          });
        }
      }
    }

    redraw() { this.display(this.cur); }

    panelTrans(c) {
      const text = c.text;
      const p = this.plan(this.lineLang(text));
      const b = p.bottom === 'orig' ? null : p.bottom;
      const get = (q) => this.siteText(q.tl, c) || SM.T.peek(text, q.sl, q.tl);
      const top = p.top && p.top !== 'orig' ? get(p.top) : null;
      const bottom = b ? get(b) : null;
      return [top, bottom].filter(Boolean).join(' — ');
    }

    async prefetch() {
      const gen = ++this.preGen;
      await this.ensureLang();
      if (gen !== this.preGen || !this.cues) return;
      const plan = this.plan(this.trackLang);
      const pairs = [plan.top, plan.bottom].filter((p) => p && p !== 'orig');
      if (!pairs.length) return;
      const cues = this.cues;
      // look at the whole track up front: glue sentences split across cues, then translate
      // ahead of playback, starting from the current position
      const groups = SM.settings.mergeSentences ? SM.groupSentences(cues) : cues.map((c, i) => [i]);
      const cur = Math.max(0, SM.cueIndexAt(cues, this.v.currentTime));
      let gi = groups.findIndex((g) => g[g.length - 1] >= cur);
      if (gi < 0) gi = 0;
      const order = groups.slice(gi).concat(groups.slice(0, gi));
      const STEP = 25;
      for (let i = 0; i < order.length; i += STEP) {
        const slice = order.slice(i, i + STEP);
        for (const p of pairs) {
          // the site provides this language: translate only the lines it leaves empty
          const part = this.refs[p.tl] ? slice.filter((g) => g.some((k) => !this.siteText(p.tl, cues[k]))) : slice;
          if (!part.length) continue;
          await SM.T.prefetchGroups(part.map((g) => g.map((k) => cues[k].text)), p.sl, p.tl);
          if (gen !== this.preGen) return;
        }
        if (this.view && (this.view.top == null || this.view.bottom == null)) this.redraw();
        if (this.ov) this.ov.refreshPanel();
        if (i === 0) this.syncToolbar();
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    /* ---------- actions ---------- */
    seek(t) {
      t = Math.max(0, t + 0.01);
      this.lastAutoPauseIdx = -1;
      this.heldText = null;
      if (SM.isNetflix) window.postMessage({ __subtitlesme_cmd__: 'seek', t }, '*');
      else this.v.currentTime = t;
      if (this.v.paused) this.v.play().catch(() => {});
    }

    navTarget(dir) {
      const t = this.v.currentTime;
      if (this.cues && this.cues.length) {
        const i = SM.cueIndexAt(this.cues, t);
        const inside = i >= 0 && t < this.cues[i].end;
        if (dir === 0) return i >= 0 ? this.cues[i].start : null;
        if (dir < 0) { const k = inside ? i - 1 : i; return k >= 0 ? this.cues[k].start : (i >= 0 ? this.cues[i].start : null); }
        const k = i + 1;
        return k < this.cues.length ? this.cues[k].start : null;
      }
      const h = this.hist;
      if (!h.length) return null;
      let li = this.lastHist ? h.indexOf(this.lastHist) : -1;
      if (li < 0) li = h.length - 1;
      const showing = this.cur && this.cur.text && h[li].text === this.cur.text;
      if (dir === 0) return h[li].start;
      if (dir < 0) { const k = showing ? li - 1 : li; return h[Math.max(0, k)].start; }
      return li + 1 < h.length ? h[li + 1].start : null;
    }

    prev() { const t = this.navTarget(-1); if (t != null) this.seek(t); }
    repeat() { const t = this.navTarget(0); if (t != null) this.seek(t); }
    next() {
      const t = this.navTarget(1);
      if (t != null) this.seek(t);
      else if (this.ov) this.ov.toast(this.mode === 'dom' ? 'Наступна репліка ще невідома для цього плеєра' : 'Це остання репліка');
    }

    toggleAutoPause() {
      const v = !SM.settings.autoPause;
      SM.saveSettings({ autoPause: v });
      this.lastAutoPauseIdx = this.cur && this.cur.idx != null ? this.cur.idx : -1;
      if (this.ov) this.ov.toast(v ? 'Автопауза увімкнена' : 'Автопауза вимкнена');
      this.syncToolbar(v);
    }

    cycleTrans() {
      const order = ['show', 'blur', 'hide'];
      const next = order[(order.indexOf(SM.settings.transDisplay) + 1) % 3];
      SM.saveSettings({ transDisplay: next });
      if (this.ov) this.ov.toast({ show: 'Переклад: показувати', blur: 'Переклад: розмитий (наведіть мишку)', hide: 'Переклад: приховано' }[next]);
    }

    cycleSpeed() {
      const i = SPEEDS.indexOf(this.v.playbackRate);
      this.v.playbackRate = SPEEDS[(i + 1) % SPEEDS.length];
      if (this.ov) this.ov.toast('Швидкість ' + this.v.playbackRate + '×');
    }

    togglePanel() {
      if (!this.ov) return;
      const items = this.cues || this.hist;
      const cur = this.cues ? SM.cueIndexAt(this.cues, this.v.currentTime) : (this.lastHist ? this.hist.indexOf(this.lastHist) : this.hist.length - 1);
      const open = this.ov.togglePanel(items, (c) => this.panelTrans(c), cur);
      if (open && !this.cues) this.fillHistTrans();
    }

    // translate transcript lines recorded before the overlay showed them
    async fillHistTrans() {
      const byPair = new Map();
      for (const c of this.hist) {
        if (this.panelTrans(c)) continue;
        const p = this.plan(this.lineLang(c.text));
        for (const q of [p.top, p.bottom]) {
          if (!q || q === 'orig') continue;
          const k = q.sl + '|' + q.tl;
          if (!byPair.has(k)) byPair.set(k, { q, texts: [] });
          byPair.get(k).texts.push(c.text);
        }
      }
      for (const { q, texts } of byPair.values()) await SM.T.prefetch(texts, q.sl, q.tl);
      if (this.ov) this.ov.refreshPanel();
    }

    savePhrase() {
      const v = this.view;
      if (!v || !this.ov) return;
      const text = v.top || v.text;
      const translation = v.bottom || '';
      SM.send({ type: 'savePhrase', entry: { text, translation, lang: (v.plan && v.plan.topLang) || v.lang, time: this.cur ? this.cur.start : this.v.currentTime, frameUrl: location.href, title: document.title } })
        .then((r) => { if (this.ov) this.ov.toast(r && !r.error ? '★ Фразу збережено' : 'Не вдалося зберегти'); });
    }

    syncToolbar(autoPause) {
      if (!this.ov) return;
      const names = { en: 'EN', ru: 'RU', uk: 'UA' };
      const src = { tt: 'track', net: 'net', dom: 'dom' }[this.mode] || '';
      const lang = this.trackLang ? (names[this.trackLang] || this.trackLang.toUpperCase()) : '…';
      this.ov.setToolbar({
        autoPause: autoPause != null ? autoPause : SM.settings.autoPause,
        transDisplay: SM.settings.transDisplay,
        speed: this.v.playbackRate,
        ukSrc: this.trackLang === 'uk' ? '' : this.refs && this.refs.uk ? 'site' : 'mt',
        info: lang + ' · ' + src + (this.refs && this.refs.uk ? '' : SM.T.lastEngine === 'builtin' ? ' · офлайн' : ''),
      });
    }

    trackWatch() {
      const now = performance.now();
      if (this.mode && !this.v.paused && this.lastPoll) this.watchAcc += Math.min(2, (now - this.lastPoll) / 1000) * (this.v.playbackRate || 1);
      this.lastPoll = now;
      if (this.watchAcc >= 20) {
        SM.send({ type: 'trackWatch', seconds: Math.round(this.watchAcc), time: this.v.currentTime, duration: this.v.duration || 0, frameUrl: location.href, lang: this.trackLang });
        this.watchAcc = 0;
      }
    }

    /* ---------- word lookup ---------- */
    async lookup(span, word, pinned) {
      if (!this.ov) return;
      const lang = (this.view && this.view.plan && this.view.plan.topLang) || 'en';
      const key = lang + '|' + word.toLowerCase();
      const saved = !!SM.savedStatus(word);
      let data = this.lookCache.get(key);
      if (!data) {
        this.ov.showTip(span, { word, loading: true }, { pinned, saved });
        data = await SM.send({ type: 'lookup', word, sl: lang, tl: SM.settings.targetLang || 'uk' });
        if (!data || data.error) data = { word, translation: '(не вдалося перекласти)' };
        data.lang = lang;
        this.lookCache.set(key, data);
        if (!this.ov || this.ov.tipAnchor !== span) return;
      }
      this.ov.showTip(span, data, { pinned, saved });
    }

    async saveWord(data, button) {
      const v = this.view || {};
      const entry = {
        word: data.word, lemma: SM.normWord(data.word), translation: data.translation, alts: data.alts, phonetic: data.phonetic,
        audio: data.audio, defs: data.defs, lang: data.lang || 'en',
        context: v.top || v.text || '', contextTrans: v.bottom && v.bottom !== v.top ? v.bottom : '',
        time: this.cur ? this.cur.start : this.v.currentTime, frameUrl: location.href, title: document.title,
      };
      const r = await SM.send({ type: 'saveWord', entry });
      if (r && !r.error) {
        if (this.ov) { this.ov.markSaved(button); this.ov.toast('★ Додано: ' + data.word); }
        SM.send({ type: 'wordSaved' });
      } else if (this.ov) this.ov.toast('Не вдалося зберегти слово');
    }

    resumeIfPaused() {
      if ((this.hoverPaused || this.clickPaused) && !this.boxHover && !(this.ov && (this.ov.tipPinned || this.ov.tipHover))) {
        this.hoverPaused = false; this.clickPaused = false;
        if (this.v.paused) this.v.play().catch(() => {});
      }
    }

    handlers() {
      return {
        onPrev: () => this.prev(),
        onNext: () => this.next(),
        onRepeat: () => this.repeat(),
        onToggleAutoPause: () => this.toggleAutoPause(),
        onCycleTrans: () => this.cycleTrans(),
        onToggleSiteSubs: () => this.toggleSiteSubs(),
        onSpeed: () => this.cycleSpeed(),
        onTogglePanel: () => this.togglePanel(),
        onOpenDashboard: () => SM.send({ type: 'openDashboard', hash: '#dictionary' }),
        onHide: () => { this.userHidden = true; this.poll(); },
        onSavePhrase: () => this.savePhrase(),
        onSpeakLine: () => { const v = this.view; if (!v) return; const l = (v.plan && v.plan.topLang) || v.lang || 'en'; SM.speak(v.top || v.text, l === 'en' ? 'en-US' : l); },
        onCopyLine: () => { const v = this.view; if (!v) return; navigator.clipboard.writeText([v.top, v.bottom].filter(Boolean).join('\n')).then(() => this.ov && this.ov.toast('Скопійовано'), () => {}); },
        onBoxEnter: () => {
          this.boxHover = true;
          if (SM.settings.pauseOnHover && !this.v.paused) { this.v.pause(); this.hoverPaused = true; }
        },
        onBoxLeave: () => { this.boxHover = false; setTimeout(() => this.resumeIfPaused(), 120); },
        onWordHover: (span, w) => this.lookup(span, w, false),
        onWordClick: (span, w) => {
          if (!this.v.paused) { this.v.pause(); this.clickPaused = true; }
          this.lookup(span, w, true);
        },
        onSaveWord: (data, button) => this.saveWord(data, button),
        onTipClosed: () => setTimeout(() => this.resumeIfPaused(), 50),
        onTipLeave: () => setTimeout(() => this.resumeIfPaused(), 150),
        onSeek: (t) => this.seek(t),
      };
    }
  }

  function ytCaptionsOn(video) {
    const p = video.closest('.html5-video-player');
    const b = p && p.querySelector('.ytp-subtitles-button');
    if (!b) return true;
    return b.getAttribute('aria-pressed') === 'true';
  }

  function updateHideNative() {
    const any = [...sessions.values()].some((s) => s.mode);
    SM.setHideNative(any && SM.settings.hideNative && SM.settings.enabled);
  }

  function activeSession() {
    let best = null, ba = 0;
    for (const s of sessions.values()) if (s.mode && s.ov) { const a = s.area(); if (a > ba) { ba = a; best = s; } }
    return best;
  }

  function scan() {
    if (!SM.alive()) return;
    for (const v of document.querySelectorAll('video')) if (!sessions.has(v)) sessions.set(v, new Session(v));
    for (const [v, s] of sessions) if (!v.isConnected) { s.destroy(); sessions.delete(v); }
  }

  /* ---------- global listeners ---------- */
  window.addEventListener('keydown', (e) => {
    if (!SM.settings.hotkeys || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName || ''))) return;
    const s = activeSession();
    if (!s) return;
    const map = { KeyA: 'prev', KeyD: 'next', KeyS: 'repeat', KeyQ: 'toggleAutoPause', KeyH: 'cycleTrans', KeyR: 'togglePanel', KeyE: 'savePhrase' };
    const a = map[e.code];
    if (!a) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    s[a]();
  }, true);

  document.addEventListener('mousemove', (e) => {
    for (const s of sessions.values()) {
      const r = s.ov && s.ov.rect;
      if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) s.ov.showToolbar();
    }
  }, { passive: true, capture: true });

  const reposition = () => requestAnimationFrame(() => sessions.forEach((s) => s.ov && s.ov.position()));
  window.addEventListener('scroll', reposition, { passive: true, capture: true });
  window.addEventListener('resize', reposition, { passive: true });
  document.addEventListener('fullscreenchange', () => sessions.forEach((s) => s.ov && s.ov.mount()));
  document.addEventListener('webkitfullscreenchange', () => sessions.forEach((s) => s.ov && s.ov.mount()));

  let prevSettings = { ...SM.settings };
  SM.settingsListeners.add((S) => {
    const relang = S.mergeSentences !== prevSettings.mergeSentences || S.translateEngine !== prevSettings.translateEngine || S.ruMode !== prevSettings.ruMode || S.ukMode !== prevSettings.ukMode || S.targetLang !== prevSettings.targetLang || S.preferSiteSubs !== prevSettings.preferSiteSubs;
    if (!S.preferSiteSubs && prevSettings.preferSiteSubs) sessions.forEach((x) => x.releaseRefs());
    if (S.mergeSentences !== prevSettings.mergeSentences || S.translateEngine !== prevSettings.translateEngine) SM.T.mem.clear();
    prevSettings = { ...S };
    for (const s of sessions.values()) {
      if (s.ov) { s.ov.applySettings(); s.syncToolbar(); }
      if (relang) { s.redraw(); if (s.cues) s.prefetch(); }
      s.poll();
    }
    updateHideNative();
  });
  SM.savedListeners.add(() => {
    for (const s of sessions.values()) {
      if (!s.ov) continue;
      // refresh highlight classes without rebuilding (keeps the tooltip anchored)
      s.ov.orig.querySelectorAll('.w').forEach((w) => {
        w.classList.remove('st-new', 'st-learning', 'st-known');
        const st = SM.savedStatus(w.dataset.w);
        if (st) w.classList.add('st-' + st);
      });
    }
  });

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg) return false;
      if (msg.type === 'status') {
        const s = activeSession();
        if (s) { sendResponse({ mode: s.mode, lang: s.trackLang, cues: s.cues ? s.cues.length : s.hist.length, host: location.hostname, siteUk: !!(s.refs && s.refs.uk) }); }
        return false;
      }
      if (msg.type === 'unhide') { sessions.forEach((s) => { s.userHidden = false; s.poll(); }); return false; }
      return false;
    });
  } catch (e) { /* ignore */ }

  SM.ready.then(() => {
    scan();
    setInterval(scan, 1200);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  });

  SM._sessions = sessions; // debug handle
})();
