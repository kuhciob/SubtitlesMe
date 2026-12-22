/*
 * SubtitlesMe — page-world hook (runs in the page's MAIN world).
 * Captures subtitle files that any player downloads via fetch/XHR and hands them
 * to the isolated content script through window.postMessage.
 * Also executes a few player commands that need page access (Netflix seek).
 */
(() => {
  if (window.__subtitlesMeHook) return;
  try { Object.defineProperty(window, '__subtitlesMeHook', { value: true }); } catch (e) { return; }

  const TAG = '__subtitlesme_capture__';
  const MAX = 6e6;
  const URL_HINT = /(\.vtt|\.srt|\.ttml|\.dfxp|\.ass|\.ssa|timedtext|subtitle|caption|\/subs?\b|texttrack|\.xml(\?|$))/i;
  const CT_HINT = /(vtt|ttml|subrip|x-srt|xml|text\/plain)/i;

  function looksLikeSubs(t) {
    if (typeof t !== 'string' || t.length < 16 || t.length > MAX) return false;
    const head = t.slice(0, 800).replace(/^\uFEFF/, '').trimStart();
    if (/^WEBVTT/.test(head)) return true;
    if (/^\d+\s*\r?\n\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/.test(head)) return true;
    if (/^\[Script Info\]/i.test(head)) return true;
    if (head[0] === '<') return /<tt[\s>:]|<tt:tt|<timedtext|<transcript[\s>]/.test(head);
    if (head[0] === '{') return /"events"\s*:/.test(t.slice(0, 3000)) && /"tStartMs"/.test(t.slice(0, 20000));
    return false;
  }

  function emit(url, text, lang) {
    try { window.postMessage({ [TAG]: 1, url: String(url || ''), text, lang: lang || '' }, '*'); } catch (e) { /* ignore */ }
  }
  const info = (data) => { try { window.postMessage({ __subtitlesme_info__: 1, ...data }, '*'); } catch (e) { /* ignore */ } };
  const NETFLIX = /(^|\.)netflix\.com$/.test(location.hostname);

  /* ---------- fetch ---------- */
  const ofetch = window.fetch;
  if (typeof ofetch === 'function') {
    window.fetch = function (input) {
      const p = ofetch.apply(this, arguments);
      try {
        p.then((res) => {
          try {
            const url = res.url || (typeof input === 'string' ? input : (input && input.url)) || '';
            const ct = (res.headers && res.headers.get('content-type')) || '';
            const len = +((res.headers && res.headers.get('content-length')) || 0);
            if (len > MAX || /^(video|audio|image|font)\//i.test(ct)) return;
            if (!(URL_HINT.test(url) || CT_HINT.test(ct))) return;
            res.clone().text().then((t) => { if (looksLikeSubs(t)) emit(url, t); }, () => {});
          } catch (e) { /* ignore */ }
        }, () => {});
      } catch (e) { /* ignore */ }
      return p;
    };
  }

  /* ---------- XMLHttpRequest ---------- */
  const XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (XHR) {
    const oOpen = XHR.open;
    const oSend = XHR.send;
    XHR.open = function (method, url) {
      try { this.__smUrl = String(url); } catch (e) { /* ignore */ }
      return oOpen.apply(this, arguments);
    };
    XHR.send = function () {
      try {
        this.addEventListener('load', function () {
          try {
            const url = this.responseURL || this.__smUrl || '';
            const rt = this.responseType;
            let t = null;
            if (rt === '' || rt === 'text') t = this.responseText;
            else if (rt === 'json' && this.response) t = JSON.stringify(this.response);
            else if (rt === 'document' && this.responseXML) t = new XMLSerializer().serializeToString(this.responseXML);
            else if (rt === 'arraybuffer' && this.response && this.response.byteLength < MAX && URL_HINT.test(url)) t = new TextDecoder().decode(this.response);
            else if (NETFLIX && rt === 'arraybuffer' && this.response && this.response.byteLength < 3e6) {
              // Netflix subtitle URLs carry no hint: look at the first bytes
              const head = new TextDecoder().decode(this.response.slice(0, 1200));
              if (/^\uFEFF?\s*(<|WEBVTT)/.test(head)) t = new TextDecoder().decode(this.response);
            }
            if (t && looksLikeSubs(t)) emit(url, t);
          } catch (e) { /* ignore */ }
        });
      } catch (e) { /* ignore */ }
      return oSend.apply(this, arguments);
    };
  }

  /* ---------- YouTube: list of caption tracks of the current video ---------- */
  function ytTracks(v) {
    for (const p of document.querySelectorAll('#movie_player, .html5-video-player')) {
      try {
        const r = p.getPlayerResponse && p.getPlayerResponse();
        if (!r || !r.videoDetails || r.videoDetails.videoId !== v) continue; // an ad or the previous video
        const c = r.captions && r.captions.playerCaptionsTracklistRenderer;
        const tracks = ((c && c.captionTracks) || []).map((t) => ({ lang: String(t.languageCode || ''), kind: t.kind || '', url: new URL(t.baseUrl, location.href).href }));
        info({ yt: v, tracks });
        return;
      } catch (e) { /* try the next player */ }
    }
  }

  /* ---------- Netflix: load the Ukrainian (and English) track of the current title ---------- */
  // Unofficial player internals; every step may fail, then the extension just keeps translating.
  const nf = { busy: false, movie: null, path: '', files: new Map(), switched: new Set() };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function nfPlayer() {
    const app = window.netflix.appContext.state.playerApp;
    const vp = app.getAPI().videoPlayer;
    const ids = vp.getAllPlayerSessionIds() || [];
    const id = ids.find((x) => /^watch/.test(x)) || ids[ids.length - 1];
    const p = id && vp.getVideoPlayerBySessionId(id);
    if (!p) return null;
    const fn = (...names) => { const n = names.find((x) => typeof p[x] === 'function'); return n ? p[n].bind(p) : null; };
    return {
      movie: String(p.getMovieId ? p.getMovieId() : ''),
      list: fn('getTimedTextTrackList', 'getTextTrackList'),
      get: fn('getTimedTextTrack', 'getTextTrack'),
      set: fn('setTimedTextTrack', 'setTextTrack'),
      state: () => { const st = app.getState().videoPlayer; try { return st.cadmiumPlayerRepository.playersById[id] || st; } catch (e) { return st; } },
    };
  }

  // file addresses the player already knows: { type: 'timedtext', trackId, urls: [{ url }] } somewhere in its state
  function nfUrls(state) {
    const out = new Map(), seen = new Set();
    let level = [state], left = 150000;
    for (let depth = 0; depth < 20 && level.length && left > 0; depth++) {
      const next = [];
      for (const o of level) {
        if (!o || typeof o !== 'object' || seen.has(o) || o instanceof Node || o === window || ArrayBuffer.isView(o)) continue;
        seen.add(o);
        if (--left < 0) break;
        try {
          if (o.type === 'timedtext' && typeof o.trackId === 'string' && Array.isArray(o.urls) && o.urls.length) {
            const u = o.urls[0].url || o.urls[0];
            if (typeof u === 'string' && !out.has(o.trackId)) out.set(o.trackId, u);
            continue;
          }
          for (const k of Object.keys(o)) { const x = o[k]; if (x && typeof x === 'object') next.push(x); }
        } catch (e) { /* getter threw */ }
      }
      level = next;
    }
    return out;
  }

  async function nfTracks(allowSwitch) {
    if (nf.busy) return;
    nf.busy = true;
    try {
      const p = nfPlayer();
      if (!p || !p.list || !p.movie) return;
      if (location.pathname !== nf.path && p.movie === nf.movie) return; // still the previous episode's player
      if (p.movie !== nf.movie) { nf.movie = p.movie; nf.files.clear(); }
      nf.path = location.pathname;
      const path = nf.path;
      const cur = p.get && p.get();
      const langOf = (t) => String(t.bcp47 || t.language || '').toLowerCase().split('-')[0];
      const isCC = (t) => /closedcaptions/i.test(t.rawTrackType || t.trackType || '');
      const usable = (p.list() || []).filter((t) => t && !t.isNoneTrack && !t.isForcedNarrative && !t.isImageBased);
      if (!usable.length) return;
      const pick = (lang) => usable.filter((t) => langOf(t) === lang)
        .sort((a, b) => (cur && b.trackId === cur.trackId) - (cur && a.trackId === cur.trackId) || isCC(a) - isCC(b))[0];
      const uk = pick('uk'), en = pick('en');
      if (!uk) info({ nfUk: 'none', path });
      let urls = nfUrls(p.state());
      if (uk && !urls.has(uk.trackId) && !nf.files.has(uk.trackId) && allowSwitch && p.set && cur && !cur.isNoneTrack && !nf.switched.has(p.movie + '|' + uk.trackId)) {
        // the address is only requested once a track is selected: select it for a moment, then put the old one back
        nf.switched.add(p.movie + '|' + uk.trackId);
        info({ nfBusy: true, path });
        try {
          await p.set(uk);
          for (let i = 0; i < 40 && location.pathname === path; i++) {
            urls = nfUrls(p.state());
            if (urls.has(uk.trackId)) break;
            await sleep(250);
          }
        } finally {
          try { const now = p.get(); if (location.pathname === path && now && now.trackId === uk.trackId) await p.set(cur); } catch (e) { /* ignore */ }
          info({ nfBusy: false, path });
        }
      }
      for (const [lang, t] of [['en', en], ['uk', uk]]) {
        if (!t) continue;
        let text = nf.files.get(t.trackId);
        const url = urls.get(t.trackId);
        if (!text && url) {
          try {
            const r = await ofetch.call(window, url);
            text = r.ok ? await r.text() : '';
          } catch (e) { text = ''; }
          if (text && looksLikeSubs(text)) nf.files.set(t.trackId, text); else text = '';
        }
        if (location.pathname !== path) return;
        if (text) emit('https://netflix.subtitles/' + p.movie + '/' + lang, text, lang);
        if (lang === 'uk') info({ nfUk: text ? 'ok' : 'fail', path });
      }
    } catch (e) { /* player internals changed */ } finally { nf.busy = false; }
  }

  /* ---------- commands from the content script ---------- */
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || !d || !d.__subtitlesme_cmd__) return;
    if (d.__subtitlesme_cmd__ === 'ytTracks') { ytTracks(d.v); return; }
    if (d.__subtitlesme_cmd__ === 'nfTracks') { nfTracks(d.allowSwitch); return; }
    if (d.__subtitlesme_cmd__ !== 'seek') return;
    try {
      // Netflix refuses direct currentTime changes; use its player API.
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const p = vp.getVideoPlayerBySessionId(vp.getAllPlayerSessionIds()[0]);
      p.seek(Math.round(d.t * 1000));
    } catch (err) { /* not netflix */ }
  });
})();
