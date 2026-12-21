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

  function emit(url, text) {
    try { window.postMessage({ [TAG]: 1, url: String(url || ''), text }, '*'); } catch (e) { /* ignore */ }
  }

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
            if (t && looksLikeSubs(t)) emit(url, t);
          } catch (e) { /* ignore */ }
        });
      } catch (e) { /* ignore */ }
      return oSend.apply(this, arguments);
    };
  }

  /* ---------- commands from the content script ---------- */
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || !d || d.__subtitlesme_cmd__ !== 'seek') return;
    try {
      // Netflix refuses direct currentTime changes; use its player API.
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const p = vp.getVideoPlayerBySessionId(vp.getAllPlayerSessionIds()[0]);
      p.seek(Math.round(d.t * 1000));
    } catch (err) { /* not netflix */ }
  });
})();
